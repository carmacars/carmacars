import 'server-only';

// REQ-844: a file the app sends through portal.act (JSON) arrives as { name, type, b64 }; the website's action takes the
// FormData its own form posts. formOf builds that FormData: plain values as text, a file as the File the browser sends.
export type Upload = { name: string; type: string; b64: string };
export const isUpload = (v: unknown): v is Upload => !!v && typeof v === 'object' && typeof (v as Upload).b64 === 'string' && typeof (v as Upload).name === 'string';
export const fileOf = (v: Upload) => new File([Buffer.from(v.b64, 'base64')], v.name, { type: v.type });
export function formOf(p: Record<string, unknown>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) f.set(k, isUpload(v) ? fileOf(v) : v instanceof File ? v : String(v));
  return f;
}
