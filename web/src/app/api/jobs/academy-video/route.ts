import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { jobAuthorized } from '@/server/job-auth';
import { LESSON_MAX_BYTES } from '@/features/academy/video';
import { byteRange } from '@/lib/byte-range';

// r50 hotfix 2 (5260, REQ-154): the academy-videos job (web/scripts/academy-videos.mjs) renders lesson videos on the
// server. GET: the lessons with no current video (their scenes and hash). POST ?lesson=&hash=&seconds=&version= (an MP4 body):
// stored privately under academy/videos/<lesson>/ and kept as the lesson's video when the lesson is unchanged; the files of
// the lesson's retired videos are deleted (REQ-154: the old silent files are replaced). GET ?stored=1: the current video of
// each lesson, and GET ?file=<path>: one stored file (byte ranges), for the job's check of every stored video (REQ-154).
// The jobs' bearer token, compared in constant time.
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f-]{36}$/;
const H = { 'cache-control': 'no-store' };
const FILE = /^academy\/videos\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm)$/;

export async function GET(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  const q = new URL(req.url).searchParams;
  if (q.get('stored')) return NextResponse.json(await rpc('server_academy_videos_stored', {}, { role: 'service_role' }), { headers: H });
  const file = q.get('file');
  if (file !== null) {
    if (!FILE.test(file)) return new NextResponse('Unknown file', { status: 400, headers: H });
    const { storage } = await import('@/integrations/storage');
    const body = await (await storage()).get('documents', file).catch(() => null);
    if (!body) return new NextResponse('Not found', { status: 404, headers: H });
    const head = { ...H, 'content-type': file.endsWith('.mp4') ? 'video/mp4' : 'video/webm', 'accept-ranges': 'bytes' };
    const range = byteRange(req.headers.get('range'), body.byteLength);
    if (range === 'bad') return new NextResponse(null, { status: 416, headers: { ...head, 'content-range': `bytes */${body.byteLength}` } });
    if (range) return new NextResponse(body.slice(range[0], range[1] + 1) as unknown as BodyInit, { status: 206, headers: { ...head, 'content-range': `bytes ${range[0]}-${range[1]}/${body.byteLength}` } });
    return new NextResponse(body as unknown as BodyInit, { headers: head });
  }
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
    const r = (await rpc('server_academy_video_save', { p: { lesson, hash, path: key, seconds, bytes: bytes.byteLength, version } }, { role: 'service_role' })) as { saved: string | null; kept: string; retired_paths?: string[] };
    if (!r.saved) await st.remove('documents', key).catch(() => undefined);
    // the replaced files (a file already gone is skipped)
    for (const old of r.retired_paths ?? []) if (old !== key) await st.remove('documents', old).catch(() => undefined);
    return NextResponse.json({ ok: true, saved: r.saved, kept: r.kept, retired: (r.retired_paths ?? []).length }, { headers: H });
  } catch (e) {
    await st.remove('documents', key).catch(() => undefined);
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not saved' }, { status: 400, headers: H });
  }
}
