import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { Back } from '@/features/portal/Blocks';
import { day, monthOf } from '@/features/owner/Blocks';
import { OwnerPayForm } from '@/features/owner/OwnerPayForm';
import { debitLine, invoiceStatus, invoiceTitle, PAY_METHOD_LABEL, type CombinedLine } from '@/features/owner/types';
import { ownerInvoice, requireOwner } from '@/server/owner/data';
import { getFacts } from '@/lib/site';
import { cardPayments } from '@/server/card-provider';
import { cardOn } from '@/features/money/card-pay';
import { PayOffline } from '@/features/money/PayOffline';
import { INVOICE } from '@/features/app-words/owner-money';
import { SplitMyInvoice } from '@/features/owner/CombineInvoices';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Invoice', path: '/owner/invoices', noindex: true, description: 'An owner invoice and how to pay it.' });

const LINE_HST = (cents: number) => (cents ? money(cents, { cents: true }) : '');

// One invoice (11-statements-and-reports.md section 5) and the pay form: card, or e-Transfer and direct deposit (REQ-689:
// the pre-authorized debit is paused). The same page serves the upfront invoice and the monthly fee invoices.
export default async function OwnerInvoicePage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, home }, p, sp] = await Promise.all([requireOwner('/owner/invoices'), params, searchParams]);
  const [i, facts, card] = await Promise.all([ownerInvoice(user, decodeURIComponent(p.number)), getFacts(), cardPayments()]);
  const billing = facts.email_aliases.billing ?? facts.email_aliases.contact ?? '';
  const s = invoiceStatus(i);
  const paid = i.payments.find((x) => x.status === 'succeeded');
  const pending = i.payments.find((x) => x.status === 'pending');
  const failed = i.payments.find((x) => x.status === 'failed');
  const reversed = new Set((i.manual ?? []).filter((m) => m.voided_at && m.payment_id).map((m) => m.payment_id!));
  const debit = i.status !== 'paid' ? debitLine(i.debit, day, (c) => money(c, { cents: true })) : null;
  // REQ-1023: a combined invoice lists invoices, is paid by e-Transfer or deposit, and has no HST of its own
  const combined = i.kind === 'combined';
  return (
    <>
      <Back href="/owner/money?tab=invoices">{INVOICE.back}</Back>
      <header className="stack">
        <p className="pt-kicker">{INVOICE.kicker(i.invoice_number)}</p>
        <h1 className="d2">{invoiceTitle(i, monthOf)}</h1>
        <p className="muted">{i.vehicle_name}{i.plate ? INVOICE.plate(i.plate) : ''}{INVOICE.issued(day(i.issued_at ?? i.billing_date))}{i.due_on && !['paid', 'void'].includes(i.status) ? INVOICE.due(day(i.due_on)) : ''}</p>
        {i.status === 'void' && <p className="alert alert--warn" role="status" data-testid="invoice-void"><span className="alert__title">{INVOICE.voidTitle}</span><span>{i.void_reason}{i.replaced_by ? INVOICE.replacedBy(i.replaced_by) : ''}</span></p>}
        {i.replaces && <p className="small muted">{INVOICE.replaces(i.replaces)}</p>}
        {i.combined_into && <p className="pt-note" data-testid="invoice-combined-into"><Link prefetch={false} className="link" href={`/owner/invoices/${i.combined_into}`}>{INVOICE.onCombined(i.combined_into)}</Link></p>}
        <p><a className="link small" href={`/files/owner_invoice/${i.id}`} target="_blank" rel="noreferrer" data-testid="invoice-pdf">{INVOICE.pdf}</a></p>
        <p><span className={`badge ${s.badge}`} data-testid="invoice-status" data-guide="invoice-status">{i.partly_paid ? INVOICE.partlyPaid : s.label}</span></p>
        {debit && <p className="pt-note" data-testid="invoice-debit">{debit}.{i.debit?.attempt?.status === 'scheduled' ? INVOICE.stillPayByCard : ''}</p>}
        {i.debit?.paused && i.status !== 'paid' && <p className="pt-note" data-testid="invoice-debit-paused">{INVOICE.debitPaused}</p>}
      </header>
      <div className="pt-split">
        <div className="stack-lg">
          {i.status === 'paid' ? (
            <section className="ow-status ow-status--paid" data-testid="invoice-paid" aria-labelledby="ow-paid">
              <h2 className="d3" id="ow-paid">{sp.paid ? INVOICE.thanks : INVOICE.paid}</h2>
              {i.paid_by ? <p data-testid="invoice-paid-by">{i.paid_by}. {INVOICE.paidInAll(money(i.total_cents, { cents: true }))}{INVOICE.receipt(i.owner_email)}</p> : <p>{money(i.total_cents, { cents: true })} paid{i.paid_at ? ` on ${day(i.paid_at)}` : ''}{paid ? ` by ${PAY_METHOD_LABEL[paid.method] ?? paid.method}${paid.card_last4 ? ` ending ${paid.card_last4}` : ''}${paid.reference ? `, reference ${paid.reference}` : ''}` : ''}.{INVOICE.receipt(i.owner_email)}</p>}
              {i.kind === 'upfront' && <p className="small muted">{INVOICE.upfrontHeld}</p>}
              <p><Link prefetch={false} className="btn btn--ghost" href="/owner">{INVOICE.backToPortal}</Link></p>
            </section>
          ) : pending ? (
            <section className="ow-status ow-status--pending" data-testid="invoice-pending" aria-labelledby="ow-pending">
              <h2 className="d3" id="ow-pending">{INVOICE.processingTitle}</h2>
              <p>{INVOICE.processing(money(pending.amount_cents, { cents: true }), pending.card_last4)}</p>
            </section>
          ) : i.payable && (!cardOn(card) || combined) ? (
            <PayOffline card={card ? { ...card, e_transfer_email: billing || card.e_transfer_email } : card} reference={i.invoice_number} amount={money(i.balance_cents, { cents: true })} testId="invoice-pay-offline" />
          ) : i.payable ? (
            <section className="pt-card" aria-labelledby="ow-pay">
              <h2 className="d4" id="ow-pay">{INVOICE.pay(money(i.balance_cents, { cents: true }))}</h2>
              {failed && <p className="alert alert--error" role="alert"><span className="alert__title">{INVOICE.lastFailed}</span><span>{failed.decline ?? INVOICE.tryAgain}</span></p>}
              <OwnerPayForm number={i.invoice_number} amountCents={i.balance_cents} />
            </section>
          ) : (
            <section className="pt-card"><h2 className="d4">{INVOICE.nothingTitle}</h2><p>{INVOICE.nothing(s.label.toLowerCase())}</p></section>
          )}
          {combined && i.can_split && <SplitMyInvoice number={i.invoice_number} />}
          {cardOn(card) && !combined && <PayOffline card={card ? { ...card, e_transfer_email: billing || card.e_transfer_email } : card} reference={i.invoice_number} amount={money(i.balance_cents || i.total_cents, { cents: true })} title={INVOICE.offlineInstead} testId="invoice-pay-other" />}
        </div>
        <aside className="pt-split__aside pt-first">
          <section className="pt-card" aria-labelledby="ow-lines"><h2 className="d4" id="ow-lines">{combined ? INVOICE.combinedCovers : INVOICE.covers}</h2>
            {combined ? (
            <dl className="pt-dl pt-dl--money" data-testid="invoice-lines">
              {(i.lines as unknown as CombinedLine[]).map((l) => <div key={l.invoice_number}><dt><Link prefetch={false} className="link" href={`/owner/invoices/${l.invoice_number}`}>{l.invoice_number}</Link>: {l.what}{l.vehicle_name ? <span className="small muted"> · {l.vehicle_name}</span> : null}</dt><dd>{money(l.total_cents, { cents: true })}</dd></div>)}
              <div><dt><b>{INVOICE.total}</b></dt><dd className="pt-total" data-testid="invoice-total">{money(i.total_cents, { cents: true })}</dd></div>
              {i.paid_cents + i.deducted_cents > 0 && i.status !== 'paid' && <div><dt>{INVOICE.paidSoFar}</dt><dd>{money(-(i.paid_cents + i.deducted_cents), { cents: true })}</dd></div>}
              {i.status !== 'paid' && <div><dt><b>{INVOICE.balance}</b></dt><dd className="pt-total">{money(i.balance_cents, { cents: true })}</dd></div>}
            </dl>
            ) : null}
            {combined ? <p className="small muted">{INVOICE.combinedHst}</p> : (
            <dl className="pt-dl pt-dl--money" data-testid="invoice-lines">
              {i.lines.filter((l) => l.kind !== 'late_fee').map((l, k) => <div key={k}><dt>{l.description ?? l.kind.replace(/_/g, ' ')}{l.quantity && Number(l.quantity) !== 1 ? ` (${Number(l.quantity)} x ${money(l.unit_amount_cents ?? 0, { cents: true })})` : ''}{l.hst === false ? INVOICE.noHst : ''}{l.note ? <span className="small muted"> · {l.note}</span> : null}</dt><dd>{money(l.amount_cents, { cents: true })}</dd></div>)}
              <div><dt>{INVOICE.hst(i.company_hst_number)}</dt><dd>{LINE_HST(i.hst_cents) || money(0, { cents: true })}</dd></div>
              {i.late_fee_cents > 0 && <div><dt>{INVOICE.lateFee}</dt><dd>{money(i.late_fee_cents, { cents: true })}</dd></div>}
              <div><dt><b>{INVOICE.total}</b></dt><dd className="pt-total" data-testid="invoice-total">{money(i.total_cents, { cents: true })}</dd></div>
              {i.paid_cents > 0 && i.status !== 'paid' && <div><dt>{INVOICE.paidSoFar}</dt><dd>{money(-i.paid_cents, { cents: true })}</dd></div>}
              {i.status !== 'paid' && <div><dt><b>{INVOICE.balance}</b></dt><dd className="pt-total">{money(i.balance_cents, { cents: true })}</dd></div>}
            </dl>)}
            {i.notes && <p className="small" data-testid="invoice-notes">{i.notes}</p>}
            {i.kind === 'monthly' && i.days_billed && i.days_in_month && i.days_billed < i.days_in_month && <p className="small muted">{INVOICE.prorated(i.days_billed, i.days_in_month)}</p>}
            <p className="small muted">{i.kind === 'upfront' && !home.trackers_available ? INVOICE.trackerLater : ''}{INVOICE.dueMonthly(home.auto_debit.terms.late_fee_rule)}</p>
          </section>
          {i.payments.length > 0 && (
            <section className="pt-card" aria-labelledby="ow-payments"><h2 className="d4" id="ow-payments">{INVOICE.payments}</h2>
              <ul className="ow-rows">{newestFirst(i.payments, 'created_at').map((x) => <li key={x.id}><span>{PAY_METHOD_LABEL[x.method] ?? x.method}{x.card_last4 ? ` ending ${x.card_last4}` : ''}{x.reference ? ` · ${x.reference}` : ''}</span><span className="ow-amount">{money(x.amount_cents, { cents: true })}</span><span className="ow-meta"><span>{reversed.has(x.id) ? INVOICE.reversed : x.status === 'succeeded' ? INVOICE.received : x.status === 'pending' ? INVOICE.pending : INVOICE.failed}</span><span>{day(x.processed_at ?? x.created_at)}</span></span></li>)}</ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
