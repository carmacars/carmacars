import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { currentUser } from '@/server/portal/data';
import { ipKey, storedPage } from '@/lib/track/shared';
import { env } from '@/lib/env';
import { foreignOrigin } from '@/lib/security/same-origin';
import { clientIp } from '@/lib/security/client-ip';

// Discount games (migrations 0069 and 0081): the claim, and the request-to-book form's play. The site's game itself
// (settings, the play, the reveal) is read straight from the database by the browser; the claim comes here, once per
// visitor at most, so the server can say who is signed in and rate-limit by a salted key of the network address (the
// address is never stored). The database checks everything again, creates the code, the lead and the task, and
// queues the email. 0081: { action: 'start', p } starts (or with p.dry only checks) a play of the request-to-book
// form, where signed-in renters may play too: the server passes who is signed in, the database refuses staff. r50 (5040): also p.context
// 'site', the site's own game for signed-in people (staff play it as a preview, and their claim is refused). 0171:
// p.replay_of (a replay prize's play) starts the second game. 5600 (REQ-730): { action: 'pump', p: { token, step, ms } } starts
// and stops the gas pump; the database draws the meter and reads the stop.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const H = { 'cache-control': 'no-store' };
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined);
const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(Math.round(v), max)) : 0);

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false }, { status: 403, headers: H });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (b && b.action === 'start') return start(b.p);
  if (b && b.action === 'pump') return pump(b.p);
  if (b && b.action === 'points') return points(b.p);
  if (!b || typeof b.token !== 'string' || !/^[0-9a-f]{64}$/.test(b.token)) return NextResponse.json({ ok: false, error: 'not_found', message: 'This game has ended. Reload the page.' }, { status: 400, headers: H });
  const user = await currentUser().catch(() => null);
  const ip = clientIp((n) => req.headers.get(n), env().APP_ENV !== 'local');
  const p = {
    token: b.token, first_name: str(b.first_name, 80), email: str(b.email, 200), phone: str(b.phone, 40), marketing: b.marketing === true,
    sid: str(b.sid, 36), cars_viewed: int(b.cars_viewed, 500), pages_viewed: int(b.pages_viewed, 5000), seconds: int(b.seconds, 86400),
    city: req.headers.get('cf-ipcity'), region: req.headers.get('cf-region-code'), country: req.headers.get('cf-ipcountry'),
    ip_key: await ipKey(ip, (env().SUPABASE_SERVICE_ROLE_KEY ?? 'local').slice(-24)).catch(() => null)
  };
  try {
    const r = await rpc('server_game_claim', { p: p as unknown as Json, p_user: user?.id }, SR);
    return NextResponse.json(r, { headers: H });
  } catch (e) {
    console.error('game claim', e instanceof Error ? e.message.slice(0, 300) : e);
    return NextResponse.json({ ok: false, error: 'unavailable', message: 'We could not send the code. Please try again.' }, { status: 500, headers: H });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function start(raw: unknown) {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof q.vid !== 'string' || !UUID.test(q.vid)) return NextResponse.json({ ok: false, reason: 'bad ids' }, { status: 400, headers: H });
  const seen = Array.isArray(q.seen) ? q.seen.filter((x): x is string => typeof x === 'string' && /^[a-z]{3,12}$/.test(x)).slice(0, 10) : [];
  // 0171: Play again on a replay prize (the database checks the play is this visitor's or this account's)
  const replay = typeof q.replay_of === 'string' && /^[0-9a-f]{64}$/.test(q.replay_of) ? { replay_of: q.replay_of } : {};
  const p = { vid: q.vid, sid: typeof q.sid === 'string' && UUID.test(q.sid) ? q.sid : undefined, device: str(q.device, 10), path: storedPage(q.path), context: q.context === 'site' ? 'site' : 'booking', seen, dry: q.dry === true, ...replay };
  const user = await currentUser().catch(() => null);
  try {
    const r = await rpc('server_game_start', { p: p as unknown as Json, p_user: user?.id }, SR);
    return NextResponse.json(r, { headers: H });
  } catch (e) {
    console.error('game start', e instanceof Error ? e.message.slice(0, 300) : e);
    return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 500, headers: H });
  }
}

// 5600: the gas pump's Start ({ token, step: 'go' }) and Stop ({ token, step: 'stop', ms }); the token gates it
async function pump(raw: unknown) {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof q.token !== 'string' || !/^[0-9a-f]{64}$/.test(q.token) || (q.step !== 'go' && q.step !== 'stop')) return NextResponse.json({ ok: false, reason: 'bad' }, { status: 400, headers: H });
  const p = { token: q.token, step: q.step, ...(q.step === 'stop' && typeof q.ms === 'number' && Number.isFinite(q.ms) ? { ms: Math.max(0, Math.min(Math.floor(q.ms), 600_000)) } : {}) };
  try {
    const r = await rpc('server_game_pump', { p: p as unknown as Json }, SR);
    return NextResponse.json(r, { headers: H });
  } catch (e) {
    console.error('game pump', e instanceof Error ? e.message.slice(0, 300) : e);
    return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 500, headers: H });
  }
}

// 5601: a signed-in winner takes Rewards points instead of the code ({ token, dry? }: dry answers with the points offered)
async function points(raw: unknown) {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof q.token !== 'string' || !/^[0-9a-f]{64}$/.test(q.token)) return NextResponse.json({ ok: false, error: 'not_found', message: 'This game has ended. Reload the page.' }, { status: 400, headers: H });
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ ok: false, error: 'not_allowed', message: 'Sign in to take points.' }, { status: 401, headers: H });
  try {
    const r = await rpc('server_game_claim_points', { p: { token: q.token, ...(q.dry === true ? { dry: true } : {}) } as unknown as Json, p_user: user.id }, SR);
    return NextResponse.json(r, { headers: H });
  } catch (e) {
    console.error('game points', e instanceof Error ? e.message.slice(0, 300) : e);
    return NextResponse.json({ ok: false, error: 'failed', message: 'We could not add the points. Please try again.' }, { status: 500, headers: H });
  }
}
