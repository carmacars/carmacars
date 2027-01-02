import 'server-only';
import { sha256Hex } from '@/server/links';
import { imageSniff } from '@/lib/file-sniff';

// One place that stores a staff upload (R50 hotfix 2, 5143; REQ-976/978 add payment proofs and claim files): each file is
// checked by its bytes (a photo or a PDF, under 15 MB) and stored in the private documents bucket under a key the server
// builds (<folder>/<year>/<uploader>/<uuid>.<ext>); the database then files it and refuses a key that is not the caller's own.
const MAX = 15_000_000;
export type UploadStored = { path: string; mime: string; sha256: string };
export type UploadFolder = 'expenses' | 'permits' | 'payments' | 'claims' | 'rideshare' | 'quotes' | 'tolls';

export async function storeUpload(file: unknown, folder: UploadFolder, owner?: string): Promise<UploadStored> {
  if (!(file instanceof Blob) || file.size === 0) throw new Error('Choose a photo or a PDF.');
  if (file.size > MAX) throw new Error('Each file must be under 15 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { jpg, png } = imageSniff(bytes);
  const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (!jpg && !png && !pdf) throw new Error('Use a photo (JPEG or PNG) or a PDF.');
  const [ext, mime] = pdf ? ['pdf', 'application/pdf'] : jpg ? ['jpg', 'image/jpeg'] : ['png', 'image/png'];
  const path = `${folder}/${new Date().getUTCFullYear()}/${owner ? `${owner}/` : ''}${crypto.randomUUID()}.${ext}`;
  const { storage } = await import('@/integrations/storage');
  await (await storage()).put('documents', path, bytes, mime);
  return { path, mime, sha256: await sha256Hex(bytes) };
}

export async function unstoreUploads(paths: string[]) {
  const { storage } = await import('@/integrations/storage');
  const s = await storage();
  await Promise.all(paths.map((p) => s.remove('documents', p).catch(() => undefined)));
}
