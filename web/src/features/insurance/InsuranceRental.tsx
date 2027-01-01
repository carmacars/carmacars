import { newestFirst } from '@/lib/sort';
import type { ReactNode } from 'react';
import { FaxVersion } from './FaxVersion';
import './insurance.css';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { $, Badge, Card, d, Kv, PageHead, t } from '@/features/admin/ui';
import { InvoiceEditor, type FeeOption, type Working } from './InvoiceEditor';
import { SegTabs } from '@/components/ui';
import { formatPhone } from '@/features/auth/phone';
import { CLAIM_STATUS, claimStatusLine, dialHref, diffVersions, nextStep, stageLabel, type ClaimStatus, type RentalTab, type Snapshot } from './model';
import type { InsBase } from './InsuranceList';
import { AUTH_KIND, ENTERED_SOURCE, aboveWarning, compareRows, type RateCompare } from './rates';

export type Delivery = { to: string; at: string; status: 'queued' | 'sent' | 'delivered' | 'bounced' | 'failed'; reason: string | null; fallback: boolean };
export interface InsRental {
  booking: { id: string; booking_number: string; status: string; pickup_at: string; return_at: string; bill_to: string; hst_bps: number; bypass: boolean; authorized_days: number | null; authorized_daily_rate_cents?: number | null; notes: string | null;
    /** 7261 (REQ-1206): what the insurer authorized (printed on the insurer's paperwork), apart from the car driven */
    authorized_vehicle?: string | null; authorized_class?: string | null; authorized_class_label?: string | null; insurer_vehicle?: string; counts_for_owner?: boolean };
  stage: string;
  claim: { insurer_id: string; insurer: string; claim_number: string | null; adjuster_name: string | null; adjuster_email: string | null; adjuster_phone: string | null; insurer_billing_email: string | null;
    /** 5560 (REQ-605): where the claim stands, as staff set it */
    status?: ClaimStatus | null; status_at?: string | null; status_note?: string | null;
    /** 7262 (REQ-1207): at fault, the renter's own car repaired or written off, the insurer's claims phone */
    at_fault?: 'yes' | 'no' | 'unknown' | null; outcome?: 'repair' | 'write_off' | null; insurer_claims_phone?: string | null };
  renter: { name: string; email: string | null; phone: string | null };
  car: { name: string; year: number; make: string; model: string; plate: string | null; outside_fleet: boolean };
  invoice: null | { id: string; invoice_number: string; status: string; version: number; total_cents: number; paid_cents: number; balance_cents: number; sent_at: string | null;
    approved_cents: number | null; negotiating_at: string | null; negotiation_note: string | null; written_off_cents: number; written_off_reason: string | null; edited: boolean;
    working: Working; current: Snapshot; aging_days: number | null };
  from_booking: Working;
  /** 7363 (REQ-1241): the invoice number as typed on the booking; the Match invoice numbers button sets the invoice's number to it */
  booking_invoice_number?: string | null;
  versions: Array<{ id: string; version: number; kind: 'estimate' | 'invoice'; snapshot: Snapshot; emailed_to: string | null; sent_at: string; sent_by: string | null;
    /** 5204 (REQ-136): each email of the version and how it went; the bounce and the claims email it went to again */
    delivery?: Delivery[]; bounced_at?: string | null; bounce_reason?: string | null; fallback_to?: string | null }>;
  payments: Array<{ amount_cents: number; method: string; at: string }>;
  history: Array<{ at: string; note: string; by: string | null }>;
  /** 6360 (REQ-859): notes (newest first, with who wrote them) and the cheque's two dates */
  notes?: Array<{ id: string; body: string; at: string; by: string | null }>;
  cheque?: { mailed_on: string | null; arrived_on: string | null };
  may_money: boolean;
  /** 7110 (REQ-114): false for sales, who see no invoice, payments or amounts */
  may_invoices?: boolean;
  insurers: Array<{ id: string; name: string }>;
  /** REQ-552 (5851): the referral partner the rental is tied to; the partners an Admin may change it to (Admin only) */
  referral_partner?: { id: string; name: string } | null; partners?: Array<{ id: string; name: string }> | null;
  /** 6568 (REQ-975): authorized by the insurer, entered and billed by us, the difference, every authorization */
  rates?: RateCompare & { budget?: { budget_cents: number | null; billed_cents: number; left_cents: number | null; over: boolean } };
  /** 7261/7262 (REQ-1206, REQ-1207): the car classes, the insurer's saved adjusters, the fees a line can be, the adjuster's emails */
  classes?: Array<{ code: string; label: string }>;
  adjusters?: Array<{ id: string; name: string | null; email: string | null; phone: string | null }>;
  fee_options?: FeeOption[];
  /** 7397 (REQ-1279): each car the renter drove with its days; more than one after a change on a day */
  cars_driven?: Array<{ vehicle_id: string; car: string; from: string; to: string; days: number }>;
  /** 7979 (REQ-1545): the car on the insurer's paperwork against the cars driven; open: nothing with that car is sent until the insurer was told */
  car_check?: { named: string[]; driven: string[]; differs: boolean; open: boolean; told: { on: string; how: string; by: string | null } | null } | null;
  /** 7991 (REQ-1549): nothing goes to the insurer while it is on; an Admin lifts it */
  hold?: { reason: string; at: string; by: string | null } | null; is_admin?: boolean;
  adjuster_emails?: Array<{ id: string; at: string; from: string; from_address: string; subject: string | null; excerpt: string }>;
}
export type FleetCar = { id: string; name: string; plate: string | null; retired: boolean };

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' });
const METHOD: Record<string, string> = { cheque: 'Cheque', e_transfer: 'e-Transfer', bank_transfer: 'Direct deposit' };
const AT_FAULT: Record<string, string> = { yes: 'At fault', no: 'Not at fault', unknown: 'Not known yet' };
const OUTCOME: Record<string, string> = { repair: 'Repaired', write_off: 'Written off' };

// One insurance replacement (5120): the claim, the car and dates (extend it here), the invoice and every version sent with
// what changed, getting paid, and the history. Every action goes through the database (ops_do), which checks who may.
export function InsuranceRental({ x, base, added, packReady = false, cars = [], tab: asked = 'rental' }: { x: InsRental; base: InsBase; added?: boolean; packReady?: boolean; cars?: FleetCar[]; tab?: RentalTab }) {
  const b = x.booking; const i = x.invoice; const n = b.booking_number;
  const R: string[] = [];
  const sentInvoice = i && ['sent', 'part_paid'].includes(i.status);
  const money = x.may_invoices !== false;
  // REQ-1302: one job per view. Every part stays on the page and only the tab's own part shows, so an invoice being typed is
  // still there after a look at another tab.
  const tab: RentalTab = !money && (asked === 'invoice' || asked === 'payment') ? 'rental' : asked;
  const at = (k: RentalTab) => `${base}/insurance-replacements/${encodeURIComponent(n)}${k === 'rental' ? '' : `?tab=${k}`}`;
  const step = nextStep({ now: new Date().getTime(), booking: b.status, return_at: b.return_at, claim_number: x.claim.claim_number, invoice_email: x.claim.adjuster_email ?? x.claim.insurer_billing_email,
    bounced: !!x.versions[x.versions.length - 1]?.bounced_at && !x.versions[x.versions.length - 1]?.fallback_to, cheque_mailed: !!x.cheque?.mailed_on && !x.cheque.arrived_on,
    invoice: i ? { status: i.status, balance_cents: i.balance_cents, aging_days: i.aging_days, negotiating: !!i.negotiating_at } : null });
  const next = step && (money || step.tab === 'rental') ? step : null;
  return (<>
    <PageHead record title={`${x.claim.insurer}: claim ${x.claim.claim_number ?? 'not given'}`}
      kicker={<Link prefetch={false} className="link" href={`${base}/insurance-replacements`}>Insurance replacements</Link>}
      purpose={<span>{x.renter.name}, {x.car.name}. <span data-testid="ins-detail-stage"><Badge s={x.stage}>{stageLabel(x.stage)}</Badge></span></span>}>
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/bookings/${encodeURIComponent(n)}`}>Booking {n}</Link>
      {money && !x.hold ? <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Hold" variant="quiet" title="Send nothing to the insurer" testId="ins-hold" refresh={R} done="On hold. Nothing goes to the insurer."
        fields={[{ name: 'hold', label: 'Why', required: true, hint: 'An Admin lifts the hold.' }]} /> : null}
    </PageHead>
    {x.hold ? <div className="alert alert--warn" role="status" data-testid="ins-on-hold"><div className="stack">
      <span><b>On hold, nothing goes to the insurer:</b> {x.hold.reason} <span className="small muted">({d(x.hold.at)}{x.hold.by ? `, ${x.hold.by}` : ''})</span></span>
      {x.is_admin ? <span className="ins-actions"><Act ops action="insurer_rental_update" payload={{ booking: n, hold: '' }} label="Lift the hold" testId="ins-hold-lift" refresh={R} done="Lifted. The invoice can be sent." confirm="Lift the hold? The invoice, the estimate and emails can go to the insurer again." /></span> : null}
    </div></div> : null}
    {added && <p className="alert alert--ok" role="status" data-testid="ins-added"><span>Added as {n}. Finance and the Admins were told.</span></p>}
    <SegTabs label="This rental" testId="ins-tabs" current={at(tab)} items={([['rental', 'Rental'], ['invoice', 'Invoice'], ['payment', 'Payment'], ['notes', 'Notes']] as Array<[RentalTab, string]>)
      .filter(([k]) => money || k === 'rental' || k === 'notes').map(([k, label]) => ({ href: at(k), label, testId: `ins-tab-${k}` }))} />
    {next ? <p className={`alert ${next.urgent ? 'alert--warn' : ''}`} role="status" data-testid="ins-next"><span><b>Next:</b> {next.text}{next.tab !== tab ? <> <Link prefetch={false} scroll={false} className="link" href={at(next.tab)}>Open</Link></> : null}</span></p> : null}

    <div className="ins-part" hidden={tab !== 'rental'} data-testid="ins-part-rental">
    <Card title="Claim" testId="ins-claim" aside={<Act ops action="insurer_rental_update" payload={{ booking: n }} label="Edit" title="The claim and the renter" testId="ins-edit-claim" refresh={R} done="Saved."
      fields={[{ name: 'claim_number', label: 'Claim number', required: true, value: x.claim.claim_number }, { name: 'insurer_id', label: 'Insurer', type: 'select', value: x.claim.insurer_id, options: x.insurers.map((o) => [o.id, o.name] as [string, string]) },
        { name: 'adjuster_name', label: 'Adjuster', value: x.claim.adjuster_name }, { name: 'adjuster_email', label: 'Adjuster\'s email', type: 'email', value: x.claim.adjuster_email },
        { name: 'adjuster_phone', label: 'Adjuster\'s phone (with the extension)', type: 'tel', value: x.claim.adjuster_phone }, { name: 'authorized_days', label: 'Days authorized', type: 'number', value: b.authorized_days, min: 0, max: 400 },
        { name: 'insurer_phone', label: 'The insurer\'s claims phone (saved for its next claims)', type: 'tel', value: x.claim.insurer_claims_phone },
        { name: 'at_fault', label: 'The renter at fault', type: 'select', value: x.claim.at_fault ?? '', options: [['', 'Not recorded'], ...(Object.entries(AT_FAULT) as Array<[string, string]>)] },
        { name: 'claim_outcome', label: 'The renter\'s own car', type: 'select', value: x.claim.outcome ?? '', options: [['', 'Not known yet'], ...(Object.entries(OUTCOME) as Array<[string, string]>)] },
        { name: 'renter_phone', label: 'Renter\'s phone', type: 'tel', value: x.renter.phone }, { name: 'renter_email', label: 'Renter\'s email', type: 'email', value: x.renter.email },
        { name: 'notes', label: 'Notes', type: 'textarea', value: b.notes }]} />}>
      <div className="ins-actions" data-testid="ins-claim-status"><span><b>Claim status:</b> {claimStatusLine(x.claim.status, x.claim.status_at, x.claim.status_note)}</span>
        <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Set the status" variant="quiet" title="Where the claim stands" testId="ins-set-claim-status" refresh={R} done="Saved."
          fields={[{ name: 'claim_status', label: 'Status', type: 'select', value: x.claim.status ?? '', options: [['', 'Not set'], ...(Object.entries(CLAIM_STATUS) as Array<[string, string]>)] },
            { name: 'claim_status_note', label: 'Note (optional)', value: x.claim.status_note }]} />
        {/* REQ-1207: a saved adjuster of this insurer fills the name, email and phone */}
        {x.adjusters?.length ? <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Use a saved adjuster" variant="quiet" title="The insurer's adjusters" testId="ins-pick-adjuster" refresh={R} done="Saved."
          fields={[{ name: 'adjuster_id', label: 'Adjuster', type: 'select', required: true, options: x.adjusters.map((a) => [a.id, [a.name, a.email, a.phone].filter(Boolean).join(', ')] as [string, string]) }]} /> : null}</div>
      <Kv rows={[['Insurer', x.claim.insurer], ['Claim number', x.claim.claim_number ?? 'not given'],
        ['Adjuster', <Person key="a" name={x.claim.adjuster_name} email={x.claim.adjuster_email} phone={x.claim.adjuster_phone} />],
        ...(x.claim.insurer_claims_phone ? [['Insurer\'s claims phone', <Person key="cp" name={null} email={null} phone={x.claim.insurer_claims_phone} />] as [string, ReactNode]] : []),
        ['At fault', <span key="f" data-testid="ins-at-fault">{x.claim.at_fault ? AT_FAULT[x.claim.at_fault] : 'not recorded'}{x.claim.outcome ? `; own car ${OUTCOME[x.claim.outcome]!.toLowerCase()}` : ''}</span>],
        ['Renter', <Person key="r" name={x.renter.name} email={x.renter.email} phone={x.renter.phone} />],
        ['The insurer pays', b.bill_to === 'split' ? 'The rental only' : 'The rental and the fees'],
        ['Referral partner', x.referral_partner?.name ?? 'None'],
        ...(b.notes ? [['Notes', b.notes] as [string, string]] : [])]} />
      {x.partners && <Act action="referral_partner_credit" payload={{ booking: n }} label="Change the referral partner" variant="quiet" testId="ins-partner" refresh={R} done="Saved. The partner's kickback and the sourcer's commission follow."
        fields={[{ name: 'partner', label: 'Referral partner', type: 'select', value: x.referral_partner?.id ?? '', options: [['', 'None'], ...x.partners.map((o) => [o.id, o.name] as [string, string])] },
          { name: 'reason', label: 'Why', type: 'text', required: true }]} />}
    </Card>

    <Card title="Car and dates" testId="ins-car" aside={<span className="ins-actions">
      <Act ops action="insurer_rental_extend" payload={{ booking: n }} label="Extend" title="Move the return" testId="ins-extend" refresh={R} done="Extended. The invoice's next version has the new figures."
        fields={[{ name: 'return_at', label: 'New return', type: 'datetime', required: true, value: b.return_at }, { name: 'reason', label: 'Reason', value: 'The insurer extended the rental' },
          // REQ-975: every extension is a new authorization line
          { name: 'authorized_days', label: 'Days authorized in all', type: 'number', min: 1, max: 400, hint: 'Empty: the days of the new dates' },
          // REQ-1496: the day the renter is told
          { name: 'authorized_through', label: 'Last day covered', type: 'date', hint: 'With days typed: the day the insurer said. The renter is told it' },
          { name: 'daily_rate_cents', label: 'Daily rate authorized', type: 'money', value: x.rates?.authorized.daily_rate_cents ?? b.authorized_daily_rate_cents, hint: 'Empty: unchanged' },
          { name: 'authorized_on', label: 'Authorized on', type: 'date', value: today() }, { name: 'authorization_reference', label: 'Authorization reference (optional)' }]} />
      {/* REQ-1206: the car the renter drives, from the fleet: its owner is paid; the insurer's paperwork keeps the vehicle authorized */}
      {cars.length && money && (b.status === 'confirmed' || b.status === 'on_rent') ? <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Change the car driven" title="The car of the fleet the renter drives" testId="ins-car-driven" refresh={R}
        done="Saved. The rental is on the car driven; the insurer's paperwork keeps the vehicle authorized."
        fields={[{ name: 'vehicle_id', label: 'Car driven', type: 'car', required: true, options: cars.filter((c) => !c.retired).map((c) => [c.id, `${c.name}${c.plate ? ` (${c.plate})` : ''}`] as [string, string]) },
          // REQ-1279: the renter changed cars part way: each owner is credited for their own days
          ...(b.status === 'on_rent' && !x.car.outside_fleet ? [{ name: 'driven_from', label: 'From (the day the renter got this car)', type: 'date' as const, hint: x.cars_driven && x.cars_driven.length > 1 ? 'Empty, with the car before: takes the last recorded change back' : 'Empty: this car since pickup' }] : []),
          { name: 'bypass', label: 'Calendar and owner', type: 'select', value: x.car.outside_fleet ? 'false' : String(b.bypass), options: [['false', 'On the calendar, the owner is paid'], ['true', 'Off the calendar, not the owner\'s revenue']] }]} /> : null}
      {!x.car.outside_fleet && <Act ops action="insurer_rental_update" payload={{ booking: n, bypass: !b.bypass }} testId="ins-bypass-switch" refresh={R}
        label={b.bypass ? 'Put on the calendar' : 'Take off the calendar'} done="Saved."
        confirm={b.bypass ? 'Put the rental back on the calendar and show it to the owner (they are told as for any booking).' : 'Take the rental off the calendar and hide it from the owner: no owner notice.'} />}
      {x.car.outside_fleet && <Act ops action="insurer_rental_update" payload={{ booking: n }} nest="car" label="Edit the car" title="The car not in the fleet" testId="ins-edit-car" refresh={R} done="Saved."
        fields={[{ name: 'year', label: 'Year', type: 'number', value: x.car.year, required: true }, { name: 'make', label: 'Make', value: x.car.make, required: true },
          { name: 'model', label: 'Model', value: x.car.model, required: true }, { name: 'plate', label: 'Plate', value: x.car.plate }]} />}</span>}>
      {x.car_check?.open ? <div className="alert alert--warn" role="status" data-testid="ins-car-differs"><div className="stack">
        <span><b>The insurer has another car:</b> {x.car_check.named.join(', ')}. Nothing with that car is sent until they know it was the {x.car_check.driven.join(', then the ')}.</span>
        <span className="ins-actions"><Act ops action="insurer_rental_update" payload={{ booking: n, car_told: x.car_check.driven.join(', ') }} label="They were told" title={`The insurer was told the car driven: ${x.car_check.driven.join(', ')}`} testId="ins-car-told" refresh={R} done="Saved. The invoice can be sent."
          fields={[{ name: 'car_told_on', label: 'Told on', type: 'date', required: true, value: today() }, { name: 'car_told_how', label: 'How, and who was told', required: true, hint: 'For example: email to the adjuster, or a call and the name. Being asked to bill another car does not count.' }]} /></span>
      </div></div> : null}
      <Kv rows={[x.cars_driven && x.cars_driven.length > 1
        ? ['Cars driven', <span key="cd" className="stack" data-testid="ins-cars-driven">{/* order: the cars of one rental in turn */ /* cars: one rental */ x.cars_driven.map((c) => <span key={c.from}>{c.car}, from {d(c.from)}: {c.days} day{c.days === 1 ? '' : 's'}</span>)}</span>] as [string, ReactNode]
        : ['Car driven', `${x.car.name}${x.car.plate ? `, ${x.car.plate}` : ''}${x.car.outside_fleet ? ' (not in the fleet)' : ''}`] as [string, ReactNode],
        ['The insurer authorized', <span key="a" data-testid="ins-authorized-vehicle">{b.authorized_vehicle || b.authorized_class_label ? [b.authorized_vehicle, b.authorized_class_label ? `${b.authorized_class_label} class` : null].filter(Boolean).join(', ') : 'the car driven'}</span>],
        ...(x.car_check?.differs && x.car_check.told ? [['The insurer was told', <span key="ct" data-testid="ins-car-told-on">{d(x.car_check.told.on)}: {x.car_check.told.how}{x.car_check.told.by ? ` (${x.car_check.told.by})` : ''}</span>] as [string, ReactNode]] : []),
        ['Pickup', t(b.pickup_at)], ['Return', <span key="r" data-testid="ins-return">{t(b.return_at)}</span>], ['Booking', <Badge key="s" s={b.status} />],
        ['Calendar and owner', <span key="c" data-testid="ins-bypass-state">{b.bypass ? 'Off the calendar, no owner notices' : 'On the calendar, shown to the owner'}{b.counts_for_owner === false ? ', not the owner\'s revenue' : b.counts_for_owner ? ', the owner is paid' : ''}</span>]]} />
      {x.car.outside_fleet ? <p className="small muted" data-testid="ins-outside-note">A car typed in has no owner to pay. If the renter drives a car of the fleet, use Change the car driven and keep the insurer&apos;s vehicle as the vehicle authorized.</p> : null}
    </Card>

    {money && x.rates ? <RatesCard r={x.rates} n={n} refresh={R} classes={x.classes ?? []} /> : null}
    {money ? null : <p className="small muted" data-testid="ins-money-hidden">Finance, customer service or an Admin handles the invoice and payments.</p>}
    </div>

    {money ? <><div className="ins-part" hidden={tab !== 'invoice'} data-testid="ins-part-invoice">
    <Card title={i ? `Invoice ${i.invoice_number}` : 'Invoice'} testId="ins-invoice"
      aside={i ? <span className="ins-actions"><Badge s={i.status} />{i.version ? <span className="small muted">{i.version} version{i.version === 1 ? '' : 's'} sent</span> : null}
        <a className="link small" href={`/files/insurer_invoice/${i.id}`} data-testid="ins-invoice-pdf">View PDF (latest)</a>
        {packReady ? <a className="link small" href={`/files/insurer-pack/${encodeURIComponent(n)}?download=1`} data-testid="ins-pack-pdf">Agreement and invoice (one PDF)</a> : null}</span> : null}>
      {x.rates?.difference.above_authorized ? <p className="alert alert--warn small" role="status" data-testid="ins-invoice-above"><span>The rental line is above what the insurer authorized: see Authorized and billed before you send.</span></p> : null}
      <p className="small">Every field is yours to change. Send it as an estimate (it bills nothing) or as the invoice, as often as needed: each send is a version, kept as sent, with what changed.</p>
      <InvoiceEditor booking={n} working={i?.working ?? x.from_booking} current={i && i.version ? i.current : null} hstBps={b.hst_bps} status={i?.status ?? null}
        sentVersions={i?.version ?? 0} mayMoney={x.may_money} fromBooking={x.from_booking} adjusterEmail={x.claim.adjuster_email ?? x.claim.insurer_billing_email} feeOptions={x.fee_options ?? []} />
    </Card>

    <Card title="Versions sent" testId="ins-versions">
      {x.versions.length ? <ol className="ins-versions">{/* order: the newest version first (reversed here) */ [...x.versions].reverse().map((v) => {
        const prev = x.versions.filter((p) => p.version < v.version).pop() ?? null;
        const changes = diffVersions(prev?.snapshot ?? null, v.snapshot);
        return (<li key={v.id} data-testid="ins-version">
          <div className="ins-actions"><b>Version {v.version}: {v.kind === 'estimate' ? 'estimate' : 'invoice'}</b><span>{$(v.snapshot.total_cents)}</span>
            <span className="small muted">{t(v.sent_at)}{v.sent_by ? `, by ${v.sent_by}` : ''}{v.emailed_to ? `, to ${v.emailed_to}` : ', sent another way'}</span>
            <a className="link small" href={`/files/insurer_invoice/${i?.id}:v${v.version}`} data-testid="ins-version-pdf">PDF</a>
            {i && <FaxVersion booking={n} version={v.version} invoiceId={i.id} invoiceNumber={i.invoice_number} claim={x.claim.claim_number} kind={v.kind === 'estimate' ? 'estimate' : 'invoice'} mayMoney={x.may_money} />}</div>
          {prev ? changes.length ? <ul className="ins-diff" data-testid="ins-version-diff">{changes.map((c) => <li key={c.label}><span>{c.label}</span><span><del>{c.before}</del> to <ins>{c.after}</ins></span></li>)}</ul>
            : <p className="small muted">The same as version {prev.version}.</p> : null}
          {/* 5204 (REQ-136): delivered means sent with no bounce in 24 hours (the provider gives no receipt) */}
          {!!v.delivery?.length && <ul className="ins-diff" data-testid="ins-version-delivery">{v.delivery.map((d, k) => <li key={k}><span>{d.to}{d.fallback ? ' (claims email, sent again)' : ''}</span>
            <span><Badge s={d.status} />{d.status === 'delivered' ? <span className="small muted"> no bounce in 24 hours</span> : null}{d.reason ? <span className="small"> {d.reason}</span> : null}</span></li>)}</ul>}
          {v.bounced_at && <p className="alert alert--warn small" role="status" data-testid="ins-version-bounced"><span>Bounced {t(v.bounced_at)}: {v.bounce_reason}. {v.fallback_to ? `Sent again to ${v.fallback_to}.` : 'No other claims email on file: an Admin To do has the allowlist request.'}</span></p>}
        </li>);
      })}</ol> : <p className="small muted">Nothing sent yet.</p>}
    </Card>

    </div>

    <div className="ins-part" hidden={tab !== 'payment'} data-testid="ins-part-payment">
    <Card title="Getting paid" testId="ins-money">
      <Kv rows={[...(i ? [['Invoice number', <span key="n" data-testid="ins-invoice-number">{i.invoice_number}{x.booking_invoice_number && x.booking_invoice_number !== i.invoice_number
          ? <span className="small ins-flag"> The booking says {x.booking_invoice_number}</span> : null}</span>] as [string, ReactNode]] : []),
        ['Billed', i && i.status !== 'draft' ? $(i.total_cents) : 'not invoiced yet'], ['Approved by the adjuster', i?.approved_cents == null ? 'not yet' : $(i.approved_cents)],
        ['Paid', <span key="p" data-testid="ins-paid">{$(i?.paid_cents ?? 0)}</span>], ['Balance', <span key="b" data-testid="ins-balance">{sentInvoice ? $(i!.balance_cents) : $(0)}</span>],
        ...(i?.aging_days != null ? [['Aging', `${i.aging_days} days since the invoice`] as [string, string]] : []),
        ...(i?.negotiating_at ? [['Negotiating', `${d(i.negotiating_at)}: ${i.negotiation_note ?? ''}`] as [string, string]] : []),
        ...(i?.written_off_cents ? [['Written off', `${$(i.written_off_cents)}: ${i.written_off_reason ?? ''}`] as [string, string]] : [])]} />
      {i && <div className="ins-actions"><Act ops action="insurer_invoice_number_sync" payload={{ booking: n }} label="Match invoice numbers" variant="quiet" title="Match the invoice number to the booking" testId="ins-match-number" refresh={R}
        done="The invoice number matches the booking." fields={[{ name: 'invoice_number', label: 'Invoice number on the booking', required: true, value: x.booking_invoice_number ?? i.invoice_number,
          hint: 'The invoice and every copy of it take this number. A number another invoice has is refused.' }]} /></div>}
      {x.payments.length > 0 && <ul className="ins-history" data-testid="ins-payments">{newestFirst(x.payments, 'at').map((p, k) => <li key={k}><time>{d(p.at)}</time>{$(p.amount_cents)} by {METHOD[p.method] ?? p.method}</li>)}</ul>}
      {x.may_money && i?.status === 'written_off' ? <div className="ins-actions">
        <p className="small" data-testid="ins-written-off">This invoice is written off{i.written_off_reason ? `: ${i.written_off_reason}` : ''}.</p>
        <Act ops action="insurer_money" payload={{ booking: n, action: 'undo_write_off' }} label="Undo the write-off" variant="primary" title={`Owed again: ${$(i.balance_cents)}`} testId="ins-undo-write-off" refresh={R} done="The invoice is open again."
          fields={[{ name: 'reason', label: 'Why', required: true }]} />
      </div> : null}
      {x.may_money && sentInvoice ? <div className="ins-actions">
        <Act ops action="insurer_money" payload={{ booking: n, action: 'payment', client_id: `pay:${i!.id}:${i!.version}:${i!.paid_cents}` }} label="Record a payment" variant="primary" title="Money received from the insurer" testId="ins-pay" refresh={R} done="Payment recorded."
          fields={[{ name: 'amount_cents', label: 'Amount received', type: 'money', required: true, value: i!.balance_cents },
            { name: 'method', label: 'How', type: 'select', required: true, value: 'cheque', options: [['cheque', 'Cheque'], ['e_transfer', 'e-Transfer'], ['direct_deposit', 'Direct deposit']] },
            // REQ-1009: an insurer is never emailed a payment receipt
            { name: 'reference', label: 'Reference (cheque or transfer number)' }, { name: 'received_on', label: 'Received on', type: 'date', value: today() }]} />
        <Act ops action="insurer_money" payload={{ booking: n, action: 'approved' }} label="Approved amount" title="What the adjuster approved" testId="ins-approved" refresh={R} done="Saved."
          fields={[{ name: 'amount_cents', label: 'Approved', type: 'money', required: true, value: i!.approved_cents ?? i!.total_cents }, { name: 'note', label: 'Note' }]} />
        <Act ops action="insurer_money" payload={{ booking: n, action: 'negotiating', negotiating: !i!.negotiating_at }} label={i!.negotiating_at ? 'End the negotiation' : 'Negotiating'} testId="ins-negotiating" refresh={R} done="Saved."
          {...(i!.negotiating_at ? { confirm: 'The adjuster no longer disputes the invoice.' } : { title: 'What the adjuster disputes', fields: [{ name: 'note', label: 'What is disputed', type: 'textarea' as const, required: true }] })} />
        <Act ops action="insurer_money" payload={{ booking: n, action: 'write_off' }} label="Write off the rest" variant="danger" title={`Write off ${$(i!.balance_cents)}`} testId="ins-write-off" refresh={R} done="Written off."
          fields={[{ name: 'reason', label: 'Reason', required: true }]} />
      </div> : x.may_money && i?.status === 'draft' ? <div className="ins-actions">
        <p className="small muted">Send the invoice first: payments, the approved amount and write-offs go on a sent invoice.</p>
        {/* REQ-1009: an insurer that paid an invoice we never sent (CAA, Dec 11) */}
        <Act ops action="insurer_money" payload={{ booking: n, action: 'payment', settle_draft: true, client_id: `settle:${i.id}` }} label="Paid without the invoice: record it" title="Money received for an invoice never sent" testId="ins-settle-draft" refresh={R} done="Payment recorded. Nothing was emailed."
          fields={[{ name: 'amount_cents', label: 'Amount received', type: 'money', required: true, value: i.total_cents },
            { name: 'method', label: 'How', type: 'select', required: true, value: 'cheque', options: [['cheque', 'Cheque'], ['e_transfer', 'e-Transfer'], ['direct_deposit', 'Direct deposit']] },
            { name: 'reference', label: 'Reference (cheque or transfer number)' }, { name: 'received_on', label: 'Received on', type: 'date', value: today() }]} />
      </div> : x.may_money ? i ? null : <p className="small muted">Send the invoice first: payments, the approved amount and write-offs go on a sent invoice.</p> : <p className="small muted">Finance or an Admin records payments.</p>}
    </Card>

    <Card title="Cheque" testId="ins-cheque" aside={<span className="ins-actions">
      <Act ops action="insurer_rental_update" payload={{ booking: n }} label={x.cheque?.mailed_on ? 'Change the mailed date' : 'Mark the cheque mailed'} variant="quiet" title="The day the insurer mailed the cheque" testId="ins-cheque-mailed" refresh={R} done="Saved."
        fields={[{ name: 'cheque_mailed_on', label: 'Mailed on (empty to clear)', type: 'date', value: x.cheque?.mailed_on ?? today() }]} />
      {x.may_money && !x.cheque?.arrived_on && i && ['sent', 'part_paid', 'paid'].includes(i.status) ? <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Mark the cheque arrived and paid" variant="primary" title="The cheque arrived" testId="ins-cheque-arrived" refresh={R} done="Recorded as a payment."
        fields={[{ name: 'cheque_arrived_on', label: 'Arrived on', type: 'date', required: true, value: today() },
          ...(i.status === 'paid' ? [] : [{ name: 'cheque_amount_cents', label: 'Amount of the cheque', type: 'money' as const, required: true, value: i.balance_cents }, { name: 'cheque_reference', label: 'Cheque number' }])]} /> : null}</span>}>
      <Kv rows={[['Mailed', x.cheque?.mailed_on ? d(x.cheque.mailed_on) : 'not yet'], ['Arrived', x.cheque?.arrived_on ? d(x.cheque.arrived_on) : 'not yet'],
        ['Invoice', i && i.status !== 'draft' ? (i.status === 'paid' ? 'Paid' : `Owed ${$(i.balance_cents)}`) : 'not invoiced yet']]} />
      {!x.may_money ? <p className="small muted">Finance or an Admin marks the cheque arrived: it records the payment.</p> : null}
    </Card>
    </div></> : null}

    <div className="ins-part" hidden={tab !== 'notes'} data-testid="ins-part-notes">
    {/* REQ-1207: what the adjuster and the insurer wrote (rent@ inbox) */}
    <Card title="Emails with the adjuster" testId="ins-adjuster-emails">
      {x.adjuster_emails?.length ? <ul className="ins-history">{newestFirst(x.adjuster_emails, 'at').map((e) => <li key={e.id}><time>{t(e.at)}</time><b>{e.subject || '(no subject)'}</b>
        <span className="muted">, {e.from}</span><details><summary className="small">Read</summary><p className="small">{e.excerpt}</p></details></li>)}</ul>
        : <p className="small muted">No email from {x.claim.adjuster_email ?? 'the adjuster'} yet.</p>}
    </Card>

    <Card title="Notes" testId="ins-notes" aside={<Act ops action="insurer_rental_update" payload={{ booking: n }} label="Add a note" title="A note on this rental" testId="ins-add-note" refresh={R} done="Note added."
      fields={[{ name: 'add_note', label: 'Note', type: 'textarea', required: true }]} />}>
      {x.notes?.length ? <ul className="ins-history" data-testid="ins-note-list">{newestFirst(x.notes, 'at').map((o) => <li key={o.id}><time>{t(o.at)}</time>{o.body}{o.by ? <span className="muted">, {o.by}</span> : null}</li>)}</ul> : <p className="small muted">No notes yet.</p>}
    </Card>

    <Card title="History" testId="ins-history">
      {x.history.length ? <ul className="ins-history">{newestFirst(x.history, 'at').map((h, k) => <li key={k}><time>{t(h.at)}</time>{h.note}{h.by ? <span className="muted">, {h.by}</span> : null}</li>)}</ul> : <p className="small muted">Nothing yet.</p>}
    </Card>
    </div>
  </>);
}

/** A person of the claim: the name, then a number that dials and an address that opens an email. */
function Person({ name, email, phone }: { name: string | null; email: string | null; phone: string | null }) {
  if (!name && !email && !phone) return <>not given</>;
  const dial = dialHref(phone); const [num = '', ext] = (phone ?? '').split(/\s*(?:x|ext\.?)\s*/i);
  const shown = dial ? `${formatPhone(num)}${ext ? ` ext ${ext}` : ''}` : phone;
  return (<span className="stack">{name ? <span>{name}</span> : null}{phone ? dial ? <a className="link" href={dial}>{shown}</a> : <span>{phone}</span> : null}
    {email ? <a className="link" href={`mailto:${email}`}>{email}</a> : null}</span>);
}

const td = (iso: string | null | undefined) => (iso ? d(iso) : 'not recorded');

// REQ-975 (6568): what the insurer authorized, what we entered and bill, and the gap, side by side, then every authorization.
// The agreement prints the authorized figures (the booking's); the invoice prints the entered ones (its rental line).
function RatesCard({ r, n, refresh, classes }: { r: NonNullable<InsRental['rates']>; n: string; refresh: string[]; classes: Array<{ code: string; label: string }> }) {
  const a = r.authorized, e = r.entered, rows = compareRows(r), [rate, days, total] = rows, warn = aboveWarning(r);
  return (
    <Card title="Authorized and billed" testId="ins-rates" tone={warn ? 'warn' : undefined} aside={<Act ops action="insurer_rental_update" payload={{ booking: n, record_authorization: true }}
      label="Record an authorization" title="What the insurer authorized" testId="ins-record-auth" refresh={refresh} done="Recorded. The invoice's next version follows a new rate or new days."
      fields={[{ name: 'authorized_vehicle', label: 'Vehicle authorized (empty: the car driven)', value: a.vehicle ?? '', placeholder: '2023 Audi Q7 or similar' },
        { name: 'authorized_class', label: 'Class authorized (its rate sheet)', type: 'select', value: a.class_code ?? '', options: [['', 'The class of the car driven'], ...classes.map((c) => [c.code, c.label] as [string, string])] },
        { name: 'authorized_daily_rate_cents', label: 'Daily rate authorized', type: 'money', value: a.daily_rate_cents },
        { name: 'authorized_days', label: 'Days authorized in all', type: 'number', min: 1, max: 400, value: a.days },
        { name: 'authorized_through', label: 'Last day covered', type: 'date', hint: 'The day the insurer said. The renter is told it' },
        { name: 'authorized_on', label: 'Authorized on', type: 'date', required: true, value: today() },
        { name: 'authorization_reference', label: 'Authorization reference (optional)' }, { name: 'authorization_note', label: 'Note (optional)' }]} />}>
      {r.budget?.over ? <p className="alert alert--warn small" role="alert" data-testid="ins-budget-over"><span>The invoice ({$(r.budget.billed_cents)}) is over the policy&apos;s rental budget ({$(r.budget.budget_cents ?? 0)}).</span></p> : null}
      {warn ? <p className="alert alert--warn small" role="alert" data-testid="ins-rates-above"><span>{warn}</span></p> : null}
      {a.unrecorded ? <p className="small muted" data-testid="ins-rates-unrecorded">The booking&apos;s authorized figures were changed without an authorization record. Record an authorization to date it.</p> : null}
      <div className="ins-grid">
        <section data-testid="ins-rates-authorized"><h3 className="small"><b>Authorized by the insurer</b></h3>
          <Kv rows={[['Vehicle', a.vehicle ?? 'the car driven'], ['Daily rate', rate.authorized], ['Days', days.authorized], ['Total', total.authorized],
            ['Authorized on', td(a.authorized_on)], ['Reference', a.reference ?? 'not recorded'],
            ['Policy rental budget', <span key="bg" data-testid="ins-budget">{r.budget?.budget_cents == null ? 'not given' : `${$(r.budget.budget_cents)}, ${$(r.budget.left_cents ?? 0)} left`}</span>]]} />
            <Act ops action="insurer_rental_update" payload={{ booking: n }} label="Set the budget" variant="quiet" title="The policy's rental budget" testId="ins-set-budget" refresh={refresh} done="Saved."
              fields={[{ name: 'rental_budget_cents', label: 'Rental budget (HST included; empty clears it)', type: 'money', value: r.budget?.budget_cents }]} /></section>
        <section data-testid="ins-rates-entered"><h3 className="small"><b>Entered and billed by us</b></h3>
          <Kv rows={[['Daily rate', rate.entered], ['Days', days.entered], ['Total billed', total.entered],
            ['From', `${ENTERED_SOURCE[e.source] ?? e.source}${e.invoice_number ? `, ${e.invoice_number}` : ''}`],
            ['Last version sent', r.last_sent ? `${r.last_sent.kind} ${r.last_sent.version}, ${$(r.last_sent.total_cents)} with fees and HST` : 'none']]} /></section>
        <section data-testid="ins-rates-difference"><h3 className="small"><b>Difference (entered minus authorized)</b></h3>
          <Kv rows={rows.map((x) => [x.k === 'Total (rate x days)' ? 'Total' : x.k, <span key={x.k} className={x.above ? 'ins-late' : undefined}>{x.gap || 'a side is not given'}</span>] as [string, ReactNode])} /></section>
      </div>
      <h3 className="small"><b>Authorizations</b></h3>
      {r.history.length ? <ul className="ins-history" data-testid="ins-auth-history">{/* cars: one rental */ newestFirst(r.history, 'at').map((h) => <li key={h.id}><time>{td(h.authorized_on)}</time>
        {AUTH_KIND[h.kind]}: {h.vehicle ? `${h.vehicle}, ` : ''}{h.daily_rate_cents == null ? 'no rate' : `${$(h.daily_rate_cents)} a day`}, {h.days == null ? 'days not given' : `${h.days} day${h.days === 1 ? '' : 's'}`}
        {h.total_cents == null ? '' : ` (${$(h.total_cents)})`}{h.return_at ? `, return ${t(h.return_at)}` : ''}{h.reference ? `, reference ${h.reference}` : ''}{h.note ? `: ${h.note}` : ''}
        {h.by ? <span className="muted">, {h.by}</span> : null}</li>)}</ul> : <p className="small muted">No authorization recorded yet.</p>}
      <p className="small muted">The rental agreement prints the authorized figures; the invoice prints the entered ones and the vehicle authorized.</p>
    </Card>
  );
}
