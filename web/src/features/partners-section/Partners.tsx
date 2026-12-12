import Link from '@/components/Link';
import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { $, BookingLink, Card, Kv, PageHead, Table, Tabs } from '@/features/admin/ui';
import { InviteLinkMaker } from './InviteLinkMaker';
import { torontoToday } from '@/lib/dates';
import { PARTNER_FIELDS } from '@/features/supply/partner-fields';


type P = { id: string; partner_number: string; business_name: string; contact_name: string | null; email: string | null; status: string; vehicles: number;
  commission_effective_bps: number; commission_is_default: boolean; agreement_status: string; insurance_warning: string | null; has_portal: boolean };

// Admin > Partners (migration 0046): every partner rental company, its cars, commission, agreement and insurance.
type Profit = { from: string; to: string; rows: Array<Record<string, unknown>>; charge_cents: number; cost_cents: number; profit_cents: number; cost_missing: number };
const monthEnd = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10); };

export async function PartnersView({ userId, base, month }: { userId: string; base: '/admin' | '/staff'; month?: string }) {
  const user = { id: userId };
  const thisMonth = torontoToday().slice(0, 7);
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : thisMonth;
  const [rows, profit] = await Promise.all([door<P[]>(user.id, 'ops_read', 'partners'),
    // REQ-997 (6434): Admin and Finance see the profit on the partner cars we buy and re-rent; anyone else gets nothing
    door<Profit>(user.id, 'ops_read', 'partner_profit', { from: `${m}-01`, to: monthEnd(m) }).catch(() => null)]);
  const months = Array.from({ length: 6 }, (_, i) => { const [y, mo] = thisMonth.split('-').map(Number); return new Date(Date.UTC(y!, mo! - 1 - i, 1)).toISOString().slice(0, 7); });
  return (
    <>
      <PageHead title="Partners" kicker={`${rows.length} partner rental compan${rows.length === 1 ? 'y' : 'ies'}`}>
        <Act ops action="partner_save" label="Add a partner" variant="primary" testId="partner-add" go={`${base}/partners/{id}`} fields={PARTNER_FIELDS({})} />
      </PageHead>
      {base === '/admin' && <Card title="Invite a new partner" testId="partner-invite-new"><p className="small muted">The link registers the company for the partner portal in about a minute: its contact, then a password link. One use; it expires.</p><InviteLinkMaker refresh={[`${base}/partners`]} /></Card>}
      {profit && <Card title="Profit on partner cars we re-rent" testId="partner-profit-report">
        <Tabs label="Month" current={`${base}/partners?month=${m}`} items={months.map((x) => [`${base}/partners?month=${x}`, x])} />
        <Kv rows={[['Charged to renters', $(profit.charge_cents)], ['Paid to partners', $(profit.cost_cents)], ['Profit', $(profit.profit_cents)], ['Cost not written yet', `${profit.cost_missing} booking${profit.cost_missing === 1 ? '' : 's'}`]]} />
        <Table rows={profit.rows} empty="No bookings of these cars this month." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> },
          { key: 'partner', label: 'Partner' }, { key: 'vehicle', label: 'Car' }, { key: 'charge_cents', label: 'Charged', num: true, render: (r) => $(r.charge_cents) },
          { key: 'cost_cents', label: 'Paid to partner', num: true, render: (r) => (r.cost_cents == null ? 'Not written' : $(r.cost_cents)) },
          { key: 'profit_cents', label: 'Profit', num: true, render: (r) => (r.cost_cents == null ? '' : $(r.profit_cents)) }]} />
        <p className="small muted">Partners on the purchase basis (Pricing, Paid on): we ask their rate, write it on the booking (Money, Partner cost) and keep the rest. The cost is a company expense.</p>
      </Card>}
      <p className="small muted">A partner rental company supplies cars that CarmaCars rents out. CarmaCars keeps its commission; the partner gets the rest on a monthly statement and payout, like an owner but with no fees. Partners may use the owner portal to see their cars, bookings, statements and payouts and to sign the partner agreement.</p>
      <Table<P> testId="partners" defaultSort="newest" rows={rows} rowKey={(r) => r.id} empty="No partners yet. Press Add a partner to add a rental company whose cars CarmaCars rents out." cols={[
        { key: 'business_name', label: 'Partner', render: (r) => <Link prefetch={false} className="link" href={`${base}/partners/${r.id}`}>{r.business_name}</Link> },
        { key: 'partner_number', label: 'No.' }, { key: 'contact_name', label: 'Contact' },
        { key: 'vehicles', label: 'Cars', num: true },
        { key: 'commission_effective_bps', label: 'Commission', num: true, render: (r) => `${r.commission_effective_bps / 100}%${r.commission_is_default ? ' (default)' : ''}` },
        { key: 'agreement_status', label: 'Agreement', render: (r) => r.agreement_status.replace(/_/g, ' ') },
        { key: 'insurance_warning', label: 'Insurance', render: (r) => r.insurance_warning ? <span className="ad-flag ad-flag--red">{r.insurance_warning}</span> : 'On file' },
        { key: 'has_portal', label: 'Portal', render: (r) => (r.has_portal ? 'Yes' : 'No') }, { key: 'status', label: 'Status' }]} />
    </>
  );
}
