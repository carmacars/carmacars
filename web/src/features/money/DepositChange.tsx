'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { offersDo } from '@/server/actions/offers';
import { cents } from '@/features/offers/model';
import { TypedInput } from '@/components/DateInput';

// 6416 (REQ-946, Mahad doc 2 edit 4): the deposit amount is changed on the deposit panel, whichever way it is paid. The same
// change the booking edit makes (booking_staff_edit, with a reason, logged). A card hold already placed is not touched here: the
// panel says so, and the new amount needs a new hold (the pay link, or the card on file) before the old one is released.
export function DepositChange({ number, nowCents, held, refresh = false }: { number: string; nowCents: number; held: boolean; refresh?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const next = cents(amount);
  const save = () => start(async () => {
    setMsg(null);
    if (next === null || next < 0) { setMsg({ ok: false, text: 'Enter the new deposit in dollars (0 or more).' }); return; }
    if (next === nowCents) { setMsg({ ok: false, text: 'That is the deposit now.' }); return; }
    if (reason.trim().length < 3) { setMsg({ ok: false, text: 'Type why it changes.' }); return; }
    if (held && !sure) { setMsg({ ok: false, text: 'Tick the box: a card hold is in place and is not released by this change.' }); return; }
    const r = await offersDo<{ changed: boolean }>('booking_staff_edit', { booking: number, changes: { deposit_cents: next }, lines: {}, reason: reason.trim(), tell_renter: false });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Deposit is now ${money(next, { cents: true })}.` });
    setOpen(false); setAmount(''); setReason(''); setSure(false);
    if (refresh) router.refresh();
  });
  if (!open) return <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpen(true)} data-testid="deposit-change-open">Change the deposit amount</button>;
  return (
    <form className="stack" data-testid="deposit-change" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="field"><label className="label" htmlFor="dc-amount">New deposit ($, now {money(nowCents, { cents: true })})</label>
        <TypedInput className="input" id="dc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="dc-amount" /></div>
      <div className="field"><label className="label" htmlFor="dc-reason">Why</label>
        <input className="input" id="dc-reason" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="dc-reason" /></div>
      {held && <label className="check small"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid="dc-sure" /> A card hold is in place. It stays until you release it: place a new hold for the new amount first, then release the old one.</label>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="dc-save">{pending ? 'Saving' : 'Save the change'}</button>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
