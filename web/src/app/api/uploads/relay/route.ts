import { NextResponse } from 'next/server';
import { storage } from '@/integrations/storage';
import type { Bucket } from '@/integrations/storage/types';
import { capped } from '@/lib/capped-body';
import { imageSniff, isPdf } from '@/lib/file-sniff';
import { foreignOrigin } from '@/lib/security/same-origin';
import { currentUser } from '@/server/portal/data';
import { readToken } from '@/server/links';

// REQ-1312: the last try of an upload (features/uploads/send-file.ts). When the browser cannot put the file in storage
// itself, it sends it here with the same ticket and our server stores it. The ticket names the person, the bucket, the key
// and the type, is signed and lasts minutes; the action that confirms the upload reads and records it as before.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const MAX = 15 * 1024 * 1024;   // the storage bucket's own limit; each upload's action checks its smaller one
const PURPOSES = ['upload', 'protection', 'owner-upload', 'staff-doc'] as const;
const no = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status, headers: H });

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return no(403, 'Not permitted.');
  const token = req.headers.get('x-upload-ticket');
  let t: { key: string; ct: string; u: string; bucket?: Bucket } | null = null;
  for (const p of PURPOSES) t ??= await readToken<{ key: string; ct: string; u: string; bucket?: Bucket }>(p, token);
  if (!t) return no(403, 'The upload link expired.');
  const user = await currentUser();
  if (!user || user.id !== t.u) return no(403, 'Not permitted.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return no(413, 'The file must be under 15 MB.');
  // a request may give no length: the read itself stops past the limit
  const bytes = await capped(req, MAX);
  if (!bytes?.byteLength) return no(413, 'The file must be under 15 MB.');
  const s = imageSniff(bytes);
  if (t.ct !== (s.jpg ? 'image/jpeg' : s.png ? 'image/png' : isPdf(bytes) ? 'application/pdf' : '')) return no(400, 'That file is not a photo or PDF we can read.');
  try {
    // once stored, a file is never replaced with its own ticket (staff may have looked at it): sent again, the first one stands
    const s3 = await storage(), bucket = t.bucket ?? 'documents';
    if (!(await s3.exists(bucket, t.key))) await s3.put(bucket, t.key, bytes, t.ct);
  } catch (e) {
    console.error('upload relay', e instanceof Error ? e.message : 'storage');
    return no(502, 'Storage did not take the file.');
  }
  return NextResponse.json({ ok: true }, { headers: H });
}
