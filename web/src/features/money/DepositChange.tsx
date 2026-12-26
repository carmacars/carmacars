'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { offersDo, reauthorizeHold } from '@/server/actions/offers';
import { cents } from '@/features/offers/model';
import { newHoldCents, type PlacedHold } from '@/features/money/deposit-words';
import { TypedInput } from '@/components/DateInput';

// 6416 (REQ-946, co-owner doc 2 edit 4): the deposit amount is changed on the deposit panel, whichever way it is paid, with a reason.
// 7592: with a card hold in place the change is the hold's re-authorization for the new amount (reauthorizeHold): the new hold
// first, then the booking and the old hold's release. Refused by the card: nothing changes. Any other deposit: booking_staff_edit.
/** held is read by app versions from before 7592 only. */
export function DepositChange({ number, nowCents, hold, refresh = false }: { number: string; nowCents: number; held: boolean; hold: PlacedHold | null; refresh?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const next = cents(amount);
  const newHold = hold && next ? newHoldCents(next, hold) : 0;
  const save = () => start(async () => {
    setMsg(null);
    if (next === null || next < 0) { setMsg({ ok: false, text: 'Enter the new deposit in dollars (0 or more).' }); return; }
    if (next === nowCents && (!hold || newHold === hold.cents)) { setMsg({ ok: false, text: 'That is the deposit now.' }); return; }
    if (reason.trim().length < 3) { setMsg({ ok: false, text: 'Type why it changes.' }); return; }
    let text = `Deposit is now ${money(next, { cents: true })}.`;
    if (hold) {
      if (next > 0 && sure !== newHold) { setMsg({ ok: false, text: 'Tick the box to confirm the new hold.' }); return; }
      const r = await reauthorizeHold({ booking: number, deposit_cents: next, hold_cents: newHold, reason: reason.trim() });
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      if (!r.data.ok) { setMsg({ ok: false, text: r.data.unclear ? r.data.message ?? '' : `${r.data.message ?? 'The card was declined.'} The old hold and the old deposit stay.` }); return; }
      text += r.data.release_waiting ? ' The new hold is in place. The bank has not confirmed the release of the old one yet: it is asked again automatically.' : ' The new hold is in place and the old one is released.';
    } else {
      const r = await offersDo<{ changed: boolean }>('booking_staff_edit', { booking: number, changes: { deposit_cents: next }, lines: {}, reason: reason.trim(), tell_renter: false });
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    }
    setMsg({ ok: true, text });
    setOpen(false); setAmount(''); setReason(''); setSure(null);
    if (refresh) router.refresh();
  });
  const said = msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="dc-said"><span>{msg.text}</span></p>;
  if (!open) return <>{said}<button className="btn btn--ghost btn--sm" type="button" onClick={() => { setMsg(null); setOpen(true); }} data-testid="deposit-change-open">Change the deposit amount</button></>;
  return (
    <form className="stack" data-testid="deposit-change" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="field"><label className="label" htmlFor="dc-amount">New deposit ($, now {money(nowCents, { cents: true })})</label>
        <TypedInput className="input" id="dc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="dc-amount" /></div>
      <div className="field"><label className="label" htmlFor="dc-reason">Why</label>
        <input className="input" id="dc-reason" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="dc-reason" /></div>
      {hold?.card && newHold > 0 && <label className="check small"><input type="checkbox" checked={sure === newHold} onChange={(e) => setSure(e.target.checked ? newHold : null)} data-testid="dc-sure" /> Place a new hold of {money(newHold, { cents: true })} on {hold.card}, then release the old hold of {money(hold.cents, { cents: true })}. If the card refuses, nothing changes.</label>}
      {hold && !hold.card && <p className="alert alert--warn" role="note" data-testid="dc-no-card"><span>No saved card for a new hold. Release this hold, change the amount, then send a deposit link.</span></p>}
      {said}
      <div className="row">{(!hold || hold.card) && <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="dc-save">{pending ? (hold ? 'Asking the bank' : 'Saving') : hold ? 'Change the deposit and the hold' : 'Save the change'}</button>}
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
