// REQ-739: the signed copy of a PDF to sign: the original pages, untouched, with each signer's boxes filled (the drawn
// signature or the typed name, initials, printed name, date), then a certificate page for the whole document (time, method,
// IP address, device, the SHA-256 each signer signed). Runs on the server, and in Node for the tests.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Box } from './pdf-layout.ts';

export interface StampSigner {
  name: string; email?: string | null; role: string; signedAt: string; method: string | null; typedName?: string | null; drawnPng?: Uint8Array | null;
  ip?: string | null; device?: string | null; sha?: string | null;
}
export interface StampInput { source: Uint8Array; boxes: Box[]; signers: StampSigner[]; title: string; sourceSha: string; createdAt: Date }

// the standard fonts hold Latin-1 only: anything else prints as ? rather than stopping the signing
const safe = (s: string) => s.replace(/[^\x20-\x7e -ÿ]/g, '?');
const dateOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }); };
const stampOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : `${d.toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })} (Toronto)`; };

function fit(text: string, font: PDFFont, max: number, size: number) { let s = size; while (s > 6 && font.widthOfTextAtSize(text, s) > max) s -= 0.5; return s; }

function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  const out: string[] = []; let line = '';
  for (const word of text.split(/\s+/)) {
    // a long unbroken word (a hash) is cut where it no longer fits
    let w = word;
    while (font.widthOfTextAtSize(w, size) > max) { let n = w.length - 1; while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > max) n--; if (line) { out.push(line); line = ''; } out.push(w.slice(0, n)); w = w.slice(n); }
    const t = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > max && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

export async function stampPdf(i: StampInput): Promise<Uint8Array> {
  const doc = await PDFDocument.load(i.source, { ignoreEncryption: false });
  const sans = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), script = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const pages = doc.getPages();
  for (const b of i.boxes) {
    const pg = pages[b.page - 1]; const s = i.signers[b.signer];
    if (!pg || !s) continue;
    const { width: W, height: H } = pg.getSize();
    const x = b.x * W, w = b.w * W, h = b.h * H, y = H - (b.y + b.h) * H;
    if (b.kind === 'signature') {
      if (s.drawnPng?.length) {
        const img = await doc.embedPng(s.drawnPng);
        const k = Math.min(w / img.width, h / img.height);
        pg.drawImage(img, { x, y, width: img.width * k, height: img.height * k });
      } else {
        const t = safe(s.typedName || s.name);
        pg.drawText(t, { x, y: y + h * 0.2, size: fit(t, script, w, Math.min(26, h * 0.8)), font: script, color: rgb(0.05, 0.1, 0.4) });
      }
    } else {
      const t = safe(b.kind === 'date' ? dateOf(s.signedAt) : b.kind === 'initials' ? (s.typedName || s.name).split(/\s+/).map((p) => p[0] ?? '').join('').toUpperCase() : s.name);
      pg.drawText(t, { x, y: y + Math.max(1, h * 0.25), size: fit(t, sans, w, Math.min(11, h * 0.85)), font: sans, color: rgb(0, 0, 0) });
    }
  }
  certificate(doc, sans, bold, i);
  doc.setTitle(safe(`${i.title}, signed`)); doc.setCreationDate(i.createdAt); doc.setModificationDate(i.createdAt);
  return doc.save();
}

function certificate(doc: PDFDocument, sans: PDFFont, bold: PDFFont, i: StampInput) {
  const M = 54, W = 612, H = 792, max = W - 2 * M;
  let page: PDFPage = doc.addPage([W, H]); let y = H - M;
  const line = (t: string, f: PDFFont, size: number, gap = 4) => {
    for (const l of wrap(safe(t), f, size, max)) { if (y < M + size) { page = doc.addPage([W, H]); y = H - M; } page.drawText(l, { x: M, y, size, font: f }); y -= size + gap; }
  };
  line('Certificate of signing', bold, 18, 10);
  line(i.title, bold, 11, 4);
  line(`SHA-256 of the document as sent: ${i.sourceSha}`, sans, 8, 12);
  i.signers.forEach((s, n) => {
    line(`${n + 1}. ${s.name}, ${s.role}`, bold, 10, 3);
    if (s.email) line(`Personal email ${s.email}`, sans, 9, 2);
    line(`Signed ${stampOf(s.signedAt)} by ${s.method === 'drawn' ? 'drawn signature' : 'typed name'}`, sans, 9, 2);
    if (s.ip) line(`IP address ${s.ip}`, sans, 9, 2);
    if (s.device) line(`Device ${s.device}`, sans, 8, 2);
    if (s.sha) line(`SHA-256 signed ${s.sha}`, sans, 8, 10);
  });
}
