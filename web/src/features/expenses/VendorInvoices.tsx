import Link from '@/components/Link';
import { Act, type Field } from '@/features/admin/Act';
import { $, Table, d } from '@/features/admin/ui';

// REQ-1018 (6520): vendor invoices CarmaCars paid, sent in by the connector, the WhatsApp bot or the receipt capture. Those with
// no single car (or no amount) wait here: File puts them on the car, as a company expense, and charges a program owner on the
// car's draft "Car costs" owner invoice with the markup. The owner never sees the vendor's invoice. Admin, Finance and Fleet.
export type VendorInvoiceRow = {
  id: string; status: 'review' | 'filed' | 'discarded'; source: string; vendor: string | null; invoice_number: string | null; invoice_on: string; amount_cents: number | null; hst_cents: number;
  category: string | null; category_label: string | null; description: string | null; vehicle_id: string | null; vehicle_name: string | null; plate: string | null; matched_by: string | null;
  candidates: Array<{ vehicle_id: string; vehicle_name: string; plate: string | null }>; owner_name: string | null; charge_owner: boolean; markup_bps: number | null; charge_cents: number | null;
  charge_hst_cents: number | null; owner_invoice_id: string | null; owner_invoice_number: string | null; owner_invoice_status: string | null; note: string | null; document_id: string | null; by: string | null; created_at: string;
};
export type VendorCtx = { cars: Array<{ id: string; name: string; plate: string | null }>; categories: Array<{ code: string; label: string }> };
const SOURCE: Record<string, string> = { connector: 'Claude', whatsapp: 'WhatsApp', capture: 'Receipt', admin: 'Admin' };

export function VendorInvoices({ review, filed, ctx, base }: { review: VendorInvoiceRow[]; filed: VendorInvoiceRow[]; ctx: VendorCtx | null; base: '/admin' | '/staff' }) {
  const refresh = [`${base}/expenses`];
  const sortFields = (r: VendorInvoiceRow): Field[] => [
    { name: 'vehicle_id', label: 'Car', type: 'select', required: true, value: r.vehicle_id ?? r.candidates[0]?.vehicle_id ?? '',
      options: (ctx?.cars ?? []).map((c) => [c.id, `${c.name}${c.plate ? ` ${c.plate}` : ''}`]) },
    { name: 'amount_cents', label: 'Amount before HST', type: 'money', required: true, value: r.amount_cents ?? '' },
    { name: 'hst_cents', label: 'HST', type: 'money', value: r.hst_cents },
    { name: 'category', label: 'Category', type: 'select', required: true, value: r.category ?? 'other', options: (ctx?.categories ?? []).map((c) => [c.code, c.label]) },
    { name: 'description', label: 'What was done (the owner reads this)', value: r.description ?? '' },
    { name: 'charge_owner', label: 'Charge the owner', type: 'bool', value: r.status === 'filed' ? r.charge_owner : true, hint: 'A program owner\'s car only. Partner and company cars are never charged.' },
    { name: 'markup_bps', label: 'Markup (empty: the setting)', type: 'percent', value: r.markup_bps ?? '' }];
  const act = (r: VendorInvoiceRow) => (<div className="row">
    {r.document_id && <a className="link" href={`${base}/documents/${r.document_id}`} target="_blank" rel="noopener">Invoice</a>}
    <Act ops action="vendor_invoice_sort" payload={{ id: r.id }} label={r.status === 'filed' ? 'Move' : 'File'} variant={r.status === 'filed' ? 'quiet' : 'primary'} fields={sortFields(r)}
      refresh={refresh} done="Filed." disabled={r.owner_invoice_status !== null && r.owner_invoice_status !== 'draft' && r.owner_invoice_status !== 'void'}
      disabledWhy="The owner was already invoiced: void that invoice first" testId={`vendor-invoice-file-${r.id}`} />
    <Act ops action="vendor_invoice_sort" payload={{ id: r.id, discard: true }} label="Set aside" variant="quiet" fields={[{ name: 'reason', label: 'Why (sent twice, not ours, ...)', required: true }]}
      refresh={refresh} done="Set aside." testId={`vendor-invoice-discard-${r.id}`} />
  </div>);
  const car = (r: VendorInvoiceRow) => r.vehicle_name ? `${r.vehicle_name}${r.plate ? ` ${r.plate}` : ''}` : r.candidates.length ? `Likely: ${r.candidates.map((c) => c.vehicle_name + (c.plate ? ` ${c.plate}` : '')).join(', ')}` : 'No car found';
  return (
    <section className="pt-card ad-card stack" aria-labelledby="vi-h" id="vendor-invoices" data-testid="vendor-invoices">
      <h2 className="d4" id="vi-h">Vendor invoices to sort ({review.length})</h2>
      <p className="small muted">Invoices we paid, sent by Claude through the connector, by WhatsApp to the CarmaCars number, or logged as &quot;the owner pays&quot;. Each one is a company expense on its car; a program owner is charged on the car&apos;s draft &quot;Car costs&quot; owner invoice with the markup. Owners never see the vendor&apos;s invoice and nothing is sent until an Admin issues the draft.</p>
      {review.length > 0 && <Table<VendorInvoiceRow> testId="vendor-invoices-review" rows={review} cols={[
        { key: 'invoice_on', label: 'Date', render: (r) => d(r.invoice_on) },
        { key: 'vendor', label: 'Vendor', className: 'wrap', render: (r) => [r.vendor, r.invoice_number].filter(Boolean).join(' ') || SOURCE[r.source] },
        { key: 'amount_cents', label: 'Paid', num: true, render: (r) => (r.amount_cents === null ? 'Missing' : $(r.amount_cents + r.hst_cents)) },
        { key: 'vehicle_name', label: 'Car', className: 'wrap', render: car },
        { key: 'id', label: '', render: act }]} />}
      {filed.length > 0 && <details><summary className="small">Filed lately ({filed.length})</summary>
        <Table<VendorInvoiceRow> testId="vendor-invoices-filed" rows={filed} cols={[
          { key: 'invoice_on', label: 'Date', render: (r) => d(r.invoice_on) },
          { key: 'vendor', label: 'Vendor', className: 'wrap', render: (r) => [r.vendor, r.invoice_number].filter(Boolean).join(' ') || SOURCE[r.source] },
          { key: 'vehicle_name', label: 'Car', className: 'wrap', render: car },
          { key: 'amount_cents', label: 'Paid', num: true, render: (r) => $((r.amount_cents ?? 0) + r.hst_cents) },
          { key: 'charge_cents', label: 'Owner charge', className: 'wrap', render: (r) => (r.charge_owner
            ? <>{$(r.charge_cents)} + HST {$(r.charge_hst_cents)} ({(r.markup_bps ?? 0) / 100}%){r.owner_invoice_id && base === '/admin' ? <> on <Link prefetch={false} className="link" href={`/admin/invoices/${r.owner_invoice_number}`}>{r.owner_invoice_number}</Link></> : r.owner_invoice_number ? ` on ${r.owner_invoice_number}` : ''}</>
            : r.note ?? 'None') },
          { key: 'id', label: '', render: act }]} />
      </details>}
    </section>);
}
