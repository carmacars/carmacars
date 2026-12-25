import { Act, type Field } from '@/features/admin/Act';
import { Badge, Card, Table } from '@/features/admin/ui';

// Admin > Marketing > Page costs (REQ-678, migration 5971): the oil, tire and rim prices a car page shows beside the jobs
// we recorded ourselves. Every entry carries its source and date; the page prints both.
export type CostRow = { id: string; kind: string; make: string; model: string; year_from: number | null; year_to: number | null; label: string; amount_cents: number; source_name: string; source_url: string | null; dated_on: string; is_active: boolean };
const KINDS: Array<[string, string]> = [['oil', 'Oil change'], ['tires', 'Tires (a set)'], ['rims', 'Rims']];
const NEW: Field[] = [
  { name: 'kind', label: 'Item', type: 'select', options: KINDS, required: true }, { name: 'make', label: 'Make', required: true }, { name: 'model', label: 'Model', required: true },
  { name: 'year_from', label: 'From model year', type: 'number' }, { name: 'year_to', label: 'To model year', type: 'number' },
  { name: 'label', label: 'What the price is for', required: true, placeholder: 'Synthetic oil change, 5 L' }, { name: 'amount', label: 'Price before HST ($)', type: 'number', required: true },
  { name: 'source_name', label: 'Source (the shop or invoice)', required: true }, { name: 'source_url', label: 'Source page (https)' }, { name: 'dated_on', label: 'Price date', type: 'date', required: true }
];
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
export function CostsAdmin({ rows, refresh }: { rows: CostRow[]; refresh: string[] }) {
  return (
    <Card title="Page costs" testId="costs-admin">
      <p className="small muted">Recorded maintenance jobs (oil, tires, rims) already show on the car pages as &quot;what it cost CarmaCars&quot;. Add a shop&apos;s price here and the page shows it with its source and date. Leave the model years empty for every year.</p>
      <Act action="seo_cost_save" label="Add a price" variant="primary" fields={NEW} refresh={refresh} />
      <Table<CostRow> order="cost table by kind and make" testId="costs-list" rows={rows} rowKey={(r) => r.id} empty="No prices entered yet."
        cols={[{ key: 'kind', label: 'Item', render: (r) => r.label }, { key: 'make', label: 'Car', render: (r) => `${r.make} ${r.model}${r.year_from || r.year_to ? ` ${r.year_from ?? ''}-${r.year_to ?? ''}` : ''}` },
          { key: 'amount_cents', label: 'Price', render: (r) => money(r.amount_cents) }, { key: 'source_name', label: 'Source, date', render: (r) => `${r.source_name}, ${r.dated_on}` },
          { key: 'is_active', label: 'Page', render: (r) => <Badge s={r.is_active ? 'published' : 'hidden'} /> },
          { key: 'act', label: 'Actions', render: (r) => <Act action="seo_cost_save" payload={{ id: r.id }} label="Edit" refresh={refresh}
            fields={[{ name: 'amount', label: 'Price before HST ($)', type: 'number', value: r.amount_cents / 100 }, { name: 'dated_on', label: 'Price date', type: 'date', value: r.dated_on },
              { name: 'source_name', label: 'Source', value: r.source_name }, { name: 'source_url', label: 'Source page (https)', value: r.source_url }, { name: 'is_active', label: 'Shown on pages', type: 'bool', value: r.is_active }]} /> }]} />
    </Card>
  );
}

// Car figures no feed carries (REQ-678, migration 5974): 0 to 60 mph, oil grade and capacity, generation, each with the manual page or test it comes from.
export type SpecRow = { id: number; make: string; model: string; year: number; field: string; value: string; source: string; source_url: string; fetched_at: string };
const FIELDS: Array<[string, string]> = [['zero_60_mph', '0 to 60 mph (seconds)'], ['oil_grade', 'Oil grade'], ['oil_capacity_l', 'Oil capacity with filter (litres)'], ['generation', 'Generation']];
const LABEL = Object.fromEntries(FIELDS);
const SPEC_NEW: Field[] = [
  { name: 'make', label: 'Make', required: true }, { name: 'model', label: 'Model', required: true }, { name: 'year', label: 'Model year', type: 'number', required: true },
  { name: 'field', label: 'Figure', type: 'select', options: FIELDS, required: true }, { name: 'value', label: 'Value', required: true, placeholder: '0W-20' },
  { name: 'source', label: 'Source', type: 'select', options: [['oem', 'The manufacturer (owner manual or site)'], ['open_dataset', 'An open dataset']], required: true },
  { name: 'source_url', label: 'Page the value comes from (https)', required: true }
];
export function SpecsAdmin({ rows, refresh }: { rows: SpecRow[]; refresh: string[] }) {
  return (
    <Card title="Car figures" testId="specs-admin">
      <p className="small muted">Enter a figure only from the manufacturer&apos;s owner manual or site (or an open dataset), and paste the page it is on. The car page shows the value and the link. A later entry for the same car, year and figure replaces the earlier one.</p>
      <Act action="vehicle_spec_save" label="Add a figure" variant="primary" fields={SPEC_NEW} refresh={refresh} />
      <Table<SpecRow> order="settings: car facts by make" testId="specs-list" rows={rows} rowKey={(r) => String(r.id)} empty="No figures entered yet."
        cols={[{ key: 'make', label: 'Car', render: (r) => `${r.year} ${r.make} ${r.model}` }, { key: 'field', label: 'Figure', render: (r) => LABEL[r.field] ?? r.field }, { key: 'value', label: 'Value' },
          { key: 'source_url', label: 'Source', render: (r) => <a className="link" href={r.source_url} rel="noopener noreferrer" target="_blank">{r.source === 'oem' ? 'Manufacturer' : 'Open dataset'}</a> }]} />
    </Card>
  );
}
