import { NextResponse, after } from 'next/server';
import { env } from '@/lib/env';
import { MAX_LENS_BYTES, cleanLens } from '@/features/lens/model';
import { lensIngest, lensSampled, lensState, lensWantCopy } from '@/server/lens';
import { isBot } from '@/lib/track/shared';
import { foreignOrigin } from '@/lib/security/same-origin';

// Lens (REQ-1096, REQ-1097): the recorder's route. The start of a page and the poll answer from memory (server/lens.ts);
// clicks, the end of a page, a masked copy and a live frame are stored by one database call (server_lens_ingest), which
// checks that the session exists and gave analytics consent. A frame is stored only while a staff member is watching.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const none = () => new Response(null, { status: 204, headers: H });
const lastWrite = new Map<string, number>();

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false }, { status: 403, headers: H });
  const allowHeadless = env().APP_ENV !== 'production' && process.env.TRACK_ALLOW_HEADLESS !== '0';
  if (isBot(req.headers.get('user-agent'), allowHeadless)) return none();
  const text = await req.text();
  if (text.length > MAX_LENS_BYTES) return NextResponse.json({ ok: false }, { status: 413, headers: H });
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return NextResponse.json({ ok: false }, { status: 400, headers: H }); }
  const b = cleanLens(raw);
  if (!b) return NextResponse.json({ ok: false }, { status: 400, headers: H });
  const s = await lensState();
  if (!s.on) return NextResponse.json({ on: false }, { headers: H });
  const rec = lensSampled(b.sid, s.sample);
  const watch = s.live && s.watching.has(b.sid);
  if (b.poll || b.start) return NextResponse.json({ on: true, rec, watch, want: b.start ? lensWantCopy(b.path, b.dev) : false }, { headers: H });
  // a frame nobody is watching is not stored; a page's own writes come at most every 1.5 seconds, but one that carries clicks or the
  // page's copy is always kept: the browser has already let go of them, so they would be lost (REQ-1245)
  if (b.live && !watch) return NextResponse.json({ on: true, rec, watch: false }, { headers: H });
  const now = Date.now();
  if (!b.fin && !b.live && !b.z && !b.clicks.length && now - (lastWrite.get(b.sid) ?? 0) < 1500) return none();
  if (lastWrite.size > 5000) lastWrite.clear();
  lastWrite.set(b.sid, now);
  const p = lensIngest(b).catch(() => null);
  if (b.fin) { after(() => p); return none(); }
  const out = await Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), 2000))]);
  after(() => p);
  return NextResponse.json({ on: true, rec, watch: out?.watch ?? watch }, { headers: H });
}
