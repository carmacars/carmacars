// The partner's PDF, signed (REQ-157, migration 5280): each field drawn in its box on the partner's own pages. A signature
// is the renter's drawn image (fitted, on the box's bottom line) or the typed name in the script hand; initials the drawn
// initials or the letters of the name; a date, a name or a text in Helvetica, shrunk to fit. The certificate of completion
// is added after by the server (features/signing/certificate.ts). Works in Node and in the Worker (pdf-lib only).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from 'pdf-lib';
import { drawScript, scriptWidth, winAnsi } from '../blindspot/fill.ts';
import { fieldValue, initialsOfName, type Field, type FillFacts } from './model.ts';

export interface StampInput { facts: FillFacts; signaturePng?: Uint8Array | null; initialsPng?: Uint8Array | null }

function fitText(font: PDFFont, text: string, w: number, h: number): { text: string; size: number } {
  let t = winAnsi(text).replace(/\s+/g, ' ').trim();
  let size = Math.max(5, Math.min(11, h * 0.72));
  while (size > 5 && font.widthOfTextAtSize(t, size) > w) size = Math.round((size - 0.25) * 100) / 100;
  if (font.widthOfTextAtSize(t, size) > w) {
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > w) t = t.slice(0, -1);
    t = `${t.trimEnd()}...`;
  }
  return { text: t, size };
}

/** Returns the stamped PDF and the fields drawn (ids). A field on a page the PDF does not have is left out. */
export async function stampPartner(pdf: Uint8Array, fields: Field[], o: StampInput): Promise<{ bytes: Uint8Array; drawn: string[] }> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false, ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const imgs = new Map<string, PDFImage | null>();
  const img = async (k: 'sig' | 'ini', png: Uint8Array | null | undefined) => {
    if (!imgs.has(k)) imgs.set(k, png ? await doc.embedPng(png).catch(() => null) : null);
    return imgs.get(k) ?? null;
  };
  const drawn: string[] = [];
  for (const f of fields) {
    if (f.page < 1 || f.page > doc.getPageCount()) continue;
    const page = doc.getPage(f.page - 1);
    const { width: W, height: H } = page.getSize();
    const bx = f.x * W, bw = f.w * W, bh = f.h * H, by = H - (f.y + f.h) * H;
    if (f.kind === 'signature' || f.kind === 'initials') {
      const im = await img(f.kind === 'signature' ? 'sig' : 'ini', f.kind === 'signature' ? o.signaturePng : o.initialsPng);
      if (im) {
        const k = Math.min(bw / im.width, bh / im.height);
        page.drawImage(im, { x: bx + (bw - im.width * k) / 2, y: by, width: im.width * k, height: im.height * k });
      } else if (f.kind === 'signature') {
        const name = winAnsi(o.facts.name).replace(/[^A-Za-z .'-]/g, '').trim();
        if (!name) continue;
        const size = Math.min(bh, (bw * 0.95) / Math.max(scriptWidth(name, 1), 0.001));
        drawScript(page, name, bx + 2, by + size * 0.22, size);
      } else {
        const t = fitText(font, initialsOfName(o.facts.name), bw - 2, bh);
        page.drawText(t.text, { x: bx + 1, y: by + (bh - t.size) / 2 + 1, size: t.size, font, color: rgb(0.08, 0.1, 0.25) });
      }
      drawn.push(f.id);
      continue;
    }
    const v = fieldValue(f, o.facts);
    if (!v.trim()) continue;
    const t = fitText(font, v, bw - 2, bh);
    page.drawText(t.text, { x: bx + 1, y: by + Math.max(1, (bh - t.size) / 2), size: t.size, font, color: rgb(0.05, 0.05, 0.1) });
    drawn.push(f.id);
  }
  return { bytes: await doc.save({ useObjectStreams: true }), drawn };
}
