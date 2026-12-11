'use client';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { opsAct } from '@/server/actions/ops';
import { WhyDisabled } from '@/components/WhyDisabled';
import { PLAN, type Pay } from './model';
import { billingChanges, type BillingNow, type BillingWant } from './billing-change';

// REQ-686: the one Change button of the Billing schedule card: the payment plan, the long-term weekly choice and the monthly
// check-in visits in one dialog, with one preview of what will change; Apply runs only the parts that changed.
export interface BillingProps { booking: string; bookingId: string; now: BillingNow; may: { plan: boolean; rolling: boolean; checkins: boolean; fixed: boolean }; refresh: string[] }

export function BillingChange({ booking, bookingId, now, may, refresh }: BillingProps) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [want, setWant] = useState<BillingWant>({ plan: now.plan, rolling: now.rolling, checkins: now.checkins, fixed: now.fixed });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const changes = billingChanges(now, want, may);
  const apply = () => run(async () => {
    setMsg(null);
    for (const c of changes) {
      const r = c.part === 'plan' ? await opsAct('booking_pay_every', { booking: bookingId, pay_every: want.plan, ...(may.fixed ? { fixed_cents: want.fixed ?? null } : {}) }, refresh)
        : c.part === 'rolling' ? await opsAct('rolling_weekly_set', { booking, on: want.rolling }, refresh)
        : await opsAct('checkin_do', { op: 'switch', booking, mode: want.checkins ? 'on' : 'off' }, refresh);
      if (!r.ok) { setMsg({ ok: false, text: `${c.part === 'plan' ? 'The payment plan' : c.part === 'rolling' ? 'Long-term weekly' : 'Check-in visits'}: ${r.message}` }); router.refresh(); return; }
    }
    setMsg({ ok: true, text: 'Billing schedule changed.' }); ref.current?.close(); router.refresh();
  });
  return (
    <div className="stack" data-testid="billing-change">
      <div className="row"><button className="btn btn--ghost btn--sm" type="button" onClick={() => { setMsg(null); ref.current?.showModal(); }} data-testid="billing-change-open">Change the billing schedule</button></div>
      {msg && msg.ok && <p className="alert alert--ok" role="status" data-testid="billing-change-msg"><span>{msg.text}</span></p>}
      <dialog ref={ref} className="pt-card" aria-labelledby="bc-h" data-testid="billing-change-dialog" style={{ maxWidth: 560, width: 'calc(100% - 32px)' }}>
        <div className="stack">
          <h2 className="d4" id="bc-h">Billing schedule of {booking}</h2>
          {may.plan && <div className="field"><label className="label" htmlFor="bc-plan">The renter pays</label>
            <select className="input" id="bc-plan" value={want.plan} onChange={(e) => setWant({ ...want, plan: e.target.value })} data-testid="billing-plan">
              <option value="auto">Automatic (monthly when the rental has periods, else in full)</option>
              {(['whole', 'weekly', 'biweekly', 'monthly'] as const).map((k) => <option key={k} value={k}>{PLAN[k]}</option>)}</select></div>}
          {may.plan && may.fixed && <div className="field"><label className="label" htmlFor="bc-fixed">Fixed amount per payment in dollars (Admin; empty: split by the days)</label>
            <input className="input" id="bc-fixed" inputMode="decimal" value={want.fixed === null ? '' : String(want.fixed / 100)} onChange={(e) => { const v = e.target.value.trim(); setWant({ ...want, fixed: v === '' ? null : Math.round(Number(v) * 100) }); }} data-testid="billing-fixed" /></div>}
          {may.rolling && <label className="check"><input type="checkbox" role="switch" className="switch" checked={want.rolling} onChange={(e) => setWant({ ...want, rolling: e.target.checked })} data-testid="billing-rolling" /> <span>Long-term, paid weekly: the car stays out on the calendar until the renter gives notice</span></label>}
          {may.checkins && <label className="check"><input type="checkbox" role="switch" className="switch" checked={want.checkins} onChange={(e) => setWant({ ...want, checkins: e.target.checked })} data-testid="billing-checkins" /> <span>Monthly check-in visits</span></label>}
          <div data-testid="billing-preview" className="small">
            {changes.length ? <><b>What will change</b><ul>{changes.map((c) => <li key={c.part}>{c.text}</li>)}</ul></> : <span className="muted">Nothing changed yet.</span>}
          </div>
          {msg && !msg.ok && <p className="alert alert--error" role="alert"><span>{msg.text}</span></p>}
          <div className="row">
            <><button className="btn btn--primary btn--sm" type="button" disabled={pending || changes.length === 0} onClick={apply} data-testid="billing-apply" aria-describedby="why-billing-apply">{pending ? 'Changing' : 'Apply'}</button>
              <WhyDisabled id="why-billing-apply" why={changes.length === 0 ? 'Change something above first' : null} /></>
            <button className="btn btn--quiet btn--sm" type="button" onClick={() => ref.current?.close()}>Cancel</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
export type { Pay };
