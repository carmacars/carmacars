import 'server-only';
import { capped } from '@/lib/capped-body';
import { portalAct } from './index';

// REQ-844 slice 5: a portal button that sends a file (a photo, a PDF, a clip). The app posts a form: `action` (a named
// action of ./fns*.ts), `p` (its other values as JSON) and the files, or `target` (a fleet upload step, run as
// "fleet.<target>") with plain fields and one `file`. Each file reaches the action as { name, type, b64 }, the shape the
// areas' actions turn back into the File the website's own action or route reads. No rule here.
export type FilePart = { name: string; type: string; b64: string };
const MAX_BYTES = 30_000_000;
const NAME = /^[a-z_][a-zA-Z0-9_.]{1,60}$/;

export async function portalUpload(req: Request): Promise<unknown> {
  const tooLarge = { ok: false, code: 'too_large', message: 'That file is too large to send.' };
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return tooLarge;
  const body = await capped(req, MAX_BYTES);
  if (!body) return tooLarge;
  const form = await new Response(body, { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData().catch(() => null);
  if (!form) return { ok: false, code: 'invalid', message: 'Send the file again.' };
  const target = form.get('target');
  const action = typeof target === 'string' && target ? `fleet.${target}` : String(form.get('action') ?? '');
  if (!NAME.test(action)) return { ok: false, code: 'invalid', message: 'Unknown step.' };
  let p: Record<string, unknown> = {};
  const raw = form.get('p');
  if (typeof raw === 'string' && raw) {
    try { const j = JSON.parse(raw) as unknown; if (j && typeof j === 'object' && !Array.isArray(j)) p = j as Record<string, unknown>; } catch { return { ok: false, code: 'invalid', message: 'Send the file again.' }; }
  }
  for (const [k, v] of form.entries()) {
    if (k === 'action' || k === 'target' || k === 'p' || k === 'once') continue;
    p[k] = typeof v === 'string' ? v : { name: v.name || 'file', type: v.type || 'application/octet-stream', b64: Buffer.from(await v.arrayBuffer()).toString('base64') } satisfies FilePart;
  }
  const run = () => portalAct('fn', action, p) as Promise<{ ok: boolean }>;
  // REQ-1370: the app's queue sends a file again when the answer was lost: the same key, so it is attached once
  const key = form.get('once');
  const user = key ? await (await import('@/server/portal/data')).currentUser() : null;
  return user ? (await import('@/server/once')).onceFor(user.id, key, run) : run();
}

/** The website form a fleet upload step posts: every text value as a field, every file as a File. */
export function formOf(p: Record<string, unknown>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'string') fd.set(k, v);
    else if (v && typeof v === 'object' && typeof (v as FilePart).b64 === 'string') { const f = v as FilePart; fd.set(k, new File([Buffer.from(f.b64, 'base64')], f.name, { type: f.type })); }
  }
  return fd;
}
/** A photo as the data URL the website's JSON reads take ({ image }). */
export const dataUrl = (v: unknown) => { const f = v as FilePart | undefined; return f?.b64 ? `data:${f.type};base64,${f.b64}` : ''; };
