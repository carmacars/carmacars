'use client';
import { useRouter } from 'next/navigation';
import { useAct } from '@/features/portal/useAct';
import { setPayoutChoice } from '@/server/actions/owner';
import { money } from '@/lib/format';
import { INVOICES } from '@/features/app-words/owner-money';
import type { PayoutChoice } from './types';

// 6613: an owner with open invoices chooses: take them off the next payout (the default), or pay them first (one by one or
// combined) and get the full payout. Draft statements follow at once.
export function PayoutChoiceCard({ c }: { c: PayoutChoice }) {
  const a = useAct();
  const router = useRouter();
  if (c.open_count < 1) return null;
  const pick = (choice: PayoutChoice['choice']) => { if (!a.pending && choice !== c.choice) a.run(() => setPayoutChoice(choice), (r) => { if (r.ok) router.refresh(); }); };
  return (
    <section className="pt-card stack" aria-labelledby="ow-payout-choice" data-testid="payout-choice">
      <h2 className="d4" id="ow-payout-choice">{INVOICES.choiceTitle(c.open_count, money(c.open_cents, { cents: true }))}</h2>
      <div className="row" role="radiogroup" aria-labelledby="ow-payout-choice" style={{ flexWrap: 'wrap' }}>
        {(['deduct', 'pay_first'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={c.choice === k} disabled={a.pending}
            className={`btn btn--sm ${c.choice === k ? 'btn--primary' : 'btn--ghost'}`} onClick={() => pick(k)} data-testid={`payout-choice-${k}`}>
            {k === 'deduct' ? INVOICES.choiceDeduct : INVOICES.choicePayFirst}
          </button>
        ))}
      </div>
      <p className="small muted" role="status">{c.choice === 'pay_first' ? INVOICES.choiceNowPayFirst : INVOICES.choiceNowDeduct}</p>
      {a.res && !a.res.ok && <p className="alert alert--error" role="alert">{a.res.message}</p>}
    </section>
  );
}
