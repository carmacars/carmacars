import { newestFirst } from '@/lib/sort';
import { Dl } from '@/features/portal/Blocks';
import { day } from '@/features/owner/Blocks';
import { PayoutForm } from '@/features/owner/OwnerForms';
import { MandateBlock } from '@/features/owner/MandateBlock';
import { DebitSetupForm } from '@/features/owner/DebitSetupForm';
import { OwnerCardForm } from '@/features/owner/OwnerCardForm';
import { money } from '@/lib/format';
import type { OwnerCtx } from '@/features/owner/ctx';
import { BANKING } from '@/features/app-words/owner-money';

// Account > Banking: where we pay you, and how your fees are paid.
export function BankingTab({ home }: OwnerCtx) {
  const current = home.payout_accounts.find((a) => a.is_current);
  const waiting = home.payout_accounts.filter((a) => !a.verified_at);
  const d = home.auto_debit;
  const label = (a: (typeof home.payout_accounts)[number]) => (a.method === 'e_transfer' ? BANKING.eTransferTo(a.e_transfer_email) : BANKING.bankEnding(a.account_last4));
  return (
    <>
      <div className="pt-split">
        <section className="pt-card" aria-labelledby="ow-payout"><h2 className="d4" id="ow-payout">{BANKING.whereTitle}</h2>
          {current ? <Dl rows={[[BANKING.inUse, label(current)], [BANKING.verified, current.verified_at ? day(current.verified_at) : '']]} /> : <p className="small muted">{BANKING.noneYet}</p>}
          {newestFirst(waiting, 'submitted_at').map((a) => <p key={a.id} className="pt-note" data-testid="payout-verifying">{BANKING.verifying(label(a), day(a.submitted_at))}</p>)}
          <PayoutForm />
        </section>
        <aside className="pt-split__aside stack">
          <section className="pt-card" aria-labelledby="ow-debit" data-testid="owner-auto-debit"><h2 className="d4" id="ow-debit">{BANKING.debitTitle}</h2>
            {d.mandate ? (
              <Dl rows={[[BANKING.bankAccount, BANKING.ending(d.bank, d.bank_last4)],
                [BANKING.nextDebit, d.next_debit_on ? BANKING.nextDebitOn(money(d.next_debit_cents, { cents: true }), day(d.next_debit_on)) : BANKING.noneScheduled(day(d.next_notice_on), day(d.next_cycle_on))],
                ...(d.processing_cents > 0 ? [[BANKING.processing, money(d.processing_cents, { cents: true })] as [string, string]] : []),
                ...(d.paused ? [[BANKING.status, BANKING.paused] as [string, string]] : [])]} />
            ) : null}
            {!d.mandate && !d.setup_refused && <p className="small" data-testid="debit-missing">{BANKING.missing}</p>}
            {d.setup_refused ? <p className="small" data-testid="debit-refused">{BANKING.refused}</p> : <DebitSetupForm ownerType={home.owner.owner_type} terms={d.terms} replace={!!d.mandate} holderName={home.owner.owner_type === 'corporation' ? home.owner.corporation_name ?? home.owner.legal_name : home.owner.legal_name} />}
            {d.mandate && (
              <details className="ow-agreement" id="agreement" data-testid="pad-in-force"><summary className="link">{BANKING.inForce}</summary>
                <MandateBlock kind={home.owner.owner_type === 'corporation' ? 'business' : 'personal'} terms={d.terms} id="ow-inforce-h" />
                <p className="small muted">{BANKING.emailed}</p>
              </details>
            )}
          </section>
          <section className="pt-card" aria-labelledby="ow-pm"><h2 className="d4" id="ow-pm">{BANKING.methodsTitle}</h2>
            {home.payment_methods.length ? <Dl rows={home.payment_methods.map((m) => [m.kind === 'card' ? BANKING.card : BANKING.pad, BANKING.methodLine(m.brand_or_bank, m.last4, m.is_default, m.status === 'pending')])} />
              : <p className="small muted">{BANKING.none}</p>}
            {/* REQ-928: the card on file for the fees (Airwallex); a card of the closed processor is listed above but never charged */}
            <OwnerCardForm replace={home.payment_methods.some((m) => m.kind === 'card' && m.status === 'active')} />
            <p className="small muted" data-testid="late-fee-rule">{d.terms.late_fee_rule}{BANKING.payByCard}</p>
          </section>
        </aside>
      </div>
    </>
  );
}
