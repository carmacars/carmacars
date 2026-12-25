import Link from '@/components/Link';
import { PageHead, Table, Tiles } from '@/features/admin/ui';
import { m, pc } from './terms-shared';

// REQ-482, REQ-449, REQ-448 (7111): every owner's terms in one list, one row per car (Admin > Owner money > Terms,
// Finance > Owner money > Terms). The figures come from each owner's own records (app.owner_terms_list): how the owner is
// paid, the Insurance Fee, Tracker Fee and Revenue Share in force, the agreement, and the shareholder cars.
export interface OwnerTermsRow { owner_id: string; owner: string; is_test: boolean; vehicle_id: string; car: string; shareholder: boolean; mode: string;
  pay: 'revenue_share' | 'flat_monthly' | 'fleet_lease'; lease_tier: string | null; monthly_cents: number | null;
  insurance_fee_cents: number | null; tracker_fee_cents: number | null; revenue_share_bps: number | null; terms_from: string | null;
  agreement: string | null; agreement_status: string | null }
export interface OwnerTermsData { today: string; shareholder_accounts: number; rows: OwnerTermsRow[] }
/** REQ-482: shareholder cars sit under the two shareholders' owner accounts only */
export const SHAREHOLDER_ACCOUNTS = 2;

const AGREEMENT: Record<string, string> = { standard: 'Standard', flat_rate: 'Flat rate', fleet_lease: 'Fleet lease' };
export function payWords(r: Pick<OwnerTermsRow, 'pay' | 'lease_tier' | 'monthly_cents' | 'shareholder'>): string {
  if (r.pay === 'fleet_lease') return `Fleet lease, ${r.lease_tier === 'troubled' ? 'Troubled' : 'Regular'}: ${m(r.monthly_cents)} a month`;
  if (r.pay === 'flat_monthly') return `Flat ${m(r.monthly_cents)} a month`;
  return r.shareholder ? 'Shareholder split' : 'Revenue share';
}

export function OwnerTermsList({ data, ownerHref }: { data: OwnerTermsData; ownerHref?: (id: string) => string }) {
  const rows = data.rows.filter((r) => !r.is_test) as unknown as Array<OwnerTermsRow & Record<string, unknown>>;
  const owners = new Set(rows.map((r) => r.owner_id)).size;
  const custom = rows.filter((r) => r.pay !== 'revenue_share' || (r.agreement && r.agreement !== 'standard')).length;
  return (
    <>
      <PageHead title="Owner terms" />
      <Tiles items={[{ k: 'Owners', v: String(owners) }, { k: 'Cars', v: String(rows.length) }, { k: 'Custom terms', v: String(custom) },
        { k: 'Shareholder accounts', v: `${data.shareholder_accounts} of ${SHAREHOLDER_ACCOUNTS}`, warn: data.shareholder_accounts > SHAREHOLDER_ACCOUNTS }]} />
      <Table<OwnerTermsRow & Record<string, unknown>> order="cars by owner" testId="owner-terms-list" rows={rows} rowKey={(r) => r.vehicle_id} empty="No owner cars yet."
        cols={[{ key: 'owner', label: 'Owner', render: (r) => (ownerHref ? <Link prefetch={false} className="link" href={ownerHref(r.owner_id)}>{r.owner}</Link> : r.owner) },
          { key: 'car', label: 'Car', render: (r) => `${r.car}${r.shareholder ? ' (shareholder)' : ''}` },
          { key: 'pay', label: 'Paid by', render: (r) => payWords(r) },
          { key: 'insurance_fee_cents', label: 'Insurance Fee', num: true, render: (r) => m(r.insurance_fee_cents) },
          { key: 'tracker_fee_cents', label: 'Tracker Fee', num: true, render: (r) => m(r.tracker_fee_cents) },
          { key: 'revenue_share_bps', label: 'Revenue Share', num: true, render: (r) => pc(r.revenue_share_bps) },
          { key: 'agreement', label: 'Agreement', render: (r) => (r.agreement ? `${AGREEMENT[r.agreement] ?? r.agreement}, ${r.agreement_status ?? ''}` : 'None yet') }]} />
    </>
  );
}
