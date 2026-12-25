import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { $, Badge, BookingLink, Card, Kv, Table, t, d } from '@/features/admin/ui';
import { door } from '@/server/door';
import { InviteLinkMaker } from './InviteLinkMaker';
import { PARTNER_RULE_FIELDS, POLICY_FIELDS } from './partner-portal-fields';
import { lastBlockedDay, ruleLines, type PartnerRules } from '@/features/partner-portal/rules';

const WAYS: Record<string, string> = { calendar: 'An online calendar', spreadsheet: 'A spreadsheet', fleet_software: 'Fleet or rental software', phone: 'Call or text it', email: 'Ask it by email', none: 'Does not track it' };
const availabilityLine = (a: R | null | undefined) => (a?.method ? `${WAYS[String(a.method)] ?? String(a.method)}${a.detail ? `: ${String(a.detail)}` : ''}` : 'Not told yet');
const ruleRows = (r: R) => ruleLines(r as PartnerRules);

type R = Record<string, unknown>;
export type PortalDetail = {
  invites?: R[]; price_requests?: R[]; in_review?: R[]; rules?: R | null; car_rules?: R[]; policies?: R[]; blocks?: R[]; booking_agreements?: R[]; files?: R[]; availability_method?: R | null;
};

// REQ-989 (6433): what the partner sends through the partner portal, on Admin's partner page: invite links, price requests
// (approve with an upcharge or deny), cars in review, the partner's rules (per partner, per car), its insurance policies, the
// days it blocked and the booking agreements it signs. REQ-997 (6434): a partner on the purchase basis shows its profit.
// REQ-1301: `part` is the tab of the partner page that asks.
export async function PartnerPortalCards({ part, userId, base, id, p, cars, purchase }: { part: 'overview' | 'cars' | 'money' | 'files'; userId: string; base: '/admin' | '/staff'; id: string; p: PortalDetail; cars: R[]; purchase: boolean }) {
  const refresh = [`${base}/partners/${id}`];
  const carOptions: Array<[string, string]> = cars.filter((c) => !c.retired_at).map((c) => [String(c.id), String(c.name)]);
  const profit = purchase && part === 'money' ? await door<{ rows: R[]; charge_cents: number; cost_cents: number; profit_cents: number; cost_missing: number } | null>(userId, 'ops_read', 'partner_profit', { partner_id: id }).catch(() => null) : null;
  return (
    <>
      {part === 'overview' && <>
      {(p.in_review ?? []).length > 0 && <Card title={`Cars to review (${(p.in_review ?? []).length})`} testId="partner-in-review" tone="next">
        <Table list="partner-cars-review" order="To do: the longest waiting first" rows={p.in_review ?? []} cols={[{ key: 'name', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`${base}/vehicles/${String(r.id)}`}>{String(r.name)}</Link> },
          { key: 'plate', label: 'Plate or VIN', render: (r) => String(r.plate ?? r.vin ?? '') }, { key: 'created_at', label: 'Added', render: (r) => t(r.created_at) },
          { key: 'priced', label: 'Price', render: (r) => (r.priced ? 'Approved' : 'Waiting for your decision') },
          { key: 'id', label: '', render: (r) => <span className="row">
            <Act ops action="partner_car_review" payload={{ vehicle_id: r.id, decision: 'approve' }} label="Approve the car" variant="primary" disabled={!r.priced} disabledWhy="Approve its price first" refresh={refresh} />
            <Act ops action="partner_car_review" payload={{ vehicle_id: r.id, decision: 'decline' }} label="Decline" refresh={refresh} fields={[{ name: 'note', label: 'Why, for the partner', type: 'textarea', required: true }]} />
          </span> }]} />
        <p className="small muted">Before approving: complete the trim, class and listing on the car page, approve its photos and check the partner&apos;s insurance covers it.</p>
      </Card>}
      {(p.price_requests ?? []).length > 0 && <Card title="Price requests" testId="partner-price-requests" tone={(p.price_requests ?? []).some((r) => r.pending) ? 'next' : undefined}>
        <Table list="partner-price-requests" order="the ones waiting for an answer first" rows={p.price_requests ?? []} empty="No price requests." cols={[{ key: 'vehicle', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={`${base}/vehicles/${String(r.vehicle_id)}`}>{String(r.vehicle)}</Link> },
          { key: 'base_cents', label: 'Asked a day (1-2, 3+, 7+)', num: true, render: (r) => `${$(r.base_cents)}, ${$(r.multi_day_cents)}, ${$(r.long_term_cents)}` },
          { key: 'current_base_cents', label: 'Now', num: true, render: (r) => (r.current_base_cents == null ? 'None' : $(r.current_base_cents)) },
          { key: 'status', label: 'State', render: (r) => <><Badge s={String(r.status)} />{r.upcharge_cents ? <span className="small"> +{$(r.upcharge_cents)} a day</span> : null}{r.decision_note ? <><br /><span className="small muted">{String(r.decision_note)}</span></> : null}</> },
          { key: 'id', label: '', render: (r) => (r.pending ? <span className="row">
            <Act ops action="partner_price_decide" payload={{ id: r.id, decision: 'approve' }} label="Approve" variant="primary" refresh={refresh} testId={`partner-price-approve-${String(r.id).slice(0, 8)}`}
              fields={[{ name: 'upcharge_cents', label: 'Upcharge a day for the renter (the partner never sees it)', type: 'money', value: 0 },
                { name: 'note', label: 'Note to the partner (optional)', type: 'textarea' }]} />
            <Act ops action="partner_price_decide" payload={{ id: r.id, decision: 'deny' }} label="Deny" refresh={refresh} fields={[{ name: 'note', label: 'Why, for the partner', type: 'textarea', required: true }]} />
          </span> : null) }]} />
        <p className="small muted">The renter sees only the final price: the partner&apos;s rate less the discount in Pricing, plus the upcharge.</p>
      </Card>}
      {base === '/admin' && <Card title="Invite links" testId="partner-invites">
        <p className="small muted">A link registers the partner for the partner portal in about a minute. It works once and expires.</p>
        <InviteLinkMaker partnerId={id} refresh={refresh} />
        <Table list="partner-invites" rows={p.invites ?? []} empty="No links yet." cols={[{ key: 'created_at', label: 'Made', render: (r) => `${t(r.created_at)}${r.created_by ? `, ${String(r.created_by)}` : ''}` },
          { key: 'email', label: 'Emailed to', render: (r) => String(r.email ?? 'Not emailed') }, { key: 'expires_at', label: 'Expires', render: (r) => t(r.expires_at) },
          { key: 'state', label: 'State', render: (r) => <Badge s={String(r.state)} /> },
          { key: 'id', label: '', render: (r) => (r.state === 'open' ? <Act ops action="partner_invite_revoke" payload={{ id: r.id }} label="Stop the link" confirm="The link stops working at once." refresh={refresh} /> : null) }]} />
      </Card>}
      </>}
      {part === 'money' && <>
      {purchase && <Card title="Profit this month" testId="partner-profit" aside={<Link prefetch={false} className="link small" href={`${base}/partners`}>Every month</Link>}>
        <p className="small muted">We buy this partner&apos;s car for each booking and re-rent it. What we pay is written on each booking (Money, Partner cost) and is a company expense. No owner statement or payout.</p>
        {profit ? <>
          <Kv rows={[['Charged to renters', $(profit.charge_cents)], ['Paid to the partner', $(profit.cost_cents)], ['Profit', $(profit.profit_cents)],
            ['Cost not written yet', profit.cost_missing ? <span key="m" className="pt-warn">{profit.cost_missing} booking{profit.cost_missing === 1 ? '' : 's'}</span> : 'None']]} />
          <Table order="totals by booking, no date" rows={profit.rows} empty="No bookings this month." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> },
            { key: 'vehicle', label: 'Car' }, { key: 'charge_cents', label: 'Charged', num: true, render: (r) => $(r.charge_cents) },
            { key: 'cost_cents', label: 'Paid to partner', num: true, render: (r) => (r.cost_cents == null ? 'Not written' : $(r.cost_cents)) },
            { key: 'profit_cents', label: 'Profit', num: true, render: (r) => (r.cost_cents == null ? '' : $(r.profit_cents)) }]} />
        </> : <p className="small muted">Only Admin and Finance see the profit.</p>}
      </Card>}
      </>}
      {part === 'cars' && <>
      <Card title="Rules for renters" testId="partner-rules" aside={<Act ops action="partner_requirements_save" payload={{ partner_id: id }} label="Edit" refresh={refresh} fields={PARTNER_RULE_FIELDS(p.rules ?? null)} />}>
        {p.rules ? <Kv rows={ruleRows(p.rules)} /> : <p className="small muted">No rules of its own: our usual rules apply.</p>}
        <Table order="rules by car" rows={p.car_rules ?? []} empty="No car has rules of its own." cols={[{ key: 'vehicle', label: 'Car' }, { key: 'min_age', label: 'Rules', render: (r) => ruleRows(r).map(([k, v]) => `${k}: ${String(v)}`).join('; ') },
          { key: 'id', label: '', render: (r) => <span className="row"><Act ops action="partner_requirements_save" payload={{ partner_id: id, vehicle_id: r.vehicle_id }} label="Edit" refresh={refresh} fields={PARTNER_RULE_FIELDS(r)} />
            <Act ops action="partner_requirements_clear" payload={{ vehicle_id: r.vehicle_id }} label="Use the partner's" confirm="This car follows the partner's rules again." refresh={refresh} /></span> }]} />
        {carOptions.length > 0 && <Act ops action="partner_requirements_save" payload={{ partner_id: id }} label="Rules for one car" refresh={refresh}
          fields={[{ name: 'vehicle_id', label: 'Car', type: 'car', options: carOptions, required: true }, ...PARTNER_RULE_FIELDS(null)]} />}
        <p className="small muted">The deposit and kilometres go on the car&apos;s rates. A driver under the minimum age cannot book.</p>
      </Card>
      <Card title="Days the partner blocked" testId="partner-blocks">
        <Table order="the next blocked dates first" rows={p.blocks ?? []} empty="No days blocked." cols={[{ key: 'vehicle', label: 'Car' }, { key: 'starts_at', label: 'From', render: (r) => d(r.starts_at) },
          { key: 'ends_at', label: 'Last day', render: (r) => (r.ends_at ? d(lastBlockedDay(String(r.ends_at))) : 'Further notice') }, { key: 'note', label: 'Note' }]} />
      </Card>
      </>}
      {part === 'files' && <>
      <Card title="Insurance" testId="partner-policies" aside={<Act ops action="partner_policy_save" payload={{ partner_id: id }} label="Add a policy" refresh={refresh}
          fields={[{ name: 'vehicle_id', label: 'Only for one car (empty: all its cars)', type: 'car', options: carOptions }, ...POLICY_FIELDS(null)]} />}>
        <Table list="partner-policies" order="To do: policies to verify first" rows={p.policies ?? []} empty="No policy on file." cols={[{ key: 'insurer', label: 'Policy', render: (r) => <>{String(r.insurer)} {String(r.policy_number)}<br /><span className="small muted">{String(r.holder ?? '')}{r.vehicle ? `, ${String(r.vehicle)}` : ', all its cars'}</span></> },
          { key: 'ends_on', label: 'Dates', render: (r) => `${r.starts_on ? `${d(r.starts_on)} to ` : 'to '}${d(r.ends_on)}` },
          { key: 'coverage', label: 'Cover', render: (r) => <>{String(r.coverage ?? '')}{r.liability_limit_cents != null ? `, liability ${$(r.liability_limit_cents)}` : ''}{r.deductible_cents != null ? `, deductible ${$(r.deductible_cents)}` : ''}{r.covers_renters ? ', covers our renters' : ''}</> },
          { key: 'state', label: 'State', render: (r) => <><Badge s={String(r.state)} /> {r.verified ? 'Verified' : <span className="pt-warn">Not verified</span>}{r.document_id && base === '/admin' ? <> · <Link prefetch={false} className="link" href={`${base}/documents/${String(r.document_id)}`}>Certificate</Link></> : null}</> },
          { key: 'id', label: '', render: (r) => <span className="row">{!r.verified && <Act ops action="partner_policy_verify" payload={{ id: r.id }} label="Verify" variant="primary" confirm="You checked the certificate against these details." refresh={refresh} />}
            <Act ops action="partner_policy_save" payload={{ partner_id: id, id: r.id, vehicle_id: r.vehicle_id }} label="Edit" refresh={refresh} fields={POLICY_FIELDS(r)} />
            <Act ops action="partner_policy_remove" payload={{ id: r.id }} label="Remove" refresh={refresh} fields={[{ name: 'reason', label: 'Why', type: 'text', required: true }]} /></span> }]} />
        <p className="small muted">A verified policy that covers our renters makes its cars insurance included, and every booking of its cars says the partner&apos;s policy applies. We warn the partner and you before it ends.</p>
      </Card>
      <Card title="Agreements and VIN list" testId="partner-files">
        <Kv rows={[['Keeps track of availability', availabilityLine(p.availability_method)]]} />
        <Table list="partner-files" rows={p.files ?? []} empty="No agreement or VIN list sent." cols={[{ key: 'kind', label: 'What', render: (r) => (r.kind === 'vin_list' ? 'VIN list' : String(r.title ?? 'Rental agreement')) },
          { key: 'vin_count', label: 'VINs', num: true, render: (r) => (r.kind === 'vin_list' ? `${String(r.vin_count)} (${String(r.matched ?? 0)} on its cars)` : '') },
          { key: 'created_at', label: 'Sent', render: (r) => t(r.created_at) },
          { key: 'document_id', label: '', render: (r) => (r.document_id && base === '/admin' ? <Link prefetch={false} className="link" href={`${base}/documents/${String(r.document_id)}`}>Open</Link> : null) }]} />
      </Card>
      <Card title="Booking agreements" testId="partner-booking-agreements">
        <Table list="partner-agreements" rows={p.booking_agreements ?? []} empty="No booking has the partner's agreement yet." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <BookingLink n={r.booking_number} /> },
          { key: 'title', label: 'Agreement' }, { key: 'renter_signed_at', label: 'Renter signed', render: (r) => (r.renter_signed_at ? t(r.renter_signed_at) : 'Not yet') },
          { key: 'partner_signed_at', label: 'Partner signed', render: (r) => (r.partner_signed_at ? `${t(r.partner_signed_at)}, ${String(r.partner_signer_name ?? '')}` : 'Not yet') }]} />
      </Card>
      </>}
    </>
  );
}
