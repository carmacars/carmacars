import { NextResponse, type NextRequest } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { storage, type Bucket } from '@/integrations/storage';
import { isSourcePath } from '@/features/gemini-studio/studio';
import { studioDead } from '@/server/gemini-studio';

// REQ-743: one source image of a waiting view, from the site's own address, so the studio page can copy it to the clipboard
// for the Gemini app (a copy needs the picture's bytes from the same site). Admin only; the car photo buckets only.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store' };

export async function GET(req: NextRequest) {
  let admin: Awaited<ReturnType<typeof assertAdmin>>;
  try { admin = await assertAdmin(); } catch { return new NextResponse('Not permitted', { status: 403, headers: H }); }
  const bucket = req.nextUrl.searchParams.get('bucket') ?? '';
  const path = req.nextUrl.searchParams.get('path') ?? '';
  if (!isSourcePath(bucket, path)) return new NextResponse('Not a car photo', { status: 400, headers: H });
  const s = await storage();
  const bytes = await s.get(bucket as Bucket, path).catch(() => null);
  if (!bytes) {
    // REQ-1150: a file that is not there is marked dead, so the studio offers the next readable photo instead
    if (!(await s.exists(bucket as Bucket, path).catch(() => true))) await studioDead(admin.id, bucket, path).catch(() => undefined);
    return new NextResponse('Not found', { status: 404, headers: H });
  }
  const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
  return new NextResponse(bytes as unknown as BodyInit, { headers: { ...H, 'content-type': type } });
}
