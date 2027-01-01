import { NextResponse } from 'next/server';
import { foreignOrigin } from '@/lib/security/same-origin';
import { msgDo, msgRead, msgWho } from '@/server/messenger';
import { onRequestError } from '@/instrumentation';
import type { Side } from '@/features/messenger/model';

// Messages (REQ-982, REQ-983; migration 6490): the reads and actions of the Messages screen for staff (side=staff), the
// renter (side=renter) and the owner (side=owner). server/messenger.ts holds the rules; the database checks each call.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const SIDES = new Set<Side>(['staff', 'renter', 'owner']);
const side = (v: unknown): Side | null => (typeof v === 'string' && SIDES.has(v as Side) ? (v as Side) : null);
const words = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'Something went wrong');

export async function GET(req: Request) {
  const u = new URL(req.url);
  const s = side(u.searchParams.get('side'));
  if (!s) return NextResponse.json({ error: 'Unknown side' }, { status: 400, headers: H });
  const w = await msgWho(s);
  // the top bar's badge asks every 30 s, also from a tab left open after sign-out or a role switch: no badge, not an error
  if (!w && u.searchParams.get('what') === 'unread') return NextResponse.json({ n: 0 }, { headers: H });
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const p: Record<string, unknown> = {};
  for (const k of ['key', 'q', 'filter', 'booking', 'n']) { const v = u.searchParams.get(k); if (v) p[k] = v.slice(0, 120); }
  try { return NextResponse.json(await msgRead(w, u.searchParams.get('what') ?? '', p), { headers: H }); }
  catch (e) {
    // REQ-1519: a database that gave up is our fault, not "not permitted": it goes to the error list and raises a To do
    if (/statement timeout|database is busy/i.test(words(e))) {
      await onRequestError(e, { path: '/api/messages', method: 'GET', headers: {} }, { routePath: '/api/messages', routeType: 'route' });
      if (u.searchParams.get('what') === 'unread') return NextResponse.json({ n: 0 }, { headers: H });
      return NextResponse.json({ error: 'Messages took too long to load. Try again.' }, { status: 503, headers: H });
    }
    if (u.searchParams.get('what') === 'unread') return NextResponse.json({ n: 0 }, { headers: H });
    return NextResponse.json({ error: words(e) }, { status: 403, headers: H });
  }
}

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ error: 'Not permitted' }, { status: 403, headers: H });
  const b = (await req.json().catch(() => null)) as ({ side?: string; action?: string } & Record<string, unknown>) | null;
  const s = side(b?.side);
  if (!b || !s || typeof b.action !== 'string') return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: H });
  const w = await msgWho(s);
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const { action, side: _s, ...p } = b;
  void _s;
  try { return NextResponse.json(await msgDo(w, action as string, p), { headers: H }); }
  catch (e) { return NextResponse.json({ error: words(e) }, { status: 400, headers: H }); }
}
