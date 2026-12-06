import { Dl } from '@/features/portal/Blocks';
import { day } from '@/features/owner/Blocks';
import { PayoutForm } from '@/features/owner/OwnerForms';
import { MandateBlock } from '@/features/owner/MandateBlock';
import { money } from '@/lib/format';
import type { OwnerCtx } from '@/features/owner/ctx';

// Account > Banking: where we pay you, and how your fees are paid.
export function BankingTab({ home }: OwnerCtx) {
  const current = home.payout_accounts.find((a) => a.is_current);
  const waiting = home.payout_accounts.filter((a) => !a.verified_at);
  const d = home.auto_debit;
  const label = (a: (typeof home.payout_accounts)[number]) => (a.method === 'e_transfer' ? `e-Transfer to ${a.e_transfer_email}` : `Bank account ending ${a.account_last4}`);
  return (
    <>
      <div className="pt-split">
        <section className="pt-card" aria-labelledby="ow-payout"><h2 className="d4" id="ow-payout">Where we pay you</h2>
          {current ? <Dl rows={[['In use', label(current)], ['Verified', current.verified_at ? day(current.verified_at) : '']]} /> : <p className="small muted">No payout account in use yet.</p>}
          {waiting.map((a) => <p key={a.id} className="pt-note" data-testid="payout-verifying">{label(a)}: being verified (submitted {day(a.submitted_at)}).</p>)}
          <PayoutForm />
        </section>
        <aside className="pt-split__aside">
          <section className="pt-card" aria-labelledby="ow-debit" data-testid="owner-auto-debit"><h2 className="d4" id="ow-debit">Automatic debit of your fees</h2>
            {d.mandate ? (
              <Dl rows={[['Bank account', `${d.bank ?? 'Account'} ending ${d.bank_last4 ?? ''}`.trim()],
                ['Next debit', d.next_debit_on ? `${money(d.next_debit_cents, { cents: true })} on ${day(d.next_debit_on)}` : `None scheduled. Notices go out on ${day(d.next_notice_on)} for the ${day(d.next_cycle_on)} debit.`],
                ...(d.processing_cents > 0 ? [['Processing', money(d.processing_cents, { cents: true })] as [string, string]] : []),
                ...(d.paused ? [['Status', 'Paused by CarmaCars. Pay your invoices from their page.'] as [string, string]] : [])]} />
            ) : null}
            {d.mandate ? <p className="small muted" data-testid="debit-moving">Automatic debit is moving to a new payment processor. Until it is ready, a debit that comes due is taken from your next payout instead.</p> : (
              <p className="small" data-testid="debit-missing">Automatic debit is moving to a new payment processor. Until it is ready, an invoice due by debit comes off your next payout, or you pay it by card or e-Transfer from its page.</p>
            )}
            {d.mandate && (
              <details className="ow-agreement" id="agreement" data-testid="pad-in-force"><summary className="link">The pre-authorized debit agreement you accepted</summary>
                <MandateBlock kind={home.owner.owner_type === 'corporation' ? 'business' : 'personal'} terms={d.terms} id="ow-inforce-h" />
                <p className="small muted">We emailed you a confirmation of it when your bank account was set up.</p>
              </details>
            )}
          </section>
          <section className="pt-card" aria-labelledby="ow-pm"><h2 className="d4" id="ow-pm">Saved payment methods</h2>
            {home.payment_methods.length ? <Dl rows={home.payment_methods.map((m) => [m.kind === 'card' ? 'Card' : 'Pre-authorized debit', `${m.brand_or_bank ?? ''} ending ${m.last4 ?? ''}${m.is_default ? ', default' : ''}${m.status === 'pending' ? ', being confirmed' : ''}`.trim()])} />
              : <p className="small muted">None yet.</p>}
            <p className="small muted" data-testid="late-fee-rule">{d.terms.late_fee_rule} You can always pay an invoice by card from its page before its debit day.</p>
          </section>
        </aside>
      </div>
    </>
  );
}
