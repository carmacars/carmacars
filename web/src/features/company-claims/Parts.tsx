import Link from '@/components/Link';
import { door } from '@/server/door';
import { Act, type Field } from '@/features/admin/Act';
import { $, Card, Table, d } from '@/features/admin/ui';
import { CopyText } from '@/features/ads/CopyText';
import { partLinks, supplierMessage, type PartCar } from './part-links';

// REQ-212 (7542): the part finder of a claim. The parts the car needs, where to look for each, the quotes found (cheapest
// first) and the one chosen. Admin, Finance and Fleet; only an Admin marks a part ordered. It never orders or pays.
type Quote = { id: string; supplier: string; condition: string; price_cents: number; shipping_cents: number; total_cents: number; days: number | null; url: string | null; note: string | null; chosen: boolean };
type Part = { id: string; name: string; part_number: string | null; quantity: number; note: string | null; status: string; quotes: Quote[] };
type One = { claim: string; car: PartCar; may_order: boolean; parts: Part[] };
type Row = { claim: string; kind: string; on_date: string; vehicle_id: string | null; vehicle_name: string | null; parts: number; to_find: number; chosen_cents: number };
type Aal = 'aal1' | 'aal2' | null;

const CONDITIONS: Array<[string, string]> = [['new_original', 'New, original'], ['new_aftermarket', 'New, aftermarket'], ['used', 'Used'], ['rebuilt', 'Rebuilt']];
const STATUS: Record<string, string> = { to_find: 'To find', chosen: 'Quote chosen', ordered: 'Ordered', received: 'Received', not_needed: 'Not needed' };
const QUOTE: Field[] = [
  { name: 'supplier', label: 'Supplier', required: true }, { name: 'condition', label: 'Condition', type: 'select', options: CONDITIONS, required: true, value: 'new_aftermarket' },
  { name: 'price_cents', label: 'Price for one', type: 'money', required: true, hint: 'In Canadian dollars' }, { name: 'shipping_cents', label: 'Shipping for all of them', type: 'money' },
  { name: 'days', label: 'Days to arrive', type: 'number', min: 0, max: 365 }, { name: 'url', label: 'Link', placeholder: 'https://' }, { name: 'note', label: 'Note', wide: true }];

export async function PartsCard({ userId, aal, claim, refresh }: { userId: string; aal?: Aal; claim: string; refresh: string }) {
  const { car, parts, may_order } = await door<One>(userId, 'ops_read', 'claim_parts', { claim }, aal);
  const open = parts.filter((p) => p.status === 'to_find');
  const chosen = parts.filter((p) => p.status !== 'not_needed').flatMap((p) => p.quotes.filter((q) => q.chosen));
  const act = { action: 'claim_part', ops: true, refresh: [refresh] };
  return (
    <Card title={`Parts for claim ${claim}`} testId="claim-parts" aside={<Act {...act} payload={{ op: 'add', claim }} label="Add parts" variant="primary" done="Added." testId="part-add"
      fields={[{ name: 'names', label: 'Parts, one on each line', type: 'textarea', required: true, placeholder: 'Front bumper cover\nLeft headlight' }]} />}>
      {parts.length === 0 && <p className="muted">List the parts the car needs. You then get searches for each one and can compare the quotes.</p>}
      {chosen.length > 0 && <p data-testid="parts-total">Chosen quotes come to <b>{$(chosen.reduce((n, q) => n + q.total_cents, 0))}</b> before tax. {may_order ? 'Mark a part ordered after you buy it.' : 'An Admin approves each order.'}</p>}
      {parts.map((p) => (
        <section key={p.id} className="stack mt-h" data-testid="claim-part">
          <h3 className="d5">{p.quantity > 1 ? `${p.quantity} x ` : ''}{p.name}: {STATUS[p.status] ?? p.status}</h3>
          {(p.part_number || p.note) && <p className="small muted">{[p.part_number ? `Part number ${p.part_number}` : null, p.note].filter(Boolean).join(' · ')}</p>}
          {p.status === 'to_find' && <p className="small">Search: {partLinks(car, p).map(([name, href], i) => <span key={name}>{i ? ' · ' : ''}<a className="link" href={href} target="_blank" rel="noopener noreferrer">{name}</a></span>)}</p>}
          {p.quotes.length > 0 && <Table<Quote> rows={p.quotes} order="the lowest total first" cols={[
            { key: 'supplier', label: 'Supplier', render: (q) => <>{q.url ? <a className="link" href={q.url} target="_blank" rel="noopener noreferrer">{q.supplier}</a> : q.supplier}{q.note ? <span className="small muted"> {q.note}</span> : null}</> },
            { key: 'condition', label: 'Condition', render: (q) => CONDITIONS.find(([v]) => v === q.condition)?.[1] ?? q.condition },
            { key: 'total_cents', label: 'Total', num: true, render: (q) => $(q.total_cents) }, { key: 'days', label: 'Days', num: true, render: (q) => (q.days == null ? '' : String(q.days)) },
            { key: 'chosen', label: '', render: (q) => (q.chosen ? <b>Chosen</b> : ['ordered', 'received'].includes(p.status) ? '' : <span className="row">
              <Act {...act} payload={{ op: 'choose', quote: q.id }} label="Choose" done="Chosen." testId="quote-choose" /><Act {...act} payload={{ op: 'drop_quote', quote: q.id }} label="Remove" variant="quiet" confirm="Remove this quote?" done="Removed." /></span>) }]} />}
          <div className="row">
            {['to_find', 'chosen'].includes(p.status) && <Act {...act} payload={{ op: 'quote', part: p.id }} fields={QUOTE} label="Add a quote" title={`Quote for ${p.name}`} done="Quote added." testId="quote-add" />}
            {p.status === 'chosen' && may_order && <Act {...act} payload={{ op: 'status', part: p.id, status: 'ordered' }} label="Mark ordered" confirm="Use this after you buy the part. It does not order or pay for anything." done="Marked ordered." testId="part-ordered" />}
            {p.status === 'ordered' && <Act {...act} payload={{ op: 'status', part: p.id, status: 'received' }} label="Mark received" done="Marked received." />}
            {['to_find', 'chosen'].includes(p.status) && <Act {...act} payload={{ op: 'status', part: p.id, status: 'not_needed' }} label="Not needed" variant="quiet" done="Marked not needed." />}
            {(['chosen', 'not_needed'].includes(p.status) || (may_order && ['ordered', 'received'].includes(p.status))) && <Act {...act} payload={{ op: 'status', part: p.id, status: 'to_find' }} label="Look again" variant="quiet" confirm="The part goes back to To find and no quote is chosen." done="Back to To find." />}
            {!['ordered', 'received'].includes(p.status) && <Act {...act} payload={{ op: 'edit', part: p.id }} label="Edit" variant="quiet" title={`Edit ${p.name}`} done="Saved." fields={[{ name: 'name', label: 'Part', required: true, value: p.name }, { name: 'part_number', label: 'Part number', value: p.part_number },
              { name: 'quantity', label: 'Quantity', type: 'number', min: 1, max: 50, required: true, value: p.quantity }, { name: 'note', label: 'Note', value: p.note, wide: true }]} />}
          </div>
        </section>))}
      {open.length > 0 && <div className="mt-h"><CopyText label="Message to a supplier" value={supplierMessage(car, open)} rows={Math.min(14, open.length + 5)} testId="parts-message" /></div>}
    </Card>);
}

/** Every open claim, company or insurance, with its parts still to find first. */
export async function PartsList({ userId, aal, base }: { userId: string; aal?: Aal; base: string }) {
  const { rows } = await door<{ rows: Row[] }>(userId, 'ops_read', 'claim_parts', {}, aal);
  return (
    <Card title="Parts for every car in a claim" testId="claim-parts-list"><Table<Row> order="the most parts to find first" rows={rows} empty="No open claims." cols={[
      { key: 'claim', label: 'Claim', render: (r) => <Link prefetch={false} className="link" href={r.kind === 'company' ? `${base}?claim=${r.claim}` : `${base}?parts=${r.claim}`}>{r.claim}</Link> },
      { key: 'vehicle_name', label: 'Car' }, { key: 'on_date', label: 'Date', render: (r) => d(r.on_date) },
      { key: 'to_find', label: 'Parts', render: (r) => (r.parts ? `${r.to_find} of ${r.parts} to find` : 'None listed yet') },
      { key: 'chosen_cents', label: 'Chosen quotes', num: true, render: (r) => $(r.chosen_cents) }]} /></Card>);
}
