import Link from '@/components/Link';
import { Act, type Field } from '@/features/admin/Act';
import { Badge, Card, Table, Tiles, d } from '@/features/admin/ui';
import { More } from '@/features/portal/Chrome';
import { ANSWERS, PLATFORMS, answerLabel, choose, platformLabel, bestText, priceText, type Board, type Item, type Quote, type QuoteEmail, type Supplier } from './quote';

// REQ-1340 (7555): Admin > Money > Company > Supplier quotes. Each product with every supplier's quote side by side. The products
// we asked for with no price come first. The best price is the lowest confirmed EXW
// one in its currency whose MOQ is not above what we want (the database marks it).
const BASE = '/admin/supplier-quotes';
const refresh = [BASE];
const gap = (q: Quote, k: string) => <span className="muted">{q.gaps[k] === 'no answer' ? 'No answer' : 'Not asked'}</span>;
const cap = (s: string) => s.toUpperCase();

const Out = ({ href, name }: { href: string | null; name: string }) => (href ? <> <a className="link" href={href} target="_blank" rel="noopener noreferrer">Open<span className="vh"> {name}</span></a></> : null);

const itemFields = (i?: Item, requested = true): Field[] => [
  { name: 'title', label: 'Product', required: true, value: i?.title }, { name: 'quantity', label: 'How many we want', type: 'number', min: 1, value: i?.quantity }, { name: 'spec', label: 'What it must be', type: 'textarea', value: i?.spec },
  { name: 'requested', label: 'We asked for this product', type: 'bool', value: i?.requested ?? requested }, ...(i ? [{ name: 'closed', label: 'Bought or dropped', type: 'bool', value: i.closed } as Field] : [])];
export const AddItem = () => <Act action="sourcing_item_save" label="Add a product" fields={itemFields()} refresh={refresh} done="Added." testId="item-add" />;
const EditItem = ({ i }: { i: Item }) => <Act action="sourcing_item_save" payload={{ id: i.id }} label="Edit" title={i.title} submitLabel="Save" variant="quiet" fields={itemFields(i)} refresh={refresh} done="Saved." testId={`item-edit-${i.id}`} />;
const AddQuote = ({ i }: { i: Item }) => <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${BASE}?tab=add&item=${i.id}`}>Add a quote<span className="vh"> for {i.title}</span></Link>;

function Quotes({ i }: { i: Item }) {
  return (
    <Table<Quote & Record<string, unknown>> order="the lowest confirmed price first" testId={`quotes-${i.id}`} caption={`Quotes for ${i.title}`} rows={i.quotes as Array<Quote & Record<string, unknown>>} cols={[
      { key: 'supplier', label: 'Supplier', className: 'wrap', render: (q) => <><b>{q.supplier}</b> <span className="muted">{platformLabel(q.platform)}</span><Out href={q.link ?? q.supplier_url} name={q.supplier} /></> },
      { key: 'unit_price', label: 'Unit price', className: 'wrap', render: (q) => (q.unit_price === null ? gap(q, 'unit_price') : <><b>{priceText(q)}</b> {q.price_terms === null ? <span className="muted">EXW {q.gaps.price_terms}</span> : q.price_terms === 'exw' ? 'EXW' : <span className="muted">{q.price_terms === 'other' ? 'Other terms' : cap(q.price_terms)}, not EXW</span>}{' '}
        {q.best ? <Badge s="confirmed">{bestText(q, i.quantity)}</Badge> : null}{q.verified ? null : <Badge s="open">Unverified</Badge>}</>) },
      { key: 'moq', label: 'MOQ', render: (q) => q.moq?.toLocaleString('en-CA') ?? gap(q, 'moq') },
      { key: 'shipping', label: 'Shipping', className: 'wrap', render: (q) => q.shipping ?? gap(q, 'shipping') },
      { key: 'lead_time', label: 'Lead time', className: 'wrap', render: (q) => q.lead_time ?? gap(q, 'lead_time') },
      { key: 'samples', label: 'Samples', className: 'wrap', render: (q) => q.samples ?? gap(q, 'samples') },
      { key: 'alipay', label: 'Payment', className: 'wrap', render: (q) => <>Alipay: {answerLabel(q.alipay).toLowerCase()}<br />Card: {answerLabel(q.credit_card).toLowerCase()}{q.other_payment && <><br />{q.other_payment}</>}</> },
      { key: 'id', label: '', render: (q) => <div className="row">
        {q.document_id && <a className="link" href={`/admin/documents/${q.document_id}`} target="_blank" rel="noopener">File</a>}
        {!q.verified && q.unit_price !== null && <Act action="supplier_quote_confirm" payload={{ id: q.id, unit_price: q.unit_price, currency: q.currency, price_terms: q.price_terms }} label="Confirm" submitLabel="The price is right"
          confirm={`${q.supplier}: ${priceText(q)}${q.price_terms ? ` ${cap(q.price_terms)}` : ''} for ${i.title}. Check it against the supplier's message first.`} refresh={refresh} done="Confirmed." testId={`quote-confirm-${q.id}`} />}
        <Link prefetch={false} className="btn btn--quiet btn--sm" href={`${BASE}?tab=add&quote=${q.id}`}>Edit</Link>
        <Act action="supplier_quote_discard" payload={{ id: q.id }} label="Set aside" variant="quiet" fields={[{ name: 'reason', label: 'Why', required: true }]} refresh={refresh} done="Set aside." testId={`quote-discard-${q.id}`} /></div> }]} />);
}
const ItemCard = ({ i }: { i: Item }) => (
  <Card title={i.title} testId={`item-${i.id}`} aside={<div className="row">{i.quantity ? <span className="small muted">{i.quantity.toLocaleString('en-CA')} wanted</span> : null}<AddQuote i={i} /><EditItem i={i} /></div>}>
    {i.quotes.length ? <Quotes i={i} /> : <p className="adm-empty">No quote yet.</p>}
  </Card>);

/** The products we asked for: the gaps first, then each compared. */
export function QuoteCompare({ b }: { b: Board }) {
  const asked = b.items.filter((i) => i.requested), open = asked.filter((i) => !i.closed);
  const gaps = open.filter((i) => i.needs_quote), have = open.filter((i) => !i.needs_quote), closed = asked.filter((i) => i.closed);
  const unpaid = b.suppliers.filter((s) => s.alipay === 'not_asked' || s.credit_card === 'not_asked');
  return (<>
    <Tiles items={[{ k: 'Products we asked for', v: open.length }, { k: 'No quote yet', v: gaps.length, warn: gaps.length > 0 },
      { k: 'Prices to confirm', v: b.items.flatMap((i) => i.quotes).filter((q) => q.unit_price !== null && !q.verified).length }, { k: 'Suppliers to ask how to pay', v: unpaid.length, href: `${BASE}?tab=suppliers` }]} />
    {gaps.length > 0 && <Card title={`No quote yet (${gaps.length})`} tone="warn" testId="quote-gaps">
      <Table<Item & Record<string, unknown>> order="by product name" testId="quote-gaps-list" caption="Products with no quote" rows={gaps as Array<Item & Record<string, unknown>>} cols={[
        { key: 'title', label: 'Product', className: 'wrap', render: (i) => <b>{i.title}</b> }, { key: 'quantity', label: 'Wanted', render: (i) => i.quantity?.toLocaleString('en-CA') ?? <span className="muted">Not set</span> },
        { key: 'quotes', label: 'Suppliers asked', className: 'wrap', render: (i) => (i.quotes.length ? <>{i.quotes.map((q, n) => <span key={q.id}>{n > 0 && ', '}<Link prefetch={false} className="link" href={`${BASE}?tab=add&quote=${q.id}`}>{q.supplier}</Link></span>)}</> : 'None') },
        { key: 'id', label: '', render: (i) => <div className="row"><AddQuote i={i} /><EditItem i={i} /></div> }]} />
    </Card>}
    {have.map((i) => <ItemCard key={i.id} i={i} />)}
    {!open.length && <p className="adm-empty">No product yet. Add the first one.</p>}
    {closed.length > 0 && <More summary={`Bought or dropped (${closed.length})`}>{closed.map((i) => <ItemCard key={i.id} i={i} />)}</More>}
  </>);
}

/** What suppliers offered without being asked, apart. */
export function Offered({ b }: { b: Board }) {
  const rows = b.items.filter((i) => !i.requested);
  return rows.length ? <>{rows.map((i) => <ItemCard key={i.id} i={i} />)}</> : <p className="adm-empty">No quote we did not ask for.</p>;
}

const supplierFields = (s?: Supplier): Field[] => [
  { name: 'name', label: 'Supplier', required: true, value: s?.name }, { name: 'platform', label: 'Platform', type: 'select', required: true, options: choose(s?.platform, PLATFORMS), value: s?.platform ?? '' },
  { name: 'alipay', label: 'Takes Alipay', type: 'select', required: true, options: ANSWERS, value: s?.alipay ?? 'not_asked' }, { name: 'credit_card', label: 'Takes a credit card', type: 'select', required: true, options: ANSWERS, value: s?.credit_card ?? 'not_asked' },
  { name: 'other_payment', label: 'Other payment methods', value: s?.other_payment }, { name: 'url', label: 'Link', value: s?.url, placeholder: 'https://' },
  { name: 'contact_name', label: 'Contact', value: s?.contact_name }, { name: 'contact_email', label: 'Email', type: 'email', value: s?.contact_email }, { name: 'contact_phone', label: 'Phone', type: 'tel', value: s?.contact_phone },
  { name: 'next_action', label: 'Next step', value: s?.next_action }, { name: 'next_action_on', label: 'On', type: 'date', value: s?.next_action_on }, { name: 'notes', label: 'Notes', type: 'textarea', value: s?.notes }];
export function Suppliers({ b }: { b: Board }) {
  return (<>
    <div className="row"><Act action="supplier_save" label="Add a supplier" fields={supplierFields()} refresh={refresh} done="Added." testId="supplier-add" /></div>
    <Table<Supplier & Record<string, unknown>> order="by supplier name" testId="suppliers" caption="Suppliers" empty="No supplier yet." rows={b.suppliers as Array<Supplier & Record<string, unknown>>} cols={[
      { key: 'name', label: 'Supplier', className: 'wrap', render: (s) => <><b>{s.name}</b><Out href={s.url} name={s.name} /></> },
      { key: 'platform', label: 'Platform', render: (s) => platformLabel(s.platform) }, { key: 'alipay', label: 'Alipay', render: (s) => answerLabel(s.alipay) }, { key: 'credit_card', label: 'Card', render: (s) => answerLabel(s.credit_card) },
      { key: 'other_payment', label: 'Other', className: 'wrap', render: (s) => s.other_payment ?? <span className="muted">Not set</span> }, { key: 'quotes', label: 'Quotes', num: true },
      { key: 'next_action', label: 'Next step', className: 'wrap', render: (s) => (s.next_action ? `${s.next_action}${s.next_action_on ? `, ${d(s.next_action_on)}` : ''}` : <span className="muted">Not set</span>) },
      { key: 'id', label: '', render: (s) => <Act action="supplier_save" payload={{ id: s.id }} label="Edit" title={s.name} submitLabel="Save" variant="quiet" fields={supplierFields(s)} refresh={refresh} done="Saved." testId={`supplier-edit-${s.id}`} /> }]} />
  </>);
}

/** Emails on file that read like a quote: each opens in the form, read. */
export function QuoteEmails({ rows }: { rows: QuoteEmail[] }) {
  if (!rows.length) return null;
  return (
    <More summary={`Emailed quotes (${rows.length})`} testId="quote-emails">
      <Table<QuoteEmail & Record<string, unknown>> list="supplier-quote-emails" caption="Emailed quotes" rows={rows as Array<QuoteEmail & Record<string, unknown>>} cols={[
        { key: 'received_at', label: 'Received', render: (e) => d(e.received_at) }, { key: 'from', label: 'From', className: 'wrap' }, { key: 'subject', label: 'Subject', className: 'wrap', render: (e) => e.subject ?? 'No subject' },
        { key: 'quotes', label: 'Quotes', num: true }, { key: 'id', label: '', render: (e) => <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${BASE}?tab=add&email=${e.id}`}>Read it</Link> }]} />
    </More>);
}
