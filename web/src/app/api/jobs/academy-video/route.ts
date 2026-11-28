import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized } from '@/server/job-auth';
import { LESSON_MAX_BYTES } from '@/features/academy/video';

// r50 hotfix 2 (5260, REQ-154): the academy-videos job (web/scripts/academy-videos.mjs) renders lesson videos on the
// server. GET: the lessons with no current video (their scenes and hash). POST ?lesson=&hash=&seconds=&version= (an MP4 body):
// stored privately under academy/videos/<lesson>/ and kept as the lesson's video when the lesson is unchanged. The jobs'
// bearer token, compared in constant time.
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f-]{36}$/;
const H = { 'cache-control': 'no-store' };

export async function GET(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const q = new URL(req.url).searchParams;
  const limit = Number(q.get('limit') ?? '') || null;
  const version = Number(q.get('version') ?? '') || null;
  const r = await rpc('server_academy_videos_missing', { p: { limit, version } }, { role: 'service_role' });
  return NextResponse.json(r, { headers: H });
}

export async function POST(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const q = new URL(req.url).searchParams;
  const lesson = q.get('lesson') ?? '';
  const hash = q.get('hash') ?? '';
  const seconds = Number(q.get('seconds') ?? 0);
  const version = Math.max(1, Math.floor(Number(q.get('version') ?? 1)) || 1);
  if (!UUID.test(lesson) || !/^[0-9a-f]{32}$/.test(hash) || !(seconds > 0 && seconds <= 3600)) return NextResponse.json({ ok: false, message: 'lesson, hash and seconds' }, { status: 400, headers: H });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > LESSON_MAX_BYTES) return NextResponse.json({ ok: false, message: 'size' }, { status: 413, headers: H });
  // MP4: "ftyp" at byte 4
  if (!(bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70)) return NextResponse.json({ ok: false, message: 'Not an MP4' }, { status: 415, headers: H });
  const key = `academy/videos/${lesson}/${crypto.randomUUID()}.mp4`;
  const { storage } = await import('@/integrations/storage');
  const st = await storage();
  await st.put('documents', key, bytes, 'video/mp4');
  try {
    const r = (await rpc('server_academy_video_save', { p: { lesson, hash, path: key, seconds, bytes: bytes.byteLength, version } }, { role: 'service_role' })) as { saved: string | null; kept: string };
    if (!r.saved) await st.remove('documents', key).catch(() => undefined);
    return NextResponse.json({ ok: true, ...r }, { headers: H });
  } catch (e) {
    await st.remove('documents', key).catch(() => undefined);
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not saved' }, { status: 400, headers: H });
  }
}
