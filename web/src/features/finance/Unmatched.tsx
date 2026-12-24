'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { More } from '@/features/portal/Chrome';
import { money } from '@/lib/format';
import { moneyDo } from '@/server/actions/money-edits';
import { linkCardPayment } from '@/server/actions/card-tools';

// REQ-976 (Mahad doc 2 edit 19): money that is not on a booking yet, in one list: payments recorded by hand with no booking
// (Match in two clicks: a suggested booking, then Match), bank deposits not matched (Bank lines tab) and Airwallex payments
// no booking knows (an Admin links them: the booking number, then Link). Set aside: money that is not a renter's payment.
export interface UnmatchedView {
  manual: Array<{ id: string; received_on: string; amount_cents: number; left_cents: number; method: string; reference: string | null; payer_name: string | null; note: string | null;
    received_by: string | null; recorded_by: string | null; status: string; set_aside_reason: string | null; parts: Array<{ booking: string; amount_cents: number }>;
    suggest: Array<{ booking: string; renter: string | null; open_cents: number; status: string }> }>;
  bank: Array<{ id: string; posted_on: string; amount_cents: number; description: string }>;
  airwallex: Array<{ task_id: string; title: string; detail: string | null; intent_id: string | null; created_at: string }>;
  /** REQ-1064: e-Transfer notices set aside (Set aside view only) */
  etransfers_set_aside?: Array<{ receipt_number: string; sender_name: string | null; amount_cents: number; sent_at: string | null; bank_reference: string | null; reason: string | null }>;
  counts: { manual: number; manual_cents: number; bank: number; airwallex: number };
  staff: Array<{ id: string; name: string }>;
}
const $ = (c: number) => money(c, { cents: true });
const METHOD: Record<string, string> = { e_transfer: 'e-Transfer', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer', other: 'Other' };

function MatchOne({ r, page }: { r: UnmatchedView['manual'][number]; page: string }) {
  const router = useRouter();
  const [booking, setBooking] = useState(r.suggest[0]?.booking ?? '');
  const [covers, setCovers] = useState('both');
  const [reason, setReason] = useState('');
  const [warn, setWarn] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const match = (confirm: boolean) => start(async () => {
    const x = await moneyDo<Record<string, unknown>>('money_in_match', { id: r.id, confirm, parts: [{ booking: booking.trim().toUpperCase(), covers, amount_cents: r.left_cents }] }, [page]);
    if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
    if (x.data.needs_confirm) { setWarn((x.data.warnings as Array<{ text: string }>).map((w) => w.text)); return; }
    setWarn(null); setMsg({ ok: true, text: x.data.status === 'matched' ? `Matched to ${booking.toUpperCase()}.` : 'Waiting: the booking is closed and an Admin has a To do to revive it.' });
    router.refresh();
  });
  const aside = (undo: boolean) => start(async () => {
    const x = await moneyDo('money_in_set_aside', undo ? { id: r.id, undo: true } : { id: r.id, reason }, [page]);
    setMsg(x.ok ? { ok: true, text: undo ? 'Back in the list.' : 'Set aside.' } : { ok: false, text: x.message });
    if (x.ok) router.refresh();
  });
  if (r.status === 'set_aside') return <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => aside(true)}>Put back</button>;
  return (
    <div className="stack" data-testid={`um-${r.id}`}>
      {r.suggest.length > 0 && <div className="row" role="group" aria-label="Bookings that fit">{r.suggest.map((s) => (
        <button key={s.booking} type="button" className={`btn btn--sm ${booking === s.booking ? 'btn--ghost' : 'btn--quiet'}`} aria-pressed={booking === s.booking} onClick={() => setBooking(s.booking)}>
          {s.booking}{s.renter ? `, ${s.renter}` : ''} ({$(s.open_cents)} owed{s.status === 'expired' ? ', expired' : ''})</button>))}</div>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); match(false); }}>
        <label className="sr-only" htmlFor={`um-b-${r.id}`}>Booking number</label>
        <input className="input input--sm" id={`um-b-${r.id}`} value={booking} onChange={(e) => { setBooking(e.target.value); setWarn(null); }} placeholder="CC-10000" data-testid="um-booking" />
        <label className="sr-only" htmlFor={`um-c-${r.id}`}>What it is for</label>
        <select className="select select--sm" id={`um-c-${r.id}`} value={covers} onChange={(e) => setCovers(e.target.value)}>
          <option value="both">Rental and fees</option><option value="deposit">Deposit</option><option value="later">A later charge</option></select>
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending || !booking.trim()} data-testid="um-match">Match</button>
      </form>
      {warn && <div className="alert alert--warn" role="alert"><div className="stack"><ul>{warn.map((w, i) => <li key={i}>{w}</li>)}</ul>
        <div className="row"><button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => match(true)}>Match anyway</button></div></div></div>}
      <More summary="Not a renter&apos;s payment"><form className="row" onSubmit={(e) => { e.preventDefault(); aside(false); }}>
        <label className="sr-only" htmlFor={`um-r-${r.id}`}>What it is</label>
        <input className="input input--sm" id={`um-r-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Say what it is" />
        <button className="btn btn--quiet btn--sm" type="submit" disabled={pending || reason.trim().length < 3}>Set aside</button>
      </form></More>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </div>
  );
}

// REQ-1064: a notice set aside with the wrong reason gets a new reason, or goes back on the list with its Match To do
function SetAsideNotice({ e, page }: { e: NonNullable<UnmatchedView['etransfers_set_aside']>[number]; page: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const act = (decision: 'ignore' | 'reopen') => start(async () => {
    const x = await moneyDo('etransfer_receipt_decide', { receipt: e.receipt_number, decision, reason }, [page]);
    setMsg(x.ok ? { ok: true, text: decision === 'reopen' ? 'Back on the list.' : 'Reason changed.' } : { ok: false, text: x.message });
    if (x.ok) { setReason(''); router.refresh(); }
  });
  return (
    <form className="row" onSubmit={(ev) => { ev.preventDefault(); act('ignore'); }} data-testid={`um-et-${e.receipt_number}`}>
      <label className="sr-only" htmlFor={`et-r-${e.receipt_number}`}>Reason</label>
      <input className="input input--sm" id={`et-r-${e.receipt_number}`} value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="The right reason" />
      <button className="btn btn--quiet btn--sm" type="submit" disabled={pending || reason.trim().length < 5}>Change the reason</button>
      <button className="btn btn--quiet btn--sm" type="button" disabled={pending || reason.trim().length < 5} onClick={() => act('reopen')}>Put back</button>
      {msg && <span className={msg.ok ? 'small' : 'small error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </form>
  );
}

function LinkCard({ a }: { a: UnmatchedView['airwallex'][number] }) {
  const router = useRouter();
  const [booking, setBooking] = useState('');
  const [as, setAs] = useState<'rental' | 'deposit'>('rental');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!a.intent_id) return null;
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await linkCardPayment({ booking: booking.trim().toUpperCase(), id: a.intent_id!, as, same_card: false, note: 'Linked from Unmatched payments' });
      setMsg(r.ok ? { ok: true, text: `Linked to ${booking.toUpperCase()}.` } : { ok: false, text: r.message });
      if (r.ok) router.refresh();
    }); }} data-testid={`um-aw-${a.task_id}`}>
      <label className="sr-only" htmlFor={`aw-b-${a.task_id}`}>Booking number</label>
      <input className="input input--sm" id={`aw-b-${a.task_id}`} value={booking} onChange={(e) => setBooking(e.target.value)} placeholder="CC-10000" />
      <label className="sr-only" htmlFor={`aw-a-${a.task_id}`}>As</label>
      <select className="select select--sm" id={`aw-a-${a.task_id}`} value={as} onChange={(e) => setAs(e.target.value as 'rental' | 'deposit')}><option value="rental">The rental</option><option value="deposit">The deposit</option></select>
      <button className="btn btn--primary btn--sm" type="submit" disabled={pending || !booking.trim()}>Link</button>
      {msg && <span className={msg.ok ? 'small' : 'small error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </form>
  );
}

export function Unmatched({ v, page, admin }: { v: UnmatchedView; page: string; admin: boolean }) {
  const shown = v.manual;
  return (
    <div className="stack" data-testid="unmatched">
      <p className="small">{v.counts.manual} recorded by hand ({$(v.counts.manual_cents)}) · {v.counts.bank} bank deposits · {v.counts.airwallex} Airwallex payments not on a booking.
        {' '}<Link prefetch={false} className="link" href={`${page}?tab=record`}>Record a payment</Link> · <Link prefetch={false} className="link" href={`${page}?tab=unmatched&status=set_aside`}>Set aside</Link></p>
      <section className="pt-card adm-card"><h2 className="d4">Recorded by hand</h2>
        {shown.length === 0 ? <p className="muted">Nothing waiting.</p> : <ul className="stack adm-list">{/* order: the longest waiting first */ shown.map((r) => (
          <li key={r.id} className="stack">
            <p><b>{$(r.left_cents)}</b>{r.left_cents !== r.amount_cents ? ` left of ${$(r.amount_cents)}` : ''} · {METHOD[r.method] ?? r.method}{r.reference ? ` ${r.reference}` : ''} · {r.received_on}
              {r.payer_name ? ` · from ${r.payer_name}` : ''}{r.received_by ? ` · received by ${r.received_by}` : ''}{r.note ? ` · ${r.note}` : ''}{r.set_aside_reason ? ` · ${r.set_aside_reason}` : ''}</p>
            {r.parts.length > 0 && <p className="small muted">Already on {r.parts.map((x) => `${x.booking} (${$(x.amount_cents)})`).join(', ')}</p>}
            <MatchOne r={r} page={page} />
          </li>))}</ul>}
      </section>
      {(v.etransfers_set_aside?.length ?? 0) > 0 && <section className="pt-card adm-card"><h2 className="d4">e-Transfer notices set aside</h2>
        <ul className="stack adm-list">{newestFirst(v.etransfers_set_aside!, 'sent_at').map((e) => (
          <li key={e.receipt_number} className="stack"><p><b>{$(e.amount_cents)}</b> · {e.receipt_number}{e.sender_name ? ` · from ${e.sender_name}` : ''}{e.sent_at ? ` · ${e.sent_at.slice(0, 10)}` : ''}{e.reason ? ` · ${e.reason}` : ''}</p>
            <SetAsideNotice e={e} page={page} /></li>))}</ul>
      </section>}
      <section className="pt-card adm-card"><h2 className="d4">Bank deposits not matched</h2>
        {v.bank.length === 0 ? <p className="muted">None.</p> : <><ul className="adm-list">{/* order: the longest waiting first */ v.bank.map((b) => <li key={b.id}>{b.posted_on} · {$(b.amount_cents)} · {b.description}</li>)}</ul>
          <p className="small"><Link prefetch={false} className="link" href={`${page}?tab=bank&status=unmatched`}>Match them on Bank lines</Link></p></>}
      </section>
      <section className="pt-card adm-card"><h2 className="d4">Airwallex payments not on a booking</h2>
        {v.airwallex.length === 0 ? <p className="muted">None.</p> : <ul className="stack adm-list">{v.airwallex.map((a) => (
          <li key={a.task_id} className="stack"><p>{a.title}</p>{a.detail && <p className="small muted">{a.detail}</p>}
            {admin ? <LinkCard a={a} /> : <p className="small muted">An Admin links it to its booking.</p>}</li>))}</ul>}
      </section>
    </div>
  );
}
