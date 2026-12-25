'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { payIdentityReveal, spendDo } from '@/server/actions/field-work';
import { dayWords } from '@/features/field/format';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// Finance and Admin (r35 part X; 0930, 0931): money field staff spent, to approve or refuse and to pay back, and who has not entered
// their pay details. The SIN and the void cheque open only with a reason, and the database logs each view first.
export interface SpendRow { id: string; staff: string; kind: string; spent_on: string; description: string; amount_cents: number; hst_cents: number; vehicle: string | null; booking: string | null;
  paid_with: 'own' | 'company'; status: string; note: string | null; receipt_url: string | null; service: boolean;
  /** REQ-299 (5631): who a reimbursement is for (the renter's rental, the employee driving, or us), and the car's plate */
  charge_to?: 'company' | 'renter' | 'staff' | null; plate?: string | null; charge_booking?: string | null; charge_driver?: string | null }
export interface PayIdRow { user_id: string; name: string; legal_name: string | null; email: string | null; phone: string | null; sin: string | null; cheque: boolean; complete: boolean; missing: string[] }
const FOR: Record<string, string> = { company: 'Our own expense', renter: 'Billed to the rental', staff: 'Not on rental, driver' };
const STATUS: Record<string, string> = { submitted: 'Waiting', approved: 'Approved', refused: 'Declined', reimbursed: 'Paid back' };

function SpendActions({ r }: { r: SpendRow }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [forWhat, setForWhat] = useState<'' | 'company' | 'renter' | 'staff'>(r.charge_to ?? '');
  const [plate, setPlate] = useState(r.plate ?? '');
  const [booking, setBooking] = useState(r.charge_booking ?? '');
  const [driver, setDriver] = useState(r.charge_driver ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = (action: 'field_spend_decide' | 'field_spend_paid_back', approve?: boolean) => start(async () => {
    setErr(null);
    // r50: a decline always says why (the person is told)
    if (approve === false && note.trim().length < 3) { setErr('Say why it is declined: they see the reason.'); return; }
    // REQ-299 (5631): a reimbursement says who it is for: the renter's rental, the employee driving, or us
    if (approve === true && r.paid_with === 'own' && !forWhat) { setErr('Say who it is for: the renter\'s rental, the employee driving, or our own expense.'); return; }
    if (approve === true && forWhat === 'renter' && !booking.trim()) { setErr('Enter the booking number of the rental it is billed to.'); return; }
    if (approve === true && forWhat === 'staff' && !driver.trim()) { setErr('Enter the name of the employee who was driving.'); return; }
    const x = await spendDo(action, { id: r.id, approve, note, ...(approve && forWhat ? { charge_to: forWhat } : {}), ...(approve && forWhat === 'renter' ? { booking } : {}), ...(approve && forWhat === 'staff' ? { driver } : {}), ...(approve && plate.trim() && plate !== (r.plate ?? '') ? { plate } : {}) });
    if (!x.ok) { setErr(x.message); return; }
    router.refresh();
  });
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-1)' }}>
      {r.status === 'submitted' && <>
        {r.paid_with === 'own' && <>
          <select className="select" style={{ maxWidth: '14rem' }} value={forWhat} onChange={(e) => setForWhat(e.target.value as typeof forWhat)} aria-label="Who it is for" data-testid={`spend-for-${r.id}`}>
            <option value="">Who is it for?</option><option value="renter">Billed to a renter&apos;s rental</option><option value="staff">Not on rental: employee driving</option><option value="company">Our own expense</option></select>
          {forWhat === 'renter' && <input className="input" style={{ maxWidth: '9rem' }} placeholder="Booking number" value={booking} onChange={(e) => setBooking(e.target.value)} aria-label="Booking number" data-testid={`spend-booking-${r.id}`} />}
          {forWhat === 'staff' && <input className="input" style={{ maxWidth: '12rem' }} placeholder="Employee driving" value={driver} onChange={(e) => setDriver(e.target.value)} aria-label="Employee who was driving" data-testid={`spend-driver-${r.id}`} />}
          <input className="input" style={{ maxWidth: '8rem' }} placeholder="Car plate" value={plate} onChange={(e) => setPlate(e.target.value)} aria-label="Car plate" data-testid={`spend-plate-${r.id}`} />
        </>}
        <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => go('field_spend_decide', true)} data-testid={`spend-approve-${r.id}`}>Approve</button>
        <input className="input" style={{ maxWidth: '12rem' }} placeholder="Why declined" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Why declined" data-testid={`spend-reason-${r.id}`} />
        <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => go('field_spend_decide', false)} data-testid={`spend-decline-${r.id}`}>Decline</button></>}
      {r.status === 'approved' && r.paid_with === 'own' && <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => go('field_spend_paid_back')} data-testid={`spend-paid-${r.id}`}>Mark paid back</button>}
      {err && <span className="error" role="alert">{err}</span>}
    </div>
  );
}

export function SpendingPanel({ rows }: { rows: SpendRow[] }) {
  return (
    <section className="adm-card stack" aria-labelledby="fs-h" data-testid="field-spending" data-guide="field-spending">
      <h2 className="d4" id="fs-h">Field spending to approve or pay back</h2>
      {rows.length === 0 ? <p className="small muted">Nothing waiting.</p> : <><CarBar rows={rows} /><div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label="Table"><table className="adm-table adm-table--dense"><thead><tr><th>Who</th><th>What</th><th>Amount</th><th>Receipt</th><th>Status</th><th /></tr></thead>
        <tbody>{<CarItems rows={newestFirst(rows, 'spent_on')}>{(r) => <tr key={r.id}><td>{r.staff}<br /><span className="small muted">{dayWords(r.spent_on)}</span></td>
          <td data-label="What">{r.description}{r.vehicle ? <><br /><span className="small muted">{r.vehicle}{r.booking ? `, ${r.booking}` : ''}</span></> : null}{r.service ? <><br /><span className="small">Service: already on the car</span></> : null}</td>
          <td data-label="Amount">{money(r.amount_cents + r.hst_cents, { cents: true })}<br /><span className="small muted">{r.paid_with === 'own' ? 'Their own money: pay back' : 'Company card/cash'}</span>{r.charge_to ? <><br /><span className="small" data-testid={`spend-tag-${r.id}`}>{FOR[r.charge_to]}{r.charge_to === 'renter' && r.charge_booking ? ` ${r.charge_booking}` : ''}{r.charge_to === 'staff' && r.charge_driver ? `: ${r.charge_driver}` : ''}{r.plate ? `, ${r.plate}` : ''}</span></> : null}</td>
          <td data-label="Receipt">{r.receipt_url ? <a className="link" href={r.receipt_url} target="_blank" rel="noreferrer">Open</a> : <span className="small">Missing</span>}</td>
          <td data-label="Status">{STATUS[r.status] ?? r.status}{r.note ? <><br /><span className="small muted">{r.note}</span></> : null}</td><td><SpendActions r={r} /></td></tr>}</CarItems>}</tbody></table></div></>}
    </section>
  );
}

/** r50 (3720): what is owed back to staff who paid with their own money, per person: the payroll's payout list. */
export interface OwedPerson { staff_id: string; name: string; owed_cents: number | null; pending_cents: number; items: Array<{ id: string; spend_id: string | null; description: string; amount_cents: number; status: string }> }
function PaidBack({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (<span className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-1)' }}>
    <button type="button" className="btn btn--ghost btn--sm" disabled={pending} data-testid={`reimb-paid-${id}`} onClick={() => start(async () => {
      setErr(null);
      const x = await spendDo('reimbursement_paid', { id });
      if (!x.ok) { setErr(x.message); return; }
      router.refresh();
    })}>{pending ? 'Saving' : label}</button>{err && <span className="error" role="alert">{err}</span>}</span>);
}
export function ReimbursementsPanel({ owedCents, people }: { owedCents: number; people: OwedPerson[] }) {
  return (
    <section className="adm-card stack" aria-labelledby="rb-h" data-testid="reimbursements" data-guide="reimbursements">
      <h2 className="d4" id="rb-h">Reimbursements owed: {money(owedCents, { cents: true })}</h2>
      <p className="small muted">Staff who paid with their own money. Approved items are owed and paid back with their pay; waiting items are still with Finance.</p>
      {people.length === 0 ? <p className="small muted">Nothing owed.</p> : <ul className="stack" role="list">{people.map((x) => (
        <li key={x.staff_id} className="stack" style={{ gap: 'var(--s-1)' }} data-testid={`reimb-${x.staff_id}`}>
          <p><b>{x.name}</b>: {money(x.owed_cents ?? 0, { cents: true })} owed{x.pending_cents ? `, ${money(x.pending_cents, { cents: true })} waiting for approval` : ''}</p>
          <ul className="stack" role="list" style={{ gap: 'var(--s-1)' }}>{x.items.map((i) => (
            <li key={i.id} className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', justifyContent: 'space-between' }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{i.description} <span className="small muted">{money(i.amount_cents, { cents: true })}, {i.status === 'owed' ? 'approved' : 'waiting'}</span></span>
              {i.status === 'owed' && <PaidBack id={i.id} label="Mark paid back" />}
            </li>))}</ul>
        </li>))}</ul>}
    </section>
  );
}

function Reveal({ r, what }: { r: PayIdRow; what: 'sin' | 'cheque' }) {
  const [v, setV] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () => {
    const reason = window.prompt(`Why do you need ${what === 'sin' ? 'the SIN' : 'the void cheque'}? It is recorded.`, 'Payroll');
    if (!reason) return;
    start(async () => {
      const x = await payIdentityReveal({ user: r.user_id, what, reason });
      if (!x.ok) { setErr(x.message); return; }
      if (what === 'cheque') window.open(x.data.value, '_blank', 'noopener'); else setV(x.data.value);
    });
  };
  return <>{v ?? (what === 'sin' ? r.sin : '')} <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={go}>{what === 'sin' ? (v ? 'Shown' : 'Show') : 'Open'}</button>{err && <span className="error">{err}</span>}</>;
}

export function PayIdentityPanel({ rows }: { rows: PayIdRow[] }) {
  const missing = rows.filter((r) => !r.complete);
  return (
    <section className="adm-card stack" aria-labelledby="pid-h" data-testid="pay-identity-list">
      <h2 className="d4" id="pid-h">Pay details of field staff</h2>
      <p className="small">{missing.length ? `${missing.length} missing their pay details. Each has a To do.` : 'Everyone has entered their pay details.'} Showing a SIN or a cheque is recorded with your reason.</p>
      <div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label="Table"><table className="adm-table adm-table--dense"><thead><tr><th>Person</th><th>Legal name</th><th>SIN</th><th>Void cheque</th><th>Missing</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.user_id}><td>{r.name}</td><td data-label="Legal name">{r.legal_name ?? ''}</td><td data-label="SIN">{r.sin ? <Reveal r={r} what="sin" /> : ''}</td><td data-label="Void cheque">{r.cheque ? <Reveal r={r} what="cheque" /> : ''}</td>
          <td data-label="Missing">{r.missing.length ? r.missing.join(', ') : 'Complete'}</td></tr>)}</tbody></table></div>
    </section>
  );
}
