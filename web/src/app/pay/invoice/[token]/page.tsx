import '@/styles/portal.css';
import '@/styles/ui-kit.css';
import { pageMeta } from '@/features/seo/meta';
import { endSentence, money } from '@/lib/format';
import { longDate } from '@/lib/dates';
import { invoiceByToken } from '@/server/general-invoice';
import { cardPaymentsOn } from '@/server/card-provider';
import { InvoicePayForm } from '@/features/finance/InvoicePayForm';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Pay your invoice', path: '/pay/invoice', noindex: true, description: 'Pay a CarmaCars invoice by card, e-Transfer or cheque.' });

// REQ-978 (the co-owner doc 2 edits 25 and 28): an invoice to anyone, by the private link in its email or text: what it is for,
// the PDF, and Pay by card (Airwallex) while card payments are on; e-Transfer and cheque details always. No account needed:
// the link is the key. A draft, a void invoice or a partner invoice answers "not open".
const $ = (c: number) => money(c, { cents: true });
export default async function InvoicePay({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const inv = await invoiceByToken(token).catch(() => null);
  if (!inv) return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="invoice-closed">
      <h1 className="d2">This invoice is not open</h1><p>The link may be old, or the invoice was replaced. Reply to the invoice email and we will help.</p>
    </div></div>);
  const off = inv.deposit_cents ?? 0;   // REQ-1528
  const card = inv.balance_cents > 0 && inv.cards_on && await cardPaymentsOn();
  return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="invoice-pay">
      <header className="stack">
        <p className="pt-kicker">Invoice {inv.invoice_number}</p>
        <h1 className="d2">{inv.balance_cents > 0 ? `${$(inv.balance_cents)} due` : 'Paid, thank you'}</h1>
        <p className="muted">For {inv.to_name}{inv.due_on ? `. Due ${longDate(inv.due_on)}` : ''}.</p>
      </header>
      {sp.paid === '1' && <p className="alert alert--ok" role="status"><span>Payment received. Thank you.</span></p>}
      <section className="pt-card stack">
        <ul className="stack">{inv.lines.map((l, i) => <li key={i} className="row" style={{ justifyContent: 'space-between' }}><span>{l.description}{Number(l.quantity) !== 1 ? ` x ${l.quantity}` : ''}</span><span>{$(l.amount_cents)}</span></li>)}</ul>
        <p className="small">Before HST {$(inv.subtotal_cents)} · HST {$(inv.hst_cents)} · <b>Total {$(inv.total_cents)}</b>{off > 0 ? ` · your deposit -${$(off)}` : ''}{inv.paid_cents > off ? ` · received ${$(inv.paid_cents - off)}` : ''}{off > 0 && inv.balance_cents > 0 && <> · <b>Left to pay {$(inv.balance_cents)}</b></>}</p>
        { }
        <p><a className="link" href={`/api/partner-invoice/${token}`} target="_blank" rel="noreferrer">Open the invoice (PDF)</a></p>
      </section>
      {card && <InvoicePayForm number={inv.invoice_number} token={token} amountCents={inv.balance_cents} />}
      {inv.balance_cents > 0 && <section className="pt-card stack small" data-testid="invoice-other-ways">
        <p>{card ? 'Or pay' : 'Pay'} by Interac e-Transfer{inv.company?.etransfer ? ` to ${inv.company.etransfer}` : ''}, or by cheque payable to {endSentence(inv.company?.payee ?? '18122211 Canada Inc.')} Please quote invoice {inv.invoice_number}.</p>
      </section>}
    </div></div>);
}
