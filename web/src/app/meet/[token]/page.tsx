import { pageMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { CallRoom } from '@/features/calls/CallRoom';
import { LeadBooking } from '@/features/meetings/LeadBooking';
import { span } from '@/features/meetings/model';
import { meetGuestSession, mediaConfig } from '@/server/calls';

// REQ-787 (6040): an owner lead's own page for their call with CarmaCars, from the link in our email; no account. They
// pick a free time (video or phone), move or cancel it, and join the video call here. Opening the page changes nothing.
// No staff email address or phone number is shown (REQ-613).
export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Your call with CarmaCars', path: '/meet', noindex: true,
  description: 'Pick a time for your call with CarmaCars, by video or by phone, and join it here.' });
const SR = { role: 'service_role' as const };
interface Peek {
  state: 'open' | 'not_found' | 'replaced' | 'closed' | 'busy'; first_name?: string; host_first?: string; minutes?: number; has_phone?: boolean; slots?: string[];
  meeting?: { id: string; mode: 'video' | 'phone'; starts_at: string; ends_at: string; join_open: boolean; opens_at: string } | null;
}
const STATE: Record<string, string> = {
  not_found: 'This link is not valid. Open the link in our email again.',
  replaced: 'This link was replaced by a newer one. Use the link in our newest email.',
  closed: 'This booking page is closed. Reply to our email and we will help.',
  busy: 'This page was opened many times in the last hour. Try again in a little while.',
};
const JOIN: Record<string, string> = {
  used: 'This call was already opened in another browser. Open it on the device you first used.',
  early: 'It is too early: the call opens 15 minutes before it starts.',
  over: 'This call has ended.',
  not_booked: 'There is no video call booked right now.',
  bad_session: 'Your browser blocked the call\'s cookie. Allow cookies for carmacars.ca and try again.',
};

export default async function MeetPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const ok = /^[0-9a-f]{64}$/.test(token);
  const peek = ok ? ((await rpc('server_meeting_link_peek', { p_token: token }, SR)) as unknown as Peek) : ({ state: 'not_found' } as Peek);
  const m = peek.meeting ?? null;
  const session = m ? await meetGuestSession() : null;
  const media = mediaConfig().provider !== 'off';
  const inCall = !!(session && media && m && session.room === `mt-${m.id}`);
  return (
    <div className="p-careers">
      <section className="section">
        <div className="wrap stack-lg">
          <h1 className="d2">{peek.first_name ? `Your call with CarmaCars, ${peek.first_name}` : 'Your call with CarmaCars'}</h1>
          {peek.state !== 'open'
            ? <p className="alert alert--warn" role="status" data-testid="meet-state"><span>{STATE[peek.state] ?? STATE.not_found}</span></p>
            : inCall
              ? <CallRoom join={{ meetGuest: true }} title={`Your call with ${peek.host_first} from CarmaCars`} leaveHref={`/meet/${token}`} />
              : <div className="cr-narrow stack">
                  {m ? <>
                      <p data-testid="meet-when"><b>{span(m.starts_at, m.ends_at)}</b> (Toronto time), {m.mode === 'video' ? 'a video call here in your browser' : 'a phone call: we call you'}, with {peek.host_first} from CarmaCars.</p>
                      {sp.e && <p className="alert alert--error" role="alert"><span>{JOIN[sp.e] ?? JOIN.not_booked}</span></p>}
                      {m.mode === 'video' && (m.join_open && media
                        ? <form method="post" action="/api/meet/join" className="stack">
                            <input type="hidden" name="token" value={token} />
                            <p className="small">Use a phone or a computer with a camera, in a quiet place. Your browser asks for the camera and the microphone: allow both. You can share your screen in the call.</p>
                            <div><button type="submit" className="btn btn--primary" data-testid="meet-join">Join the call</button></div>
                          </form>
                        : <p className="small" data-testid="meet-opens">{media ? 'The Join button shows here 15 minutes before the call.' : 'The video call is not available right now: we will call you instead.'}</p>)}
                      <h2 className="h4">Need another time?</h2>
                    </>
                    : <p>{peek.host_first} from CarmaCars would like a short call about listing your car. Pick a time that suits you.</p>}
                  <LeadBooking token={token} slots={peek.slots ?? []} hasPhone={!!peek.has_phone} current={m ? { mode: m.mode } : null} />
                </div>}
        </div>
      </section>
    </div>
  );
}
