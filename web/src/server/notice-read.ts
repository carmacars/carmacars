import 'server-only';
import { csvSave, csvSetup, textSave, type NoticeKind, type TollSave } from '@/features/tolls/read-file';
import { pickProfile, readText, type Profile } from '@/features/tolls/parse';
import { pdfLines } from '@/features/tolls/pdf-lines';
import { smallJpegDataUrl } from '@/features/licence/barcode';

// One reading of a notice file on the server: the connector's read_toll_notice (REQ-1230), the app's PDF reads (REQ-842) and
// the notices that read themselves (REQ-1552, server/ticket-intake.ts).
export type NoticeContext = { profiles: Profile[]; plates: string[]; transponders: string[]; settings: { max_pages: number } };

export async function openServerPdf(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 }).promise;
}

/** A CSV from the issuer's saved columns, a PDF from its text. Null: a photo, a scan, or a text with no lines in it. */
export async function readNoticeText(bytes: Uint8Array, kind: NoticeKind, ctx: NoticeContext): Promise<TollSave | null> {
  if (kind.kind === 'csv') return csvSave(csvSetup(new TextDecoder().decode(bytes), ctx.profiles), ctx.plates);
  if (kind.kind !== 'pdf') return null;
  const t = await pdfLines(await openServerPdf(bytes), ctx.settings.max_pages || 40);
  if (t.chars < 80) return null;
  const profile = pickProfile(t.lines.map((l) => l.text).join('\n'), ctx.profiles.filter((x) => x.source === 'pdf_text'));
  const r = readText(t.lines, profile, { plates: ctx.plates, transponders: ctx.transponders });
  return r.lines.length ? textSave(r, profile, t.pages) : null;
}

/** Each page of a scanned PDF as a JPEG: its largest picture, taken out as it is, else drawn from pdf.js (a fax or PNG scan). Null: a page with none. */
export async function pdfScans(bytes: Uint8Array, pages: number): Promise<Array<Uint8Array | null>> {
  const { PDFDocument, PDFName, PDFDict, PDFRawStream } = await import('pdf-lib');
  const pd = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out: Array<Uint8Array | null> = [];
  for (const page of pd.getPages().slice(0, pages)) {
    let best: Uint8Array | null = null;
    const xo = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    for (const [, ref] of xo?.entries() ?? []) {
      const s = pd.context.lookup(ref);
      if (!(s instanceof PDFRawStream) || s.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
      const flt = s.dict.get(PDFName.of('Filter'));
      if (flt !== PDFName.of('DCTDecode') && !String(flt).includes('DCTDecode')) continue;
      if (!best || s.contents.length > best.length) best = s.contents;
    }
    out.push(best);
  }
  if (out.some((x) => !x)) {
    const doc = await openServerPdf(bytes);
    for (let i = 0; i < out.length; i++) out[i] ??= await drawnScan(doc, i + 1).catch(() => null);
  }
  return out;
}

async function drawnScan(doc: Awaited<ReturnType<typeof openServerPdf>>, n: number): Promise<Uint8Array | null> {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const page = await doc.getPage(n);
  const ops = await page.getOperatorList();
  type Img = { width: number; height: number; kind: number; data: Uint8Array };
  let best: Img | null = null;
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
    const id = String(ops.argsArray[i][0]);
    // the picture may still be on its way from the parser: asked with a callback, never waited for longer than 10 s
    const img = await new Promise<Img | null>((ok) => { const t = setTimeout(() => ok(null), 10_000); (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, (x: Img | null) => { clearTimeout(t); ok(x); }); });
    if (img?.data && (!best || img.width * img.height > best.width * best.height)) best = img;
  }
  if (!best || best.width * best.height > 40_000_000) return null;
  const { width, height, kind, data } = best;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const row = (width + 7) >> 3;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    // pdf.js ImageKind: 1 is one bit a pixel (1 is white), 2 is RGB, 3 is RGBA
    for (let c = 0; c < 3; c++) rgba[p * 4 + c] = kind === 1 ? ((data[y * row + (x >> 3)]! >> (7 - (x & 7))) & 1) * 255 : data[p * (kind === 2 ? 3 : 4) + c]!;
  }
  return Buffer.from(smallJpegDataUrl({ width, height, data: rgba }, 2000).split(',')[1]!, 'base64');
}
