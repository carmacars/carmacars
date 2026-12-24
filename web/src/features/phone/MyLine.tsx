import { newestFirst } from '@/lib/sort';
import { door } from '@/server/door';

// R51 (5200) and 5521 (REQ-132, REQ-543, REQ-547, REQ-729): the staff member's own extension on their profile, how callers
// reach it, what to say on a voicemail when a call is not answered, and the voicemails left for them. No number is shown.
type Vm = { id: string; at: string; seconds: number | null; has_audio: boolean; from: string };
type Line = { extension: string | null; active: boolean; how: string | null; script: string | null; voicemails: Vm[] };
const when = (iso: string) => new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export async function MyLine({ userId, call, className }: { userId: string; call: 'va_read' | 'field_read'; className: string }) {
  const l = await door<Line>(userId, call, 'my_line').catch(() => null);
  if (!l?.extension) return null;
  return (
    <section className={className} aria-labelledby="line-t" data-testid="my-line"><h2 className="d4" id="line-t">Your extension</h2>
      <p>Extension <b className="num" data-testid="my-ext">{l.extension}</b>. {l.how ?? 'How callers reach it is being set up; you get an alert when it is ready.'}</p>
      <p className="small muted">A call to your extension rings your browser phone in the portal and the app while you are signed in. Keep a staff page open on your shift. A call you miss goes to your voicemail below.</p>
      {l.script && <p className="small" data-testid="my-ext-script"><b>Nobody answers your call?</b> Leave this voicemail: &ldquo;{l.script}&rdquo;</p>}
      <h3 className="d5">Voicemails</h3>
      {l.voicemails.length === 0 ? <p className="small muted">No voicemails yet.</p>
        : <ul className="stack" data-testid="my-voicemails">{newestFirst(l.voicemails, 'at').map((v) => (
            <li key={v.id} className="stack">
              <span className="small">{when(v.at)}, {v.from}{v.seconds ? `, ${v.seconds} s` : ''}</span>
              {v.has_audio ? <audio controls preload="none" src={`/api/staff/phone/recording?vm=${v.id}`} aria-label={`Play the voicemail from ${v.from}`} />
                : <span className="small muted">No message left.</span>}
            </li>))}</ul>}
    </section>
  );
}
