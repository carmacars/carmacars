import { toStandardImage } from './standard-image';
import { Refused } from './outbox-core';
import type { Job, Result } from './outbox-core';

// One file to a form route: the picked photo is made a standard JPEG (formats.ts) and posted with the route's fields. A
// refusal (not a photo, not permitted) is shown and not repeated; a lost connection or a busy server is tried again.
export async function sendForm(job: Job): Promise<Result> {
  const { url, angle, ...fields } = job.args;
  let body: Blob;
  try { body = await toStandardImage(job.blob as File); }
  catch (e) { throw new Refused(e instanceof Error ? e.message : 'That file could not be read.'); }
  const fd = new FormData();
  fd.append('file', body, 'photo.jpg');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(url!, { method: 'POST', body: fd, credentials: 'same-origin' });
  const j = (await r.json().catch(() => null)) as { ok?: boolean; path?: string; bucket?: string; message?: string } | null;
  if (j?.ok && j.path) return { bucket: j.bucket ?? 'condition-photos', path: j.path, name: job.name, angle: angle ?? null };
  if (r.status >= 500 || r.status === 429 || !j) throw new Error('busy');
  throw new Refused(j.message ?? 'The photo could not be uploaded.');
}
