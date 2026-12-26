import { $, Card, Table, d } from '@/features/admin/ui';
import { pctBps } from '@/features/sales/Commissions';

export type SourcedRow = { booking_number: string; first_name: string; month: string; date: string; booking_status: string; base_cents: number; rate_bps: number; amount_cents: number; status: string; reason: string | null };
type Partner = { id: string; business_name: string; insurer_name: string | null; rate_bps: number; earned_cents: number; rows: SourcedRow[] };
export type SourcedPartnersData = { partners: Partner[] };

const WORDS: Record<string, string> = { accruing: 'Pending: not earned yet', pending_approval: 'Pending approval', approved: 'Approved, to be paid', paid: 'Paid', reversed: 'Reversed', void: 'No commission', none: 'Pending: not earned yet' };
/** The status of a sourcer's commission in words (pending until earned and approved, then paid). */
export const commissionWords = (status: string): string => WORDS[status] ?? status;

// REQ-552 (migration 5851): the partners this staff member sourced and every rental each referred, with its date, the rental
// before tax, their own commission (a share of the rental before tax, no tax on it) and its status. Shown on My sales only
// to the sourcer; Admin sees the same rows on the partner's page.
export function SourcedPartners({ data }: { data: SourcedPartnersData | null }) {
  if (!data || data.partners.length === 0) return null;
  return (<>{/* order: the partners by name */ data.partners.map((p) => (
    <Card key={p.id} title={`Partner commissions: ${p.business_name}`} testId="ms-sourced-partner">
      <p className="small">You earn {pctBps(p.rate_bps)} of each rental {p.insurer_name ? `billed to ${p.insurer_name} ` : ''}that {p.business_name} refers, on the rental before tax, with no tax on your commission. It is earned when the rental is finished and paid in full, then an Admin approves it. Earned so far: {$(p.earned_cents)}.</p>
      <Table<SourcedRow & Record<string, unknown>> list="sourced-bookings" rows={p.rows as Array<SourcedRow & Record<string, unknown>>} rowKey={(x) => x.booking_number} empty="No referred rental yet." cols={[
        { key: 'booking_number', label: 'Booking' }, { key: 'date', label: 'Date', render: (x) => d(x.date) }, { key: 'first_name', label: 'Renter' },
        { key: 'base_cents', label: 'Rental before tax', num: true, render: (x) => $(x.base_cents) },
        { key: 'amount_cents', label: 'Your commission', num: true, render: (x) => $(x.amount_cents) },
        { key: 'status', label: 'Status', className: 'wrap', render: (x) => <span>{commissionWords(x.status)}{x.reason ? <span className="adm-sub">{x.reason}</span> : null}</span> }]} />
    </Card>))}</>);
}
