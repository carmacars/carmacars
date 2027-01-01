import { money } from '@/lib/format';
import { lineCents, totals, type DraftLine } from './model';

// REQ-585 (Dec 19): the invoice as it will look, drawn live beside the builder (the free-invoice-generator layout the owner
// asked for): who it is from, who it is billed to, the number and dates, one row per line in the order set, the totals and
// the note. One component for every invoice builder (partner invoices 0547 and invoices to anyone, REQ-978). The PDF that is
// sent is still drawn on the server from the saved invoice.
export interface PaperProps {
  from: string; billTo: string[]; number?: string | null; dueOn?: string | null; refs?: Array<[string, string]>;
  lines: DraftLine[]; notes?: string; testId?: string; /** REQ-1528: the deposit taken off */ depositCents?: number;
}
export function InvoicePaper({ from, billTo, number, dueOn, refs = [], lines, notes, testId, depositCents = 0 }: PaperProps) {
  const t = totals(lines);
  const who = billTo.map((x) => x.trim()).filter(Boolean);
  return (
    <aside className="inv-paper" aria-label="Invoice preview" data-testid={testId}>
      <div className="inv-paper__head">
        <div><p className="inv-paper__lbl">From</p><p className="inv-paper__name">{from}</p></div>
        <div className="inv-paper__meta">
          <p className="inv-paper__title">Invoice</p>
          <p>{number || 'Number given when sent'}</p>
          <p>{dueOn ? `Due ${dueOn}` : 'Due date set when sent'}</p>
        </div>
      </div>
      <div className="inv-paper__to">
        <p className="inv-paper__lbl">Bill to</p>
        {who.length ? who.map((x, i) => <p key={i} className={i === 0 ? 'inv-paper__name' : undefined}>{x}</p>) : <p className="muted">Who it is for</p>}
        {refs.filter(([, v]) => v.trim()).map(([k, v]) => <p key={k} className="muted">{k}: {v}</p>)}
      </div>
      <table className="inv-paper__lines">
        <thead><tr><th scope="col">Description</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Amount</th></tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const c = lineCents(l);
            return (<tr key={i}><td>{l.description || <span className="muted">Description</span>}{l.percent.trim() ? <span className="muted"> ({l.percent}%)</span> : null}{l.hst ? <span className="muted"> + HST</span> : null}</td>
              <td className="num">{l.percent.trim() ? '' : l.quantity || '1'}</td><td className="num">{money(c.amount, { cents: true })}</td></tr>);
          })}
        </tbody>
      </table>
      <dl className="inv-paper__totals">
        <div><dt>Before HST</dt><dd>{money(t.subtotal, { cents: true })}</dd></div>
        <div><dt>HST</dt><dd>{money(t.hst, { cents: true })}</dd></div>
        <div className="inv-paper__total"><dt>Total</dt><dd>{money(t.total, { cents: true })}</dd></div>
        {depositCents > 0 && <><div><dt>Deposit taken off</dt><dd>-{money(depositCents, { cents: true })}</dd></div>
          <div className="inv-paper__total"><dt>Left to pay</dt><dd>{money(Math.max(0, t.total - depositCents), { cents: true })}</dd></div></>}
      </dl>
      {notes?.trim() ? <p className="inv-paper__note">{notes}</p> : null}
    </aside>
  );
}
