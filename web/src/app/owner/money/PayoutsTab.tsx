import { More } from '@/features/portal/Chrome';
import { money } from '@/lib/format';
import { day } from '@/features/owner/Blocks';
import type { OwnerCtx } from '@/features/owner/ctx';
import { nextPayout } from '@/features/owner/insights';
import { StatCard, Timeline, TimelineItem } from '@/components/portal-ui';
import { PAYOUT_STATUS, PAYOUTS } from '@/features/app-words/owner-money';

const STATUS = PAYOUT_STATUS;

// Money > Payouts: the money we sent you, and the next payout.
export function PayoutsTab({ home }: OwnerCtx) {
  const np = nextPayout(home);
  return (
    <>
      <p className="ph__purpose">{PAYOUTS.purpose(day(np.date))}</p>
      <More summary={PAYOUTS.howSummary}><p className="small muted">{PAYOUTS.how(home.auto_debit.terms.payout_day_text)}</p></More>
      <div className="pu-stats ow-pay-stats">
        <StatCard card label={PAYOUTS.paidToDate} value={home.payouts.filter((p) => p.status === 'paid').reduce((t, p) => t + p.amount_cents, 0)} format="cents" testId="owner-paid-to-date" />
        <StatCard card label={PAYOUTS.next} value={np.cents ?? day(np.date)} format="cents" sub={np.overdue ? PAYOUTS.overdue : np.cents !== null ? PAYOUTS.nextOn(day(np.date)) : PAYOUTS.onStatement} />
      </div>
      {home.payouts.length ? (
        <section className="pu-panel" aria-labelledby="ow-pay-list"><h2 className="pu-title" id="ow-pay-list">{PAYOUTS.every}</h2>
          <Timeline label={PAYOUTS.listLabel} testId="owner-payouts">{home.payouts.map((p) => (
            <TimelineItem key={p.id} date={p.scheduled_for} dateLabel={day(p.scheduled_for)} state={p.status === 'paid' ? 'done' : p.status === 'failed' ? 'now' : 'future'}
              title={p.kind === 'owner_statement' ? PAYOUTS.monthly : p.kind.replace(/_/g, ' ')} amount={money(p.amount_cents, { cents: true })}
              meta={<><span>{p.method.replace('_', ' ')}</span><span>{p.merged_into ? PAYOUTS.mergedInto(p.merged_into) : STATUS[p.status] ?? p.status}</span></>} />))}
          </Timeline>
        </section>)
        : <p className="pt-empty muted">{PAYOUTS.empty}</p>}
    </>
  );
}
