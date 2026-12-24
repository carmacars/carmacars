import Link from '@/components/Link';
import { money } from '@/lib/format';
import { PortalCard, PortalIcon } from '@/components/portal-ui';
import { PLAN_EVERY, chargePaid, chargeWhy, openChargesNote, planRows, refundWords, type AfterTrip, type DepositView } from './after-trip';
import { bookingPath } from './status';
import { renterPayBalance } from '@/server/actions/balance';

// REQ-1314: the money after the pickup on the renter's booking page. The words are after-trip.ts; each card says where
// the money is, so the renter does not have to ask.

/** Your deposit: where it is now, what is still to be checked and the day it is back. */
export function DepositCard({ v, number, href }: { v: DepositView; number: string; href?: string }) {
  return (
    <PortalCard id="deposit" title="Your deposit" testId="deposit-status" action={href ? <Link prefetch={false} className="link small" href={href}>Open the booking</Link> : undefined}>
      <div data-state={v.state} className="stack">
        <p><b data-testid="deposit-title">{v.title}</b></p>
        <p className="small" data-testid="deposit-text">{v.text}</p>
        {v.steps.length > 0 && <ul className="pt-list small" style={{ marginTop: 'var(--s-3)' }} data-testid="deposit-steps">{v.steps.map((s) => (
          <li key={s.label} className="row" style={{ gap: 'var(--s-2)', flexWrap: 'nowrap' }}><PortalIcon name={s.done ? 'check' : 'clock'} size={16} /><span className={s.done ? undefined : 'muted'}>{s.label}<span className="vh">{s.done ? ', done' : ', still to do'}</span></span></li>))}</ul>}
        {v.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
        {v.askEmail && <p className="small"><Link prefetch={false} className="link" href={`${bookingPath(number)}?ask=deposit_email#messages`} data-testid="deposit-email">Tell us the email for your e-Transfer</Link></p>}
        {v.state === 'late' && <p><Link prefetch={false} className="btn btn--primary btn--sm" href={`${bookingPath(number)}?ask=deposit#messages`} data-testid="deposit-ask">Ask about my deposit</Link></p>}
      </div>
    </PortalCard>
  );
}

/** Each charge added after the trip: what it is, why, the day and how it was paid. */
export function ChargesCard({ charges, number, deposit }: { charges: AfterTrip['charges']; number: string; deposit: DepositView | null | undefined }) {
  if (!charges.length) return null;
  const open = charges.some((c) => /open$/i.test(chargePaid(c)));
  return (
    <PortalCard id="charges" title="Charges after your trip" testId="later-charges">
      <dl className="pt-dl pt-dl--money">{charges.map((c) => (
        <div key={c.id} data-testid="later-charge"><dt>{c.label}<br /><span className="xs muted">{[chargeWhy(c.type), chargePaid(c)].filter(Boolean).join('. ')}</span></dt><dd>{money(c.cents, { cents: true })}</dd></div>))}
        <div><dt><b>Total, HST included</b></dt><dd data-testid="later-charges-total"><b>{money(charges.reduce((s, c) => s + c.cents, 0), { cents: true })}</b></dd></div></dl>
      {open && <p className="small muted">{openChargesNote(deposit)}</p>}
      <p className="small"><Link prefetch={false} className="link" href={`${bookingPath(number)}?ask=charge#messages`} data-testid="charge-ask">Ask about a charge</Link></p>
    </PortalCard>
  );
}

/** The refunds of the booking: how much, how and by when. */
export function RefundCard({ refunds, none }: { refunds: AfterTrip['refunds']; none: boolean }) {
  if (!refunds.length && !none) return null;
  return (
    <PortalCard id="refund" title="Your refund" testId="refund-status">
      {refunds.length ? <dl className="pt-dl pt-dl--money">{refunds.map((r) => <div key={r.id}><dt>{refundWords(r)}</dt><dd>{money(r.cents, { cents: true })}</dd></div>)}</dl>
        : <p className="small">No refund applies to this cancellation. <Link prefetch={false} className="link" href="/cancellation-policy">Cancellation policy</Link></p>}
    </PortalCard>
  );
}

const PLAN_WORD = { paid: 'Paid', late: 'Late', next: 'Next', later: '' } as const;
/** The payments of a rental paid in parts: each date, amount and whether it is paid. */
export function PlanCard({ plan, payAll = null }: { plan: AfterTrip['plan']; payAll?: { booking: string; cents: number } | null }) {
  if (!plan) return null;
  return (
    <PortalCard id="payments" title={`Your payments, ${PLAN_EVERY[plan.every]}`} testId="payment-plan">
      <dl className="pt-dl pt-dl--money">{planRows(plan).map((r) => (
        <div key={r.seq} data-state={r.state}><dt>{r.label}{PLAN_WORD[r.state] && <> · <b>{PLAN_WORD[r.state]}</b></>}</dt><dd>{money(r.cents, { cents: true })}</dd></div>))}</dl>
      <p className="small muted">Paid {money(plan.paid_cents, { cents: true })}, {money(plan.open_cents, { cents: true })} to go.</p>
      {payAll && <form action={renterPayBalance}><input type="hidden" name="booking" value={payAll.booking} /><button className="btn btn--ghost btn--sm" type="submit" data-testid="plan-pay-all">Pay all {money(payAll.cents, { cents: true })} now</button></form>}
    </PortalCard>
  );
}
