import 'server-only';
import { sha256Hex } from '@/server/links';
import { proofKind } from '@/features/money/etransfer';

export type EtransferProof = { path: string; sha256: string; mime: string };

// REQ-791: the e-Transfer proof, stored once for Sales (3610) and the renter (3650). The screenshot or PDF goes into the
// documents bucket under the booking, then `record` reports it to the database; when the database refuses, the file is
// removed again. Returns null when the file is not a JPG, PNG or PDF.
export async function withEtransferProof<T>(booking: string, file: File, record: (proof: EtransferProof) => Promise<T>): Promise<T | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = proofKind(bytes);
  if (!kind) return null;
  const key = `etransfer/${booking}/${crypto.randomUUID()}.${kind.ext}`;
  const { storage } = await import('@/integrations/storage');
  const s = await storage();
  await s.put('documents', key, bytes, kind.mime);
  try { return await record({ path: key, sha256: await sha256Hex(bytes), mime: kind.mime }); }
  catch (e) { await s.remove('documents', key).catch(() => undefined); throw e; }
}
