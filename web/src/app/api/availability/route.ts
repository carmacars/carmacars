import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';

// REQ-899 (Dec 7: "Live availability is not loading"): the cars free for chosen dates, read by the website as a shared read
// (20 s deadline, kept 60 s, the last good answer when the database is busy). The cars page asks the database straight from
// the browser first, which cancels after 5 s; when that fails it asks here, so a busy moment shows the cars, not a warning.
export const dynamic = 'force-dynamic';
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const u = new URL(req.url);
  // REQ-899: a car page's calendar (the days the car is taken), the same shared read, when the browser's own read failed twice
  const v = u.searchParams.get('v');
  if (v !== null) {
    const from = u.searchParams.get('from') ?? '', to = u.searchParams.get('to') ?? '';
    if (!UUID.test(v) || !DAY.test(from) || !DAY.test(to)) return NextResponse.json({ error: 'Bad car or dates' }, { status: 400 });
    try {
      const rows = await rpc('public_vehicle_calendar', { p_vehicle: v, p_from: from, p_to: to }, { role: 'anon' });
      return NextResponse.json({ data: rows ?? [] }, { headers: { 'cache-control': 'public, max-age=30' } });
    } catch { return NextResponse.json({ error: 'busy' }, { status: 503 }); }
  }
  const p = u.searchParams.get('p') ?? '', r = u.searchParams.get('r') ?? '';
  if (!ISO.test(p) || !ISO.test(r) || p.length > 40 || r.length > 40) return NextResponse.json({ error: 'Bad dates' }, { status: 400 });
  try {
    const rows = await rpc('search_available', { p_pickup: p, p_return: r, p_filters: {} }, { role: 'anon' });
    return NextResponse.json({ data: rows ?? [] }, { headers: { 'cache-control': 'public, max-age=30' } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    // a date the database refuses (the return before the pickup, too many days) is the visitor's; the rest is busy
    return NextResponse.json({ error: msg.slice(0, 200) }, { status: /return must be after|booking is 1 to/i.test(msg) ? 400 : 503 });
  }
}
