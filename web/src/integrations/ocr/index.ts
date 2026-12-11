import 'server-only';
import { env } from '@/lib/env';
import { decodeImage, smallJpegDataUrl } from '@/features/licence/barcode';

// REQ-835: the server's own OCR (carmacars-ocr, tesseract, infra/vps/ai/ocr). A photo is read here first; the caller checks
// the text with its own rules (a VIN's check digit, Ontario's licence number rule, a plate's format) and asks the vision
// model only when the text does not pass. The photo never leaves the server. Never throws: null means "no text".
export interface OcrText { text: string; conf: number }

/** The text on a photo (a data URL or bytes), at most `max` pixels on the long side, or null when OCR is not there or failed. */
export async function ocrRead(image: string | Uint8Array, opts: { psm?: 3 | 4 | 6 | 11; whitelist?: string; max?: number } = {}, f: typeof fetch = fetch): Promise<OcrText | null> {
  const base = env().LOCAL_OCR_URL?.trim();
  if (!base || env().LLM_PROVIDER === 'fake') return null;
  try {
    const bytes = typeof image === 'string' ? Uint8Array.from(atob(image.replace(/^data:[^,]+,/, '')), (c) => c.charCodeAt(0)) : image;
    const img = decodeImage(bytes);
    if (!img) return null;
    const jpg = smallJpegDataUrl(img, opts.max ?? 2000);
    const body = Uint8Array.from(atob(jpg.replace(/^data:[^,]+,/, '')), (c) => c.charCodeAt(0));
    const q = new URLSearchParams({ psm: String(opts.psm ?? 6), ...(opts.whitelist ? { whitelist: opts.whitelist } : {}) });
    const r = await f(`${base.replace(/\/$/, '')}/ocr?${q}`, { method: 'POST', body: body as BodyInit, signal: AbortSignal.timeout(70_000) });
    if (!r.ok) return null;
    const j = (await r.json().catch(() => null)) as { text?: unknown; conf?: unknown } | null;
    return typeof j?.text === 'string' ? { text: j.text, conf: typeof j.conf === 'number' ? j.conf : 0 } : null;
  } catch { return null; }
}
