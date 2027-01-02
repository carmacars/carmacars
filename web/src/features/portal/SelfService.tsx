'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cancelBooking, extensionPayLink, payExtension, previewChange, previewExtension, requestChange, requestExtension, withdrawChange, withdrawExtension } from '@/server/actions/portal';
import { clock, timeSlots, torontoInstant } from '@/lib/dates';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { useAct } from './useAct';
import { DateInput } from '@/components/DateInput';

// Cancel (type to confirm), extend (preview, request, pay once approved) and change dates (preview,
// request). Every number shown comes from the database's preview functions.
export function CancelForm({ number }: { number: string }) {
  const [typed, setTyped] = useState('');
  const a = useAct<{ refundCents: number | null }>();
  if (a.res?.ok) return <div className="pt-ok" role="status"><h2 className="d4">Booking cancelled</h2><p>We have your cancellation. Any refund goes back the way you paid, within 10 business days. Your booking page shows where it is.</p><p><a className="btn btn--primary" href={`/account/bookings/${encodeURIComponent(number)}`}>Back to the booking</a></p></div>;
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => cancelBooking(number, typed)); }}>
      <div className={`field${a.err('confirm') ? ' has-error' : ''}`}>
        <label className="label" htmlFor="pt-cancel-confirm">Type <b>{number}</b> to confirm</label>
        <input className="input" id="pt-cancel-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={!!a.err('confirm') || undefined} aria-describedby="pt-cancel-err" />
        <p className="error" role="alert" id="pt-cancel-err">{a.err('confirm') ?? (a.res && !a.res.ok ? a.res.message : '')}</p>
      </div>
      <button className="btn btn--primary" type="submit" disabled={a.pending}>{a.pending ? 'Cancelling' : 'Cancel booking'}</button>
    </form>
  );
}

function DateTime({ id, label, date, time, onDate, onTime, min }: { id: string; label: string; date: string; time: string; onDate: (v: string) => void; onTime: (v: string) => void; min?: string }) {
  return (
    <fieldset className="field-row" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="label" style={{ marginBottom: 'var(--s-2)' }}>{label}</legend>
      <div className="field"><label className="label small" htmlFor={`${id}-d`}>Date</label><DateInput className="input" type="date" id={`${id}-d`} value={date} min={min} onChange={(e) => onDate(e.target.value)} /></div>
      <div className="field"><label className="label small" htmlFor={`${id}-t`}>Time</label>
        <select className="select" id={`${id}-t`} value={time} onChange={(e) => onTime(e.target.value)}>{/* REQ-1314: a booking at 4:15 keeps its own time in the list, never shows as 12:00 a.m. */[...new Set([time, ...timeSlots()])].sort().map((t) => <option key={t} value={t}>{clock(t)}</option>)}</select></div>
    </fieldset>
  );
}

interface Line { label?: string; description?: string; amount_cents: number }
function SelfServiceLines({ lines, hst, total, totalLabel }: { lines: Line[]; hst: number; total: number; totalLabel: string }) {
  return (
    <dl className="pt-dl pt-dl--money" data-testid="preview-lines">
      {lines.map((l, i) => <div key={i}><dt>{l.description ?? l.label}</dt><dd>{money(l.amount_cents, { cents: true })}</dd></div>)}
      <div><dt>HST</dt><dd>{money(hst, { cents: true })}</dd></div>
      <div><dt><b>{totalLabel}</b></dt><dd className="pt-total" data-testid="preview-total">{money(total, { cents: true })}</dd></div>
    </dl>
  );
}

/** Asked for or approved, and not paid: take it back and choose again (one open extension at a time). */
export function ExtendAgain({ number, id, asked = false, disabled = false }: { number: string; id: string; asked?: boolean; disabled?: boolean }) {
  const router = useRouter();
  const a = useAct();
  return (
    <>
      <button className="btn btn--quiet" type="button" data-testid="extend-again" disabled={a.pending || disabled} onClick={() => a.run(() => withdrawExtension(number, id), (r) => { if (r.ok) router.refresh(); })}>{a.pending ? 'One moment' : asked ? 'Take back this request' : 'Choose another length'}</button>
      {a.res && !a.res.ok && <p className="alert alert--error" role="alert"><span>{a.res.message}</span></p>}
    </>
  );
}

export function ExtendForm({ number, returnDate, returnTime, approved, hasCard = true }: { number: string; returnDate: string; returnTime: string; approved: { id: string; total_cents: number; new_return_at: string; rolling?: boolean } | null; hasCard?: boolean }) {
  const router = useRouter();
  const [date, setDate] = useState(returnDate);
  const [time, setTime] = useState(returnTime);
  const [note, setNote] = useState('');
  const prev = useAct<Record<string, unknown>>();
  const req = useAct();
  const pay = useAct();
  const link = useAct<{ url: string }>();
  const p = prev.res?.ok ? (prev.res.data as { ok?: boolean; total_cents: number; hst_cents: number; lines: Line[]; new_days: number; same_rate?: boolean; per_day_cents?: number; added_whole_days?: number; added_part_hours?: number; problems?: { message: string }[]; available?: boolean; message?: string }) : null;
  if (approved) return (
    <div className="stack">
      <p>Your extension to <b>{when(approved.new_return_at)}</b> is approved. Pay {money(approved.total_cents, { cents: true })} to confirm it.</p>
      {pay.res && !pay.res.ok && <p className="alert alert--error" role="alert"><span>{pay.res.message}</span></p>}
      {link.res && !link.res.ok && <p className="alert alert--error" role="alert"><span>{link.res.message}</span></p>}
      {pay.res?.ok ? <p className="alert alert--ok" role="status"><span>Paid. Your new return time is confirmed.</span></p> : (
        <div className="row">
          {hasCard && <button className="btn btn--primary" type="button" disabled={pay.pending || link.pending} onClick={() => pay.run(() => payExtension(number, approved.id), (r) => { if (r.ok) router.refresh(); })}>{pay.pending ? 'Paying' : `Pay ${money(approved.total_cents, { cents: true })} with your card on file`}</button>}
          <button className={`btn ${hasCard ? 'btn--ghost' : 'btn--primary'}`} type="button" disabled={pay.pending || link.pending} data-testid="extend-pay-link"
            onClick={() => link.run(() => extensionPayLink(number, approved.id), (r) => { if (r.ok) window.location.assign(r.data.url); })}>{link.pending ? 'Opening' : hasCard ? 'Pay with another card' : `Pay ${money(approved.total_cents, { cents: true })} by card`}</button>
          {approved.rolling ? null : <ExtendAgain number={number} id={approved.id} disabled={pay.pending || link.pending} />}
        </div>
      )}
    </div>
  );
  if (req.res?.ok) return <p className="alert alert--ok" role="status"><span className="alert__title">Extension requested</span><span>It is approved at once when the car is available; otherwise we confirm it shortly. Once approved, you pay here.</span></p>;
  return (
    <div className="stack-lg">
      <DateTime id="pt-ext" label="New return date and time" date={date} time={time} onDate={setDate} onTime={setTime} min={returnDate} />
      <button className="btn btn--ghost" type="button" disabled={prev.pending} onClick={() => prev.run(() => previewExtension(number, torontoInstant(date, time)))}>{prev.pending ? 'Pricing' : 'See the price'}</button>
      {prev.res && !prev.res.ok && <p className="alert alert--error" role="alert"><span>{prev.res.message}</span></p>}
      {p && (p.ok === false || p.problems?.length) ? <p className="alert alert--warn" role="alert"><span>{p.message ?? p.problems?.map((x) => x.message).join(' ')}</span></p> : null}
      {p && p.ok !== false && <>
        {p.per_day_cents ? <p className="small" data-testid="extend-same-rate"><b>{money(p.per_day_cents, { cents: true })} a day</b>, the price a day of your booking with its fees and HST included{p.added_whole_days ? `: ${p.added_whole_days} added ${p.added_whole_days === 1 ? 'day' : 'days'}` : ''}{p.added_part_hours ? `${p.added_whole_days ? ' and' : ':'} ${p.added_part_hours} ${p.added_part_hours === 1 ? 'hour' : 'hours'} at the hourly rate, never more than a day` : ''}. Total to pay: <b>{money(p.total_cents, { cents: true })}</b>, HST included.</p>
          : p.same_rate ? <p className="small muted" data-testid="extend-same-rate">Same rate as the booked period.</p> : null}
        <SelfServiceLines lines={p.lines ?? []} hst={p.hst_cents} total={p.total_cents} totalLabel={`To pay for ${p.new_days} days in total`} />
        <div className="field"><label className="label" htmlFor="pt-ext-note">Note (optional)</label><textarea className="textarea" id="pt-ext-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {req.res && !req.res.ok && <p className="alert alert--error" role="alert"><span>{req.res.message}</span></p>}
        <button className="btn btn--primary" type="button" disabled={req.pending} onClick={() => req.run(() => requestExtension(number, torontoInstant(date, time), note), (r) => { if (r.ok) router.refresh(); })}>{req.pending ? 'Sending' : 'Request extension'}</button>
      </>}
    </div>
  );
}

export function ChangeForm({ number, pickupDate, pickupTime, returnDate, returnTime }: { number: string; pickupDate: string; pickupTime: string; returnDate: string; returnTime: string }) {
  const router = useRouter();
  const [v, setV] = useState({ pd: pickupDate, pt: pickupTime, rd: returnDate, rt: returnTime });
  const [note, setNote] = useState('');
  const prev = useAct<Record<string, unknown>>();
  const req = useAct();
  const changes = () => ({ pickup_at: torontoInstant(v.pd, v.pt), return_at: torontoInstant(v.rd, v.rt) });
  const p = prev.res?.ok ? (prev.res.data as { ok?: boolean; total_difference_cents: number; hst_cents: number; difference_cents: number; lines: Line[]; problems?: { message: string }[]; message?: string; after?: { total_cents: number } }) : null;
  if (req.res?.ok) return <p className="alert alert--ok" role="status"><span className="alert__title">Change requested</span><span>We will price it and reply. Nothing changes until you agree.</span></p>;
  return (
    <div className="stack-lg">
      <DateTime id="pt-chg-p" label="New pickup" date={v.pd} time={v.pt} onDate={(x) => setV({ ...v, pd: x })} onTime={(x) => setV({ ...v, pt: x })} />
      <DateTime id="pt-chg-r" label="New return" date={v.rd} time={v.rt} onDate={(x) => setV({ ...v, rd: x })} onTime={(x) => setV({ ...v, rt: x })} />
      <button className="btn btn--ghost" type="button" disabled={prev.pending} onClick={() => prev.run(() => previewChange(number, changes()))}>{prev.pending ? 'Pricing' : 'See the difference'}</button>
      {prev.res && !prev.res.ok && <p className="alert alert--error" role="alert"><span>{prev.res.message}</span></p>}
      {p && (p.ok === false || p.problems?.length) ? <p className="alert alert--warn" role="alert"><span>{p.message ?? p.problems?.map((x) => x.message).join(' ')}</span></p> : null}
      {p && p.ok !== false && <>
        <dl className="pt-dl pt-dl--money"><div><dt>New total</dt><dd>{money(p.after?.total_cents ?? 0, { cents: true })}</dd></div><div><dt><b>{p.total_difference_cents >= 0 ? 'You would pay' : 'You would get back'}</b></dt><dd className="pt-total">{money(Math.abs(p.total_difference_cents), { cents: true })}</dd></div></dl>
        <div className="field"><label className="label" htmlFor="pt-chg-note">Note (optional)</label><textarea className="textarea" id="pt-chg-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {req.res && !req.res.ok && <p className="alert alert--error" role="alert"><span>{req.res.message}</span></p>}
        <button className="btn btn--primary" type="button" disabled={req.pending} onClick={() => req.run(() => requestChange(number, changes(), note), (r) => { if (r.ok) router.refresh(); })}>{req.pending ? 'Sending' : 'Ask to change dates'}</button>
      </>}
    </div>
  );
}

export function ChangeRequestActions({ number, id, status }: { number: string; id: string; status: string }) {
  const router = useRouter();
  const a = useAct();
  const done = (r: { ok: boolean }) => { if (r.ok) router.refresh(); };
  return (
    <div className="row">
      {status === 'proposed' || status === 'approved' ? <a className="btn btn--primary btn--sm" href={`/account/bookings/${encodeURIComponent(number)}/change`}>Review and answer</a> : null}
      {status === 'requested' && <button className="btn btn--quiet btn--sm" type="button" disabled={a.pending} onClick={() => a.run(() => withdrawChange(number, id), done)}>Withdraw</button>}
      {a.res && !a.res.ok && <p className="error" role="alert">{a.res.message}</p>}
    </div>
  );
}
