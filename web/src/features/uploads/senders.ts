import { confirmOwnerUpload, createOwnerUpload } from '@/server/actions/owner';
import type { UploadKind } from '@/features/owner/OwnerUpload';
import { toStandardImage } from './standard-image';
import { sendFile } from './send';
import { SendError } from './send-file';
import { Refused } from './outbox-core';
import type { Job, Result } from './outbox-core';

// One file to a form route: the picked photo is made a standard JPEG (formats.ts) and posted with the route's fields. A
// refusal (not a photo, not permitted) is shown and not repeated; a lost connection or a busy server is tried again.
export async function sendForm(job: Job): Promise<Result> {
  const { url, angle, ...fields } = job.args;
  const file = job.blob as File;
  // a video (an accident) goes as it is
  const video = file.type.startsWith('video/');
  let body: Blob;
  try { body = video ? file : await toStandardImage(file); }
  catch (e) { throw new Refused(e instanceof Error ? e.message : 'That file could not be read.'); }
  const fd = new FormData();
  fd.append('file', body, video ? job.name || 'video' : 'photo.jpg');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(url!, { method: 'POST', body: fd, credentials: 'same-origin' });
  const j = (await r.json().catch(() => null)) as { ok?: boolean; path?: string; bucket?: string; video?: boolean; message?: string } | null;
  if (j?.ok && j.path) return { bucket: j.bucket ?? 'condition-photos', path: j.path, name: job.name, angle: angle ?? null, video: !!j.video };
  if (r.status >= 500 || r.status === 429 || r.status === 401 || !j) throw new Error('busy');
  throw new Refused(j.message ?? 'The photo could not be uploaded.');
}

/** An owner's document: a short-lived link straight to private storage, then recorded (server/actions/owner.ts). */
export async function sendOwnerDoc(job: Job): Promise<Result> {
  const file = job.blob as File;
  const pdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
  let body: Blob;
  try { body = pdf ? file : await toStandardImage(file); }
  catch (e) { throw new Refused(e instanceof Error ? e.message : 'That file could not be read.'); }
  // REQ-1312: up to three tries, each with a new link, the last through our own server
  try {
    await sendFile({ body, link: () => createOwnerUpload(job.args.vehicle!, job.args.kind as UploadKind, pdf ? 'application/pdf' : 'image/jpeg', body.size), confirm: confirmOwnerUpload });
  } catch (e) {
    // no signal or a slow one: the queue tries again later; a refusal is shown
    if (e instanceof SendError && e.why !== 'answer' && e.why !== 'refused') throw new Error('busy');
    throw new Refused(e instanceof Error ? e.message : 'The file could not be uploaded.');
  }
  return { path: job.id };
}

// a photo or PDF that goes with a few words, through its own server action (fee evidence, a claim photo, an owner's
// onboarding photo): args are the form's fields, "name" the file's field
export async function sendAction(job: Job): Promise<Result> {
  const file = job.blob as File;
  const pdf = file.type === 'application/pdf';
  let body: Blob;
  try { body = pdf ? file : await toStandardImage(file); }
  catch (e) { throw new Refused(e instanceof Error ? e.message : 'That file could not be read.'); }
  const fd = new FormData();
  for (const [k, v] of Object.entries(job.args)) fd.set(k, v);
  fd.set('file', new File([body], pdf ? 'photo.pdf' : 'photo.jpg', { type: pdf ? 'application/pdf' : 'image/jpeg' }));
  const r = job.sender === 'evidence' ? await (await import('@/server/actions/fee-evidence')).feeEvidenceUpload(fd)
    : job.sender === 'claim-item' ? await (await import('@/server/actions/money-edits')).claimItem(fd)
      : await (await import('@/server/actions/onboarding')).onboardingPhotoAdd(fd);
  if (!r.ok) throw new Refused(r.message);
  return { path: job.id };
}
