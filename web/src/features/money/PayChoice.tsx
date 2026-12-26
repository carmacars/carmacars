'use client';
import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { orLost } from '@/lib/client-error/network';
import { renterChoosePay } from '@/server/actions/etransfer-renter';
import { PlanCovers } from '@/features/protection/PlanCovers';
import { debitFeeLine, payOptions, type PayChoiceState, type PayMethod } from './pay-choice';

// REQ-1107 (6715): How you pay, on Sign and pay: credit card, debit card or e-Transfer, chosen by the renter. The box below
// follows the choice (the card form, or the e-Transfer details with the screenshot upload). The app shows the same choice.
const fmt = (c: number) => money(c, { cents: true });

export function PayChoice({ number, state }: { number: string; state: PayChoiceState }) {
  const router = useRouter();
  const id = useId();
  const [s, setS] = useState(state);
  const [msg, setMsg] = useState<string | null>(null);
  const [asking, setAsking] = useState<PayMethod | null>(null);
  const [pending, run] = useTransition();
  const options = payOptions(s, fmt);
  const ask = options.find((o) => o.method === asking)?.confirm;
  const pick = (m: PayMethod, agreed = false) => {
    if (m === s.choice && s.chosen) return;
    // REQ-1424: a way that changes the coverage is explained first
    if (!agreed && options.find((o) => o.method === m)?.confirm) { setMsg(null); setAsking(m); return; }
    run(async () => {
      setMsg(null); setAsking(null);
      const r = await orLost(renterChoosePay(number, m, agreed, agreed ? options.find((o) => o.method === m)?.confirm?.total_cents : undefined));
      if (!r.ok) { setMsg(r.message); return; }
      setS(r.data);
      router.refresh();
    });
  };
  const fee = debitFeeLine(s, fmt);
  return (
    <fieldset className="stack" data-testid="pay-choice" aria-busy={pending} disabled={pending || !s.may_choose}>
      <legend className="label">How you pay</legend>
      {options.map((o) => (
        <label key={o.method} className="radio" htmlFor={`${id}-${o.method}`}>
          <input type="radio" id={`${id}-${o.method}`} name={`${id}-m`} checked={s.choice === o.method} disabled={!!o.off} onChange={() => pick(o.method)} data-testid={`pay-choice-${o.method}`} />
          <span><b>{o.label}</b><br /><span className="small muted">{o.off ?? o.note}</span></span>
        </label>))}
      {asking && ask && (
        <div className="alert alert--warn stack" role="alert" data-testid="pay-choice-plan">
          <p><b>{ask.title}</b></p>
          <p>{ask.body} <PlanCovers /></p>
          <button type="button" className="btn btn--primary btn--block" onClick={() => pick(asking, true)} data-testid="pay-choice-plan-yes">{ask.yes}</button>
          <button type="button" className="btn btn--block" onClick={() => setAsking(null)} data-testid="pay-choice-plan-no">Keep my card coverage</button>
        </div>)}
      {!s.may_choose && s.why && <p className="small muted" data-testid="pay-choice-why">{s.why}</p>}
      {fee && <p className="small" data-testid="pay-choice-fee">{fee}</p>}
      {msg && <p className="alert alert--error" role="alert"><span>{msg}</span></p>}
    </fieldset>
  );
}
