import { More } from '@/features/portal/Chrome';
import Link from '@/components/Link';
import { $, Card, Table, Tiles, t as when } from '@/features/admin/ui';

// REQ-682 (the owner, Nov 30): the Growth operator's page, read by app.growth_home (5841): the last 30 days of leads by
// source and kind, the salespeople and their numbers, each car's views, requests, bookings, days and revenue, and the next
// town hall and Admin weekly call. The same page for Admin (Marketing > Channels > Growth) and the Growth operator.
export interface GrowthData {
  since: string;
  leads: { new_30: number; open: number; won_30: number; by_source: Array<{ source: string; n: number }>; by_kind: Array<{ kind: string; n: number }> };
  sales_team: Array<{ id: string; name: string; mode: string | null; open_leads: number; offers_30: number; bookings_30: number }>;
  cars: Array<{ id: string; name: string; fleet_number: string | null; status: string; views_30: number; requests_30: number; bookings_30: number; days_30: number; revenue_30_cents: number }>;
  townhall: { meeting_at: string } | null;
  admin_call: { call_at: string; deck_built: boolean } | null;
}

const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '');

export function GrowthHome({ g, base }: { g: GrowthData; base: '/admin' | '/staff' }) {
  const meetings = base === '/admin' ? { townhall: '/admin/townhall', call: '/admin/admin-call' } : { townhall: '/staff/townhall', call: null };
  return (
    <div className="stack" data-testid="growth-home">
      <Tiles items={[
        { k: 'New leads, 30 days', v: g.leads.new_30 },
        { k: 'Open leads', v: g.leads.open, warn: g.leads.open > 0 },
        { k: 'Won, 30 days', v: g.leads.won_30, sub: pct(g.leads.won_30, g.leads.new_30) ? `${pct(g.leads.won_30, g.leads.new_30)} of new leads` : undefined }
      ]} />
      <More summary="Meetings" testId="growth-more-figures"><Tiles items={[
        { k: 'Next town hall', v: g.townhall ? when(g.townhall.meeting_at) : 'Not set', href: meetings.townhall },
        { k: 'Next Admin weekly call', v: g.admin_call ? when(g.admin_call.call_at) : 'Not set', sub: g.admin_call ? (g.admin_call.deck_built ? 'Deck ready' : 'Deck not built yet') : undefined, ...(meetings.call ? { href: meetings.call } : {}) }
      ]} /></More>
      <div className="adm-grid adm-grid--2">
        <Card title="Where leads came from" aside={<span className="small muted">last 30 days</span>} testId="growth-sources">
          <Table<{ source: string; n: number }> order="totals by source" rows={g.leads.by_source} rowKey={(r) => r.source} empty="No leads in the last 30 days. New leads show here by where they came from."
            cols={[{ key: 'source', label: 'Source', render: (r) => words(r.source) }, { key: 'n', label: 'Leads', num: true }]} />
        </Card>
        <Card title="Leads by kind" aside={<span className="small muted">last 30 days</span>} testId="growth-kinds">
          <Table<{ kind: string; n: number }> order="totals by kind" rows={g.leads.by_kind} rowKey={(r) => r.kind} empty="No leads in the last 30 days."
            cols={[{ key: 'kind', label: 'Kind', render: (r) => words(r.kind) }, { key: 'n', label: 'Leads', num: true }]} />
        </Card>
      </div>
      <Card title="Salespeople" aside={<span className="small muted">last 30 days</span>} testId="growth-sales-team">
        <Table<GrowthData['sales_team'][number]> order="one row a person, with totals" rows={g.sales_team} rowKey={(r) => r.id} empty="No one holds Sales yet."
          cols={[{ key: 'name', label: 'Name' }, { key: 'mode', label: 'Works', render: (r) => (r.mode === 'remote' ? 'Remote' : 'In person') },
            { key: 'open_leads', label: 'Open leads', num: true }, { key: 'offers_30', label: 'Offers sent', num: true }, { key: 'bookings_30', label: 'Bookings', num: true }]} />
      </Card>
      <Card title="Each car" aside={<span className="small muted">last 30 days</span>} testId="growth-cars">
        <Table<GrowthData['cars'][number]> order="a ranking of cars" rows={g.cars} carOf={(r) => r.id} rowKey={(r) => r.id} empty="No car is listed yet."
          cols={[{ key: 'name', label: 'Car', className: 'wrap', render: (r) => <>{r.fleet_number ? <span className="muted">{r.fleet_number} </span> : null}{r.name}</> },
            { key: 'views_30', label: 'Views', num: true }, { key: 'requests_30', label: 'Requests', num: true },
            { key: 'conv', label: 'Views to request', num: true, render: (r) => pct(r.requests_30, r.views_30) },
            { key: 'bookings_30', label: 'Bookings', num: true }, { key: 'days_30', label: 'Days rented', num: true },
            { key: 'revenue_30_cents', label: 'Rental revenue', num: true, render: (r) => $(r.revenue_30_cents) }]} />
        <p className="small muted">A car with views but no requests needs better photos or a better price; one with no views needs to be posted. Ads and posts are on <Link prefetch={false} className="link" href={`${base}/marketing`}>Marketing</Link>.</p>
      </Card>
    </div>
  );
}
