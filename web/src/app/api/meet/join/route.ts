import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { siteUrl } from '@/lib/site';
import { MEET_COOKIE, meetCookieValue, newNonce, readMeetCookie } from '@/server/calls';

// REQ-787 (6040): an owner lead presses Join on their page. A POST (an email scanner opening the page joins nothing): the
// first browser gets a signed session cookie for the meeting and is the only one that can come back to it.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
export async function POST(req: Request) {
  const f = await req.formData().catch(() => null);
  const token = String(f?.get('token') ?? '');
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.redirect(`${siteUrl()}/list-your-car`, { status: 303 });
  const back = `${siteUrl()}/meet/${token}`;
  const had = await readMeetCookie();
  const nonce = had?.n ?? newNonce();
  const r = (await rpc('server_meeting_guest_open', { p_token: token, p_nonce: nonce }, SR)) as unknown as { ok: boolean; error?: string; meeting?: string; closes_at?: string };
  if (!r?.ok || !r.meeting) return NextResponse.redirect(`${back}?e=${encodeURIComponent(r?.error ?? 'closed')}`, { status: 303 });
  const until = new Date(r.closes_at ? Date.parse(r.closes_at) : Date.now() + 3_600_000);
  const res = NextResponse.redirect(`${back}?in=1`, { status: 303 });
  res.cookies.set(MEET_COOKIE, await meetCookieValue(r.meeting, nonce, until), { httpOnly: true, sameSite: 'lax', secure: back.startsWith('https:'), path: '/', expires: until });
  return res;
}
