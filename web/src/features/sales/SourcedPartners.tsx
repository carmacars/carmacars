import { $, Card, Table } from '@/features/admin/ui';
import { pctBps } from '@/features/sales/Commissions';

type Row = { booking_number: string; first_name: string; month: string; booking_status: string; base_cents: number; rate_bps: number; amount_cents: number; status: string; reason: string | null };
type Partner = { id: string; business_name: string; insurer_name: string | null; rate_bps: number; earned_cents: number; rows: Row[] };
export type SourcedPartnersData = { partners: Partner[] };

const WORDS: Record<string, string> = { accruing: 'Not earned yet', pending_approval: 'Pending approval', approved: 'Approved, to be paid', paid: 'Paid', reversed: 'Reversed', void: 'No commission', none: 'No commission' };

// REQ-552 (migration 5674): the partners this staff member sourced and every rental each referred, with their own commission
// (a share of the rental before tax, no tax on it). Shown on My sales only to the sourcer.
export function SourcedPartners({ data }: { data: SourcedPartnersData | null }) {
  if (!data || data.partners.length === 0) return null;
  return (<>{data.partners.map((p) => (
    <Card key={p.id} title={`Partner you sourced: ${p.business_name}`} testId="ms-sourced-partner">
      <p className="small">You earn {pctBps(p.rate_bps)} of each rental {p.insurer_name ? `billed to ${p.insurer_name} ` : ''}that {p.business_name} refers, on the rental before tax, with no tax on your commission. It is earned when the rental is finished and paid in full, then an Admin approves it. Earned so far: {$(p.earned_cents)}.</p>
      <Table<Row & Record<string, unknown>> rows={p.rows as Array<Row & Record<string, unknown>>} rowKey={(x) => x.booking_number} empty="No referred rental yet." cols={[
        { key: 'booking_number', label: 'Booking' }, { key: 'first_name', label: 'Renter' }, { key: 'month', label: 'Month' },
        { key: 'base_cents', label: 'Rental before tax', num: true, render: (x) => $(x.base_cents) },
        { key: 'amount_cents', label: 'Your commission', num: true, render: (x) => $(x.amount_cents) },
        { key: 'status', label: 'Status', className: 'wrap', render: (x) => <span>{WORDS[x.status] ?? x.status}{x.reason ? <span className="ad-sub">{x.reason}</span> : null}</span> }]} />
    </Card>))}</>);
}
