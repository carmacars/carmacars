import './insurance.css';
import Link from '@/components/Link';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { $, Badge, d, PageHead, Table, Tiles, type Col } from '@/features/admin/ui';
import { CallInsurerButton } from '@/features/phone/InsuranceTab';
import { claimStatusLine, stageLabel } from './model';

export interface InsRow extends Record<string, unknown> {
  booking_number: string; claim_number: string | null; insurer: string; adjuster: string | null; renter: string; car: string; plate: string | null; outside_fleet: boolean;
  pickup_at: string; return_at: string; days: number; stage: string; bypass: boolean; invoice_number: string | null; versions: number; edited: boolean;
  billed_cents: number; approved_cents: number | null; paid_cents: number; balance_cents: number; written_off_cents: number; aging_days: number | null;
  /** 5560 (REQ-605) */
  claim_status?: string | null; claim_status_at?: string | null; claim_status_note?: string | null;
  /** 7261/7262 (REQ-1206, REQ-1207): the vehicle the insurer reads, the adjuster's email */
  authorized_vehicle?: string | null; adjuster_email?: string | null;
}
export interface InsList { rows: InsRow[]; count: number; call_back_count?: number; outstanding_cents: number; over_30: number; over_60: number; to_invoice: number; may_money: boolean; may_invoices?: boolean }
export type InsBase = '/admin' | '/staff';

const aging = (n: number | null) => n === null ? '' : `${n} d`;

// 7110 (REQ-114): the columns of the insurer's money, left out for sales
const MONEY_COLS: string[] = ['invoice_number', 'billed_cents', 'approved_cents', 'paid_cents', 'balance_cents', 'aging_days'];

// Insurance replacements (5120): every rental billed to an insurer, with where its claim stands at a glance. One list for
// Admin and the staff portal (Finance, customer service); the database decides what each person may do on a rental.
export function InsuranceList({ data, base, sp }: { data: InsList; base: InsBase; sp: Record<string, string | undefined> }) {
  const href = `${base}/insurance-replacements`;
  const open = (r: InsRow) => `${href}/${encodeURIComponent(r.booking_number)}`;
  const now = new Date().getTime();
  const money = data.may_invoices !== false;   // 7110 (REQ-114): sales see the rentals, not the money
  return (<>
    <PageHead title="Insurance replacements" kicker="Insurers" purpose="Every rental an insurer pays for, with its invoice and payments.">
      <Link prefetch={false} className="btn btn--primary btn--sm" href={`${href}/new`} data-testid="ins-add">Add an insurance replacement</Link>
      <CallInsurerButton />
      {/* REQ-975: authorized by the insurer vs entered and billed, every rental (the filters of the list: insurer) */}
      {money ? <span className="ins-actions small" data-testid="ins-rates-export">Authorized vs billed:
        <a className="link" href={`/api/staff/insurer-rates?format=csv${sp.insurer ? `&insurer=${encodeURIComponent(sp.insurer)}` : ''}`} download>CSV</a>
        <a className="link" href={`/api/staff/insurer-rates?format=pdf${sp.insurer ? `&insurer=${encodeURIComponent(sp.insurer)}` : ''}`} download>PDF</a>
        <a className="link" href={`/api/staff/insurer-rates?format=csv&above=1${sp.insurer ? `&insurer=${encodeURIComponent(sp.insurer)}` : ''}`} download>Only above authorized (CSV)</a></span> : null}
    </PageHead>
    <Tiles items={[
      ...(money ? [{ k: 'Outstanding', v: $(data.outstanding_cents), sub: 'invoiced, not yet paid' }] : []),
      { k: 'To invoice', v: String(data.to_invoice), sub: 'returned, no invoice sent', href: `${href}?stage=returned`, warn: data.to_invoice > 0 },
      { k: 'Call back needed', v: String(data.call_back_count ?? 0), href: `${href}?claim_status=call_back`, warn: (data.call_back_count ?? 0) > 0 },
      ...(money ? [{ k: 'Over 30 days', v: String(data.over_30), sub: data.over_60 > 0 ? `${data.over_60} over 60 days` : undefined, href: `${href}?aging=30`, warn: data.over_30 > 0 }] : [])
    ]} />
    <ListFilters id="insurance-replacements" base={href} sp={sp} kept={['aging', 'insurer', 'claim_status']}
      search={{ placeholder: 'Claim, booking, name or plate' }}
      chips={{ name: 'stage', label: 'Stage', value: sp.stage ?? '', options: [['', 'All'], ['on_rent', 'On rent'], ['returned', 'To invoice'], ['invoiced', 'Invoiced'], ['negotiating', 'Negotiating'], ['approved', 'Approved']] }} />
    {sp.claim_status ? <p className="small" data-testid="ins-status-filter">Only {claimStatusLine(sp.claim_status, null, null).toLowerCase()}. <Link prefetch={false} className="link" href={href}>Show all</Link></p> : null}
    {sp.aging ? <p className="small" data-testid="ins-aging-filter">Outstanding for {sp.aging} days or more. <Link prefetch={false} className="link" href={href}>Show all</Link></p> : null}
    <Table<InsRow> list="insurance-rentals" order="To do: the oldest unpaid first, paid ones last" testId="ins-list" rows={data.rows} rowKey={(r) => r.booking_number} caption="Insurance replacements"
      empty="No insurance replacement here. Add one with Add an insurance replacement."
      cols={([
        { key: 'claim_number', label: 'Claim', render: (r) => <span className="stack"><Link prefetch={false} className="link" href={open(r)} data-testid="ins-open">{r.claim_number || r.booking_number}</Link>{' '}
          <Link prefetch={false} className="link small" href={`${base}/bookings/${encodeURIComponent(r.booking_number)}`} data-testid="ins-open-booking">Booking {r.booking_number}</Link></span> },
        { key: 'stage', label: 'Status', render: (r) => <span className="stack"><span data-testid="ins-stage"><Badge s={r.stage}>{stageLabel(r.stage)}</Badge></span>
          {/* REQ-1302: days nobody has agreed to pay */}{r.stage === 'on_rent' && Date.parse(r.return_at) < now ? <span className="small ins-late" data-testid="ins-return-passed">Return passed: extend it</span> : null}
          {r.claim_status ? <span className="small muted" data-testid="ins-claim-status">{claimStatusLine(r.claim_status, r.claim_status_at, r.claim_status_note)}</span> : null}</span> },
        { key: 'balance_cents', label: 'Balance', num: true, render: (r) => (r.written_off_cents ? <span className="small">{$(r.written_off_cents)} written off</span> : r.balance_cents ? $(r.balance_cents) : '') },
        { key: 'insurer', label: 'Insurer', render: (r) => <span className="stack"><span>{r.insurer}</span>{r.adjuster ? <span className="small muted">{r.adjuster}</span> : null}{r.adjuster_email ? <a className="link small" href={`mailto:${r.adjuster_email}`}>{r.adjuster_email}</a> : null}</span> },
        { key: 'renter', label: 'Renter' },
        { key: 'car', label: 'Car', render: (r) => <span className="stack"><span>{r.car}</span>{' '}{r.authorized_vehicle && r.authorized_vehicle !== r.car ? <span className="small">Authorized: {r.authorized_vehicle}</span> : null}{' '}<span className="small muted">{[r.plate, r.outside_fleet ? 'not in the fleet' : null, r.bypass ? 'off the calendar' : null].filter(Boolean).join(', ')}</span></span> },
        { key: 'pickup_at', label: 'Dates', render: (r) => <span className="ins-nowrap">{d(r.pickup_at)} to {d(r.return_at)}</span> },
        { key: 'days', label: 'Days', num: true },
        { key: 'invoice_number', label: 'Invoice', render: (r) => r.invoice_number ? <span className="stack"><span>{r.invoice_number}</span><span className="small muted">{r.versions ? `${r.versions} version${r.versions === 1 ? '' : 's'}` : 'draft'}{r.edited ? ', changes not sent' : ''}</span></span> : <span className="muted">none</span> },
        { key: 'billed_cents', label: 'Billed', num: true, render: (r) => (r.billed_cents ? $(r.billed_cents) : '') },
        { key: 'approved_cents', label: 'Approved', num: true, render: (r) => (r.approved_cents == null ? '' : $(r.approved_cents)) },
        { key: 'paid_cents', label: 'Paid', num: true, render: (r) => (r.paid_cents ? $(r.paid_cents) : '') },
        { key: 'aging_days', label: 'Aging', num: true, render: (r) => <span className={r.aging_days != null && r.aging_days >= 30 ? 'ins-late' : ''}>{aging(r.aging_days)}</span> }] as Array<Col<InsRow>>).filter((c) => money || !MONEY_COLS.includes(c.key))} />
  </>);
}
