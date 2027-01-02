'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { WhyDisabled } from '@/components/WhyDisabled';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { DateInput } from '@/components/DateInput';
import { Card } from '@/features/admin/ui';
import { meetingAct, meetingSlots } from '@/server/actions/meetings';
import { LENGTHS, WEEKDAYS, extraBlocks, hoursRows, span, type Meeting, type MeetingsPage } from './model';
import { SlotPicker } from './SlotPicker';

// Meetings (REQ-787, migration 6040): book a meeting with the team or an owner lead, the meetings ahead with Open, Move and
// Cancel, and the person's weekly hours. One screen for Admins (/admin/meetings) and staff (/staff/meetings).
type Msg = { ok: boolean; text: string } | null;

function BookForm({ v, lead, withId, onDone }: { v: MeetingsPage; lead: { id: string; name: string } | null; /** 6405 (REQ-875): a person to start the booking with (from My team) */ withId?: string | null; onDone: (m: Msg) => void }) {
  const [pending, start] = useTransition();
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'video' | 'phone'>('video');
  const [minutes, setMinutes] = useState(v.minutes);
  const [people, setPeople] = useState<string[]>(() => (withId && v.people.some((p) => p.user_id === withId) ? [withId] : []));
  const [find, setFind] = useState('');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [at, setAt] = useState('');
  const [manual, setManual] = useState('');
  const [outside, setOutside] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const shown = v.people.filter((p) => !find || p.name.toLowerCase().includes(find.toLowerCase()));
  const reset = () => { setSlots(null); setAt(''); };
  const load = () => start(async () => {
    setMsg(null);
    const r = await meetingSlots({ people, minutes });
    if (r.ok) setSlots(r.data.slots); else setMsg({ ok: false, text: r.message });
  });
  const book = () => start(async () => {
    const local = outside && manual ? manual : '';
    if (!local && !at) { setMsg({ ok: false, text: 'Pick an available time first.' }); return; }
    const r = await meetingAct('meeting_book', { title, mode, minutes, ...(local ? { starts_local: local } : { starts_at: at }), people, note, outside_hours: outside, ...(lead ? { lead: lead.id } : {}) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setTitle(''); setPeople([]); setNote(''); reset(); setManual(''); setOutside(false);
    onDone({ ok: true, text: 'Booked. Everyone in it gets an email with the calendar invite.' });
  });
  return (
    <Card title={lead ? `Book a meeting with ${lead.name}` : 'Book a meeting'} testId="meeting-book">
      <div className="stack" style={{ gap: 'var(--s-3)' }}>
        {lead && <p className="small">The owner gets a branded email with the calendar invite and their own page to move, cancel or join. They never see your email or phone number.</p>}
        <label className="field small">Title{lead ? ' (optional)' : ''}
          <input className="input" type="text" maxLength={120} value={title} placeholder={lead ? `Call with ${lead.name}` : 'What is it about?'} onChange={(e) => setTitle(e.target.value)} data-testid="meeting-title" />
        </label>
        <fieldset className="stack small" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small">Call</legend>
          <label className="radio small"><input type="radio" name="mt-mode" checked={mode === 'video'} onChange={() => setMode('video')} data-testid="meeting-mode-video" /><span>Video call in the site, with screen sharing</span></label>
          <label className="radio small"><input type="radio" name="mt-mode" checked={mode === 'phone'} onChange={() => setMode('phone')} data-testid="meeting-mode-phone" /><span>Phone call{lead ? ': you call the owner from the lead page' : ''}</span></label>
        </fieldset>
        <label className="field small">Length
          <select className="select" value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); reset(); }} data-testid="meeting-minutes">
            {[...new Set([v.minutes, ...LENGTHS])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
        <div className="stack small" style={{ gap: 'var(--s-1)' }}>
          <span>{lead ? 'Others from the team (optional)' : 'Who to meet'}</span>
          <input className="input" type="search" placeholder="Find a person" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a person" />
          <div className="stack" style={{ gap: 'var(--s-1)', maxHeight: '12rem', overflowY: 'auto' }} data-testid="meeting-people">
            {shown.map((p) => (
              <label key={p.user_id} className="check">
                <input type="checkbox" checked={people.includes(p.user_id)} onChange={(e) => { setPeople(e.target.checked ? [...people, p.user_id] : people.filter((x) => x !== p.user_id)); reset(); }} />
                <span><span>{p.name}{p.admin ? <span className="muted"> (Admin)</span> : null}</span></span>
              </label>
            ))}
            {!shown.length && <span className="muted">Nobody matches.</span>}
          </div>
        </div>
        <div><button type="button" className="btn btn--ghost btn--sm" disabled={pending || (!lead && !people.length)} title={!lead && !people.length ? 'Tick who to meet first' : undefined} onClick={load} data-testid="meeting-find">Show available times</button></div>
        {slots && <SlotPicker slots={slots} value={at} onPick={setAt} testId="meeting-slots" />}
        {v.admin && (
          <details>
            <summary className="small">Admin: book outside their hours</summary>
            <div className="stack" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-2)' }}>
              <label className="check small"><input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} /><span>Book this exact time (a clash is still refused)</span></label>
              {outside && <label className="field small">Day and time<DateInput type="datetime-local" value={manual} onChange={(e) => setManual(e.target.value)} /></label>}
            </div>
          </details>
        )}
        <label className="field small">Note for the team (optional)<textarea className="textarea" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div><button type="button" className="btn btn--primary" disabled={pending} onClick={book} data-testid="meeting-save">Book the meeting</button></div>
        {msg && <p className={`small ${msg.ok ? '' : 'error'}`} role="status">{msg.text}</p>}
      </div>
    </Card>
  );
}

function MeetingRow({ m, me, portal, onDone }: { m: Meeting; me: string; portal: string; onDone: (m: Msg) => void }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<'move' | 'cancel' | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [at, setAt] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const others = m.people.filter((p) => p.user_id !== me).map((p) => p.name);
  const loadMove = () => { setOpen(open === 'move' ? null : 'move'); setErr(null); if (open !== 'move') start(async () => {
    const r = await meetingSlots({ people: m.people.map((p) => p.user_id), minutes: m.minutes, except: m.id });
    if (r.ok) setSlots(r.data.slots); else setErr(r.message);
  }); };
  const move = () => start(async () => {
    const r = await meetingAct('meeting_move', { id: m.id, starts_at: at });
    if (r.ok) { setOpen(null); onDone({ ok: true, text: 'Moved. Everyone gets the updated invite.' }); } else setErr(r.message);
  });
  const cancel = () => start(async () => {
    const r = await meetingAct('meeting_cancel', { id: m.id, reason });
    if (r.ok) { setOpen(null); onDone({ ok: true, text: 'Cancelled. Everyone gets the cancellation for their calendar.' }); } else setErr(r.message);
  });
  return (
    <li className="stack" style={{ gap: 'var(--s-1)', paddingBlock: 'var(--s-2)', borderBottom: '1px solid var(--grey-200)' }} data-testid={`meeting-${m.id}`}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', justifyContent: 'space-between' }}>
        <b>{m.title}</b>
        <span className="small muted">{m.status === 'cancelled' ? 'Cancelled' : m.mode === 'video' ? 'Video call' : 'Phone call'}</span>
      </div>
      <div className="small">{span(m.starts_at, m.ends_at)}</div>
      <div className="small muted">With {others.join(', ') || (m.lead ? '' : 'you only')}{m.lead ? `${others.length ? ' and ' : ''}${m.lead.name} (owner lead)` : ''}{m.booked_by === 'lead' ? ', booked by the owner' : ''}</div>
      {m.status === 'cancelled' && m.cancel_reason && <span className="small muted">Why: {m.cancel_reason}</span>}
      {m.status === 'booked' && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          <Link prefetch={false} className={`btn btn--sm ${m.join_open ? 'btn--primary' : 'btn--ghost'}`} href={`${portal}/meetings/${m.id}`}>{m.join_open ? 'Join' : 'Open'}</Link>
          {m.lead && <Link prefetch={false} className="btn btn--quiet btn--sm" href={`${portal}/sales-leads/${m.lead.id}`}>The lead</Link>}
          {m.can_change && <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={loadMove} data-testid={`meeting-move-${m.id}`}>Move</button>}
          {m.can_change && <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => { setOpen(open === 'cancel' ? null : 'cancel'); setErr(null); }} data-testid={`meeting-cancel-${m.id}`}>Cancel</button>}
        </div>
      )}
      {open === 'move' && slots && (
        <div className="stack" style={{ gap: 'var(--s-2)' }}>
          <SlotPicker slots={slots} value={at} onPick={setAt} testId={`meeting-move-slots-${m.id}`} />
          <div><button type="button" className="btn btn--primary btn--sm" aria-describedby="meetd-why" disabled={pending || !at} onClick={move}>Move it there</button><WhyDisabled id="meetd-why" why={!at && 'Pick a time first.'} /></div>
        </div>
      )}
      {open === 'cancel' && (
        <div className="stack" style={{ gap: 'var(--s-2)' }}>
          <label className="field small">Why (everyone in it sees this)<input className="input" type="text" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div><button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={cancel} data-testid={`meeting-cancel-yes-${m.id}`}>Cancel the meeting</button></div>
        </div>
      )}
      {err && <p className="small error" role="alert">{err}</p>}
    </li>
  );
}

function HoursForm({ v, onDone }: { v: MeetingsPage; onDone: (m: Msg) => void }) {
  const [pending, start] = useTransition();
  const [rows, setRows] = useState(() => hoursRows(v.hours));
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = () => start(async () => {
    const r = await meetingAct('meeting_hours_set', { hours: [...rows.filter((x) => x.on).map(({ weekday, from, to }) => ({ weekday, from, to })), ...extraBlocks(v.hours).filter((b) => rows.some((x) => x.on && x.weekday === b.weekday))] });
    if (r.ok) { setErr(null); onDone({ ok: true, text: 'Your meeting hours are saved.' }); } else setErr(r.message);
  });
  return (
    <Card title="My meeting hours" testId="meeting-hours">
      <p className="small">{v.hours.length ? 'People can book you inside these hours only (Toronto time).' : 'Not set yet: people can book you Monday to Friday, 9 am to 5 pm. Set your own below.'}</p>
      <div className="stack" style={{ gap: 'var(--s-2)' }}>
        {/* order: the weekdays */ rows.map((r, i) => (
          <div key={r.weekday} className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'center' }}>
            <label className="check small" style={{ minWidth: '8rem' }}><input type="checkbox" checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} /><span>{WEEKDAYS[i]}</span></label>
            {r.on && <><span style={{ width: '9rem' }}><DateInput type="time" value={r.from} onChange={(e) => set(i, { from: e.target.value })} aria-label={`${WEEKDAYS[i]} from`} /></span>
              <span className="small">to</span><span style={{ width: '9rem' }}><DateInput type="time" value={r.to} onChange={(e) => set(i, { to: e.target.value })} aria-label={`${WEEKDAYS[i]} to`} /></span></>}
          </div>
        ))}
        <div><button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={save} data-testid="meeting-hours-save">Save my hours</button></div>
        {err && <p className="small error" role="alert">{err}</p>}
      </div>
    </Card>
  );
}

export function MeetingsDesk({ v, portal, lead, withId = null }: { v: MeetingsPage; portal: '/admin' | '/staff'; lead: { id: string; name: string } | null; withId?: string | null }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const done = (m: Msg) => { setMsg(m); router.refresh(); };
  return (
    <div className="stack-lg">
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role="status" data-testid="meeting-msg"><span>{msg.text}</span></p>}
      {!v.in_site && <p className="alert alert--warn" role="status"><span>Calls in the site are switched off right now (Townhall page): video meetings open there once they are back on.</span></p>}
      <Card title={v.scope === 'all' ? 'Every meeting ahead' : 'My meetings ahead'} testId="meetings-upcoming"
        aside={v.admin ? <Link prefetch={false} className="link small" href={v.scope === 'all' ? `${portal}/meetings` : `${portal}/meetings?scope=all`}>{v.scope === 'all' ? 'Only mine' : 'Everyone\'s'}</Link> : undefined}>
        {v.upcoming.length ? <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 0 }}>{v.upcoming.map((m) => <MeetingRow key={m.id} m={m} me={v.me} portal={portal} onDone={done} />)}</ul>
          : <p className="small">No meetings booked. Book one below.</p>}
      </Card>
      <BookForm v={v} lead={lead} withId={withId} onDone={done} />
      <HoursForm v={v} onDone={done} />
      {v.past.length > 0 && (
        <Card title="Last 30 days" testId="meetings-past">
          <ul className="stack small" style={{ margin: 0, paddingLeft: 'var(--s-4)' }}>
            {newestFirst(v.past, 'starts_at').map((m) => <li key={m.id}>{m.title}: {span(m.starts_at, m.ends_at)}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
