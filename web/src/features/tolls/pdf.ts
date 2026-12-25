'use client';

// PDF in the browser (pdf.js, loaded only when a PDF is opened): the text layer of each page as lines with their
// position, and each page drawn to a canvas for the review screen and for the vision model when a page has no
// text (a scan). The worker script is served from /vendor/pdfjs (the file of the installed pdfjs-dist; a unit test
// checks they match). The legacy build, the same one the server reads PDFs with (server/mobile/portal): one copy of
// pdf.js in the server bundle instead of two (Dec 12: 0.45 MiB of the Worker).
type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
export type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;
let lib: Promise<PdfJs> | null = null;
async function pdfjs(): Promise<PdfJs> {
  lib ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'; return m; });
  return lib;
}

export async function openPdf(bytes: ArrayBuffer | Uint8Array): Promise<PdfDoc> {
  const m = await pdfjs();
  const data = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes.slice(0));
  return m.getDocument({ data, isEvalSupported: false, disableFontFace: false }).promise;
}

export { pdfLines } from './pdf-lines';

/** One page drawn on a canvas at a width (the review screen), or as a JPEG for the vision model. */
/** forms: the filled fields drawn on the page too (pdf.js AnnotationMode.ENABLE), as printed; by default pdf.js leaves
 *  form fields to its HTML layer and the canvas shows them empty. */
export async function drawPage(doc: PdfDoc, n: number, canvas: HTMLCanvasElement, width: number, forms = false): Promise<{ width: number; height: number }> {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp1.width });
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, ...(forms ? { annotationMode: 1 } : {}) }).promise;
  return { width: canvas.width, height: canvas.height };
}
export async function pageJpeg(doc: PdfDoc, n: number, longSide = 1600, forms = false): Promise<string> {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const c = document.createElement('canvas');
  await drawPage(doc, n, c, Math.round(vp1.width >= vp1.height ? longSide : (longSide * vp1.width) / vp1.height), forms);
  return c.toDataURL('image/jpeg', 0.85);
}

/** A photo or a scan made small for the vision model (long side in pixels), as a JPEG data URL. */
export async function imageJpeg(src: Blob | string, longSide = 1600): Promise<{ dataUrl: string; width: number; height: number }> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('The image could not be opened')); i.src = url; });
    const k = Math.min(1, longSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || 1) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || 1) * k));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/jpeg', 0.85), width: c.width, height: c.height };
  } finally { if (typeof src !== 'string') URL.revokeObjectURL(url); }
}

/** Ask the vision model about one image (the server checks who may, and the day's allowance). */
export async function askVision(purpose: 'toll_read' | 'plate_detect' | 'receipt_read' | 'quote_read' | 'agreement_fields', image: string, extra: { photo?: string; vehicle?: string; width?: number; height?: number } = {}): Promise<{ ok: true; model: string; neurons: number; data: unknown } | { ok: false; message: string; reason?: string }> {
  try {
    const r = await fetch('/api/staff/vision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ purpose, image, ...extra }) });
    const j = (await r.json().catch(() => null)) as ({ ok: true; model: string; neurons: number; data: unknown } | { ok: false; message: string; reason?: string }) | null;
    if (!j) return { ok: false, message: r.status >= 500 ? 'The server did not answer. Try again in a minute.' : `The request failed (${r.status}).` };
    return j;
  } catch { return { ok: false, message: 'No connection. Try again.' }; }
}
