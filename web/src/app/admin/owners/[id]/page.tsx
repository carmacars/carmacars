import { newestFirst } from '@/lib/sort';
import { notFound } from 'next/navigation';
import { ReachCard } from '@/features/admin/ReachCard';
import type { Reach } from '@/features/phone/alerts';
import { pageMeta } from '@/features/seo/meta';
import { money, pct } from '@/lib/format';
import { Back, Dl } from '@/features/portal/Blocks';
import { day, monthOf } from '@/features/owner/Blocks';
import { invoiceStatus, invoiceTitle, METHOD_LABEL, MODE_LABEL, ONBOARDING_STATUS, PAY_METHOD_LABEL } from '@/features/owner/types';
import { IssueInvoices, PendingTerms, SendLinkForm, TermsForm, TrackerActions } from '@/features/admin/AdminForms';
import { Act } from '@/features/admin/Act';
import { ShareholderToggle } from '@/features/admin/ShareholderToggle';
import { InviteRecordButton, PasswordLinkButton } from '@/features/admin/AccountTools';
import { ViewAsButton } from '@/features/admin/ViewAs';
import { PayoutForm } from '@/features/owner/OwnerForms';
import { moneyAutoUnconfirmed } from '@/server/money-auto-view';
import { adminOwner, requireAdmin } from '@/server/admin/data';
import { adminRead } from '@/server/admin/api';
import { Card, Table, t as at } from '@/features/admin/ui';
import { PhoneTimeline } from '@/features/phone/PhoneTimeline';
import type { PhoneTimelineData } from '@/features/phone/client';
import Link from '@/components/Link';
import { Cosigners, type CosignerRow } from '@/features/admin/LegalActions';
import { door } from '@/server/door';
import { ManualPaymentForm, ManualPaymentList, PaperSignatureList, type ManualRow, type PaperRow } from '@/features/manual/ManualRecords';
import { OwnerChecklist, type OwnerChecklistRow } from '@/features/manual/OwnerChecklist';
import { Tabs } from '@/features/admin/ui';
import { More } from '@/features/portal/Chrome';
import { InvoiceList, type InvoiceListData } from '@/features/owner-billing/InvoiceList';
import { TermsPanel, type TermsData } from '@/features/owner-billing/TermsPanel';
import { CarTermsTable, type CarTermsData } from '@/features/owner-billing/CarTerms';
import { ProfitExtras } from '@/features/profit-extras/ProfitExtras';
import { ReferralLinks, type ReferralLinksData } from '@/features/admin/ReferralLinks';
import { FleetLease, type FleetLeaseData } from '@/features/owner-agreements/FleetLease';
import { NameChangeCard } from '@/features/admin/NameChangeCard';
import { nameChangesFor } from '@/server/self-profile';
import { AgreementsChecklist, type AgreementOwner } from '@/features/owner-agreements/AgreementsChecklist';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import { PrepPanel, type PrepList } from '@/features/field-portal/FleetPanels';
import { OnboardingPhotos } from '@/features/onboarding/OnboardingPhotos';
import { GovernmentForms } from '@/features/onboarding/GovernmentForms';
import { VinList } from '@/features/onboarding/VinList';
import { onboardingData } from '@/server/onboarding';
import { OwnerMoneyView } from '@/features/owner-money/OwnerMoneyView';
import { adminLinks, showOf } from '@/features/owner-money/ledger';
import { ownerMoneyFor } from '@/server/owner/data';
import { SignGate } from '@/features/owner-path/SignGate';
import { StageTracker } from '@/features/owner-stages/StageTracker';
import type { Stages } from '@/features/owner-stages/model';
import type { SignStatus } from '@/features/owner-path/path';
import { OnboardingMethod } from '@/features/owner-path/OnboardingMethod';
import { ForecastPanel } from '@/features/owner/Forecast';
import { LeavingCard, type LeavingData } from '@/features/admin/LeavingCard';
import type { OwnerForecast } from '@/features/owner/forecast';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner', path: '/admin/owners', noindex: true, description: 'An owner application.' });

const TERMS_OPEN = ['intake', 'terms_set'];
const ISSUABLE = ['terms_set', 'documents_sent', 'documents_signed'];
const yes = (v: unknown) => (v ? 'Yes' : 'No');

// One owner (04-owner.md section 4, the parts needed for billing today): what the owner entered, the
// terms per vehicle (the standard grid by default), the upfront invoices, payments and links.
export default async function AdminOwner({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user }, { id }, sp] = await Promise.all([requireAdmin('/admin/owners'), params, searchParams]);
  const d = await adminOwner(user, id);
  // REQ-1446: an account nobody at CarmaCars has confirmed is never paid by the checklist
  const unconfirmed = d ? await moneyAutoUnconfirmed(user.id, d.owner.id).catch(() => null) : null;
  // 0204: how the owner's fees are paid (bank debit, or taken from the revenue statement)
  const fees = await door<{ fees_paid_from: 'debit' | 'statement' } | null>(user.id, 'ops_read', 'owner_fees_paid_from', { owner: id }).catch(() => null);
  // REQ-479 (5614): the first fees are requested from the owner unless this owner's terms say payout deduction
  const first = await door<{ first_fees_from: 'request' | 'payout' } | null>(user.id, 'ops_read', 'owner_first_fees_from', { owner: id }).catch(() => null);
  // 0205: the agreement set picked by the pay model (the flat-rate set flagged while it awaits the lawyer's OK)
  const set = await door<{ pay_model: string; variant: string | null; status: string | null; awaiting_lawyer: boolean } | null>(user.id, 'ops_read', 'owner_agreement_set', { owner: id }).catch(() => null);
  // 0340: who sourced the owner (only an Admin changes it, with a reason)
  const src = await door<{ staff_id: string | null; name: string | null; via: string | null; options: Array<{ id: string; name: string }> } | null>(user.id, 'admin_read', 'owner_sourced', { owner_id: id }).catch(() => null);
  // r50 hotfix2 (5113): Instant booking on or off for all of this owner's cars (REQ-1513: a partner's or a sample car never has it, so an owner with only those has no switch)
  const ib = await door<{ instant_book_off: boolean; request_only?: boolean } | null>(user.id, 'admin_read', 'owner_instant_book', { owner_id: id }).catch(() => null);
  if (!d) notFound();
  const nameChanges = await nameChangesFor(user.id, { owner_id: id });
  // the tabs of 0067: Overview (as before), Terms (negotiated per owner and car), Invoices (every invoice, drafts included)
  // REQ-1175: Invoices became Money, the owner's own money view (the same numbers and lines the owner sees) with the
  // invoice editor under it; ?tab=invoices opens it
  const tab = sp.tab === 'invoices' || sp.tab === 'money' ? 'money' : sp.tab === 'terms' || sp.tab === 'profit' || sp.tab === 'records' ? sp.tab : 'overview';
  const tabs: Array<[string, string, number?]> = [[`/admin/owners/${id}`, 'Overview'], [`/admin/owners/${id}?tab=terms`, 'Terms'], [`/admin/owners/${id}?tab=money`, 'Money', d.invoices.length], [`/admin/owners/${id}?tab=profit`, 'Kickbacks and repairs'], [`/admin/owners/${id}?tab=records`, 'Records']];
  const head = (
    <>
      <NameChangeCard items={nameChanges} refresh={[`/admin/owners/${id}`]} />
      <Back href="/admin/owners">Owner applications</Back>
      <header className="stack"><p className="pt-kicker">{[...d.applications.map((a) => a.application_number), d.owner.owner_type === 'corporation' ? 'Corporation' : 'Individual'].filter(Boolean).join(' · ')}</p><h1 className="d2">{d.owner.legal_name}</h1>
        <p className="muted">{[d.owner.email, d.owner.phone].filter(Boolean).join(' · ')}</p>
        {set?.variant === 'fleet_lease' && <p className="small" data-testid="owner-agreement-set">Agreements: the fleet lease set (Fleet Supplier Lease Agreement, {set.status === 'signed' ? 'signed' : 'waiting for the supplier\'s signature'})</p>}
        {set?.variant === 'flat_rate' && <p className="small" data-testid="owner-agreement-set">Agreements: the flat-rate set (Flat-Rate Vehicle Enrollment Agreement, {set.status === 'signed' ? 'signed' : 'waiting for the owner\'s signature'}){set.awaiting_lawyer ? <> <span className="badge badge--outline" data-testid="flat-rate-lawyer">Awaiting lawyer OK</span></> : null}</p>}
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}><Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/owners/add-car?owner=${id}`} data-testid="owner-add-car">Add another car</Link>
          <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/invoices/new?owner=${id}`} data-testid="owner-new-invoice">New invoice</Link>
          <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/send-to-sign" data-testid="owner-send-to-sign">Send a PDF to sign</Link>
          <Act ops action="account_email_change" payload={{ owner: id }} label="Change sign-in email" title="Change the owner's sign-in email" testId="owner-signin-email" submitLabel="Change and send the link"
            done="The sign-in email is changed and a set-password link is on its way." fields={[{ name: 'email', label: 'New sign-in email', type: 'email', required: true, hint: 'The same sign-in and the same data move to this address. The owner gets a link to set a password there.' },
              { name: 'reason', label: 'Why', type: 'text', required: true, placeholder: 'The owner asked for a new address' }]} />
          {fees && <Act ops action="owner_fees_paid_from" payload={{ owner: id }} label={`Fees: ${fees.fees_paid_from === 'statement' ? 'taken from revenue statement' : 'bank debit'}`} title="How fees are paid" testId="owner-fees-paid-from"
            submitLabel="Save" done="Saved." fields={[{ name: 'fees_paid_from', label: 'How fees are paid', type: 'select', required: true, value: fees.fees_paid_from,
              options: [['debit', 'Bank debit'], ['statement', 'Take from revenue statement']],
              hint: 'Take from revenue statement: no debit; each invoice is paid from the next owner statement as far as the payout goes, the rest on the next one. Still owing 2 months after billing, it goes back to the bank debit and you get a task.' }]} />}
          {first && <Act ops action="owner_first_fees_from" payload={{ owner: id }} label={`First fees: ${first.first_fees_from === 'payout' ? 'deducted from payouts' : 'owner is asked to pay'}`} title="How the first fees are collected" testId="owner-first-fees-from"
            submitLabel="Save" done="Saved." refresh={[`/admin/owners/${id}`]} fields={[{ name: 'first_fees_from', label: 'First and last month fees', type: 'select', required: true, value: first.first_fees_from,
              options: [['request', 'Ask the owner to pay (default)'], ['payout', 'Deduct from payouts']], hint: 'Only choose Deduct from payouts when this owner\'s terms say so. Fees after the first month are charged on the 15th; a missed one comes out of the next month\'s revenue.' }]} />}
          {src && <Act action="owner_sourced_set" payload={{ owner_id: id }} label={`Sourced by: ${src.name ?? 'nobody'}`} title="Who sourced this owner" testId="owner-sourced-by" submitLabel="Save"
            done="Saved." refresh={[`/admin/owners/${id}`, '/admin/money/commissions']} fields={[{ name: 'staff_id', label: 'Sourced by', type: 'select', value: src.staff_id ?? '',
              options: [['', 'Nobody (CarmaCars)'], ...src.options.map((o): [string, string] => [o.id, o.name])], hint: 'Only an Admin changes this. A pending commission request of the person before is withdrawn; an approved one, with what it has not paid yet, goes to the new person.' },
              { name: 'reason', label: 'Why', type: 'text', required: true }]} />}
          {ib?.request_only && <span className="badge badge--outline" data-testid="owner-instant-book-never">Instant booking: never (by request only)</span>}
          {ib && !ib.request_only && <Act action="owner_instant_book_set" payload={{ owner_id: id }} label={`Instant booking: ${ib.instant_book_off ? 'off' : 'on'}`} title="Instant booking for this owner's cars" testId="owner-instant-book" submitLabel="Save"
            done="Saved." refresh={[`/admin/owners/${id}`, '/cars']} fields={[{ name: 'off', label: 'Instant booking', type: 'select', required: true, value: ib.instant_book_off ? 'true' : 'false',
              options: [['false', 'On: renters with a complete profile can book these cars at once'], ['true', 'Off: every booking of these cars is a request']], hint: 'Applies to all of this owner\'s cars. Partner cars and sample cars are never booked instantly.' },
              { name: 'reason', label: 'Why', type: 'text', required: true }]} />}</div></header>
      <Tabs items={tabs} current={tab === 'overview' ? `/admin/owners/${id}` : `/admin/owners/${id}?tab=${tab}`} label="Owner" />
    </>
  );
  const todayIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  // every car's own terms, editable in place (0135): on Overview and on the Terms tab
  const carTerms = tab === 'money' || tab === 'records' ? null : await door<CarTermsData>(user.id, 'ops_read', 'car_terms', { owner_id: id });
  if (tab === 'terms') {
    const [terms, refLinks, fleet, agreements, sign] = await Promise.all([door<TermsData>(user.id, 'ops_read', 'owner_terms', { owner_id: id }), door<ReferralLinksData>(user.id, 'ops_read', 'owner_referral_links', { owner: id }),
      door<FleetLeaseData>(user.id, 'ops_read', 'fleet_lease', { owner: id }), door<AgreementOwner[]>(user.id, 'ops_read', 'owner_agreements_checklist', { owner: id }).catch(() => [] as AgreementOwner[]),
      door<SignStatus>(user.id, 'ops_read', 'owner_sign_status', { owner_id: id }).catch(() => null)]);
    return <>{head}<SignGate status={sign} refresh={[`/admin/owners/${id}`]} />{sign && <OnboardingMethod cars={sign.cars} refresh={[`/admin/owners/${id}`]} />}{agreements.length > 0 && <section className="pt-card stack" data-testid="owner-agreements"><h2 className="d4">Agreements</h2><AgreementsChecklist rows={agreements} refresh={[`/admin/owners/${id}`]} /></section>}
      <CarTermsTable data={carTerms!} paths={[`/admin/owners/${id}`]} /><TermsPanel data={terms} ownerId={id} today={todayIso} /><FleetLease data={fleet} ownerId={id} /><ReferralLinks data={refLinks} ownerId={id} />
      {/* R23 (0238): the one-off fees agreed on the terms, charged to a car in one step: deducted from payouts or debited */}
      {(carTerms?.cars ?? []).length > 0 && <Card title="Charge the agreed one-off fees" testId="one-off-charge">
        <p className="small">One-off fees from this owner&apos;s terms, as one invoice for a car. Deducted from the monthly payouts until paid.</p>
        <Act action="owner_one_off_charge" label="Charge the one-off fees" variant="primary" refresh={[`/admin/owners/${id}`, '/admin/owner-money']} testId="one-off-charge-open" done="Invoice made." submitLabel="Charge"
          fields={[{ name: 'vehicle_id', label: 'Car', type: 'select', required: true, options: carTerms!.cars.map((c) => [c.vehicle_id, c.name] as [string, string]) },
            { name: 'collect_by', label: 'How it is paid', type: 'select', required: true, value: 'payout', options: [['payout', 'Deduct from payouts'], ['bank_debit', 'Bank debit on the 15th']] },
            { name: 'fees', label: 'Only these fees (their names, separated by commas; empty: all the agreed ones)', type: 'list' }]} />
      </Card>}</>;
  }
  // r29 (0581): the owner's cars' kickbacks and repair costs, and whether the owner sees them
  if (tab === 'profit') return <>{head}<ProfitExtras userId={user.id} level="owner" id={id} sp={sp} base={`/admin/owners/${id}?tab=profit`} carLink={(v) => `/admin/vehicles/${v}?tab=profit`} /></>;
  if (tab === 'money') {
    const ownerUser = d.owner.user_id ? String(d.owner.user_id) : null;
    const [list, view] = await Promise.all([door<InvoiceListData>(user.id, 'ops_read', 'owner_invoices_admin', { owner_id: id }),
      ownerUser ? ownerMoneyFor(ownerUser) : Promise.resolve({ home: null, mtd: null })]);
    const editor = <InvoiceList data={list} owner={false} newHref={`/admin/invoices/new?owner=${id}`} testId="owner-invoice-list" ownerId={id} />;
    return <>{head}{view.home
      ? <OwnerMoneyView home={view.home} mtd={view.mtd} links={adminLinks(id)} base={`/admin/owners/${id}?tab=money`} show={showOf({ show: sp.show })}
          nofees={view.home.kind === 'partner' || !!view.home.fleet_supplier}><More summary="Edit invoices and drafts" testId="owner-invoice-editor">{editor}</More></OwnerMoneyView>
      : editor}</>;
  }
  // REQ-1035: the owner's record (details, co-owners, forecast, statements, calls, documents) is its own tab
  if (tab === 'records') {
    const rec = await adminRead<{ documents: Array<Record<string, unknown>>; statements: Array<Record<string, unknown>>; payouts: Array<Record<string, unknown>>; deductions: Array<Record<string, unknown>> }>(user.id, 'owner_records', { id });
    const cosigners = await door<CosignerRow[]>(user.id, 'ops_read', 'owner_cosigners', { owner_id: id }).catch(() => [] as CosignerRow[]);
    const calls = await door<PhoneTimelineData>(user.id, 'admin_read', 'phone_timeline', { owner_id: id }).catch(() => null);
    const forecast = await door<OwnerForecast>(user.id, 'ops_read', 'owner_forecast', { owner_id: id }).catch(() => null);
    const o = d.owner;
    return (<>{head}<div className="adm-cols adm-cols--2"><div className="stack-lg">
      <section className="pt-card" aria-labelledby="adm-owner"><h2 className="d4" id="adm-owner">Owner</h2>
        <Dl rows={[['Address', [o.address_line1, o.city, o.province, o.postal_code].filter(Boolean).join(', ')], ['Corporation', o.corporation_name ? `${String(o.corporation_name)}, no. ${String(o.corporation_number ?? '')}` : ''], ['HST number', String(o.hst_number ?? '')], ['Licence', o.private?.licence_number ? `${o.private.licence_number} (${o.private.licence_province ?? 'ON'})` : ''], ['Date of birth', o.private?.date_of_birth ?? ''], ['Sign-in', o.user_email ?? 'No account'], ['Agreements', `Enrollment ${d.signing.enrollment ?? 'not prepared'}, title ${d.signing.title_holding ?? 'not prepared'}`]]} />
      </section>
      <Card title="Owners in the Title Schedule" testId="owner-cosigners-card">
        <Cosigners ownerId={id} ownerName={o.legal_name} rows={cosigners} locked={d.signing.enrollment === 'signed'} /></Card>
      <Card title="Documents"><Table list="owner-record-documents" rows={rec.documents} empty="No documents." cols={[{ key: 'title', label: 'Document' }, { key: 'kind', label: 'Kind' }, { key: 'created_at', label: 'Added', render: (r) => at(r.created_at) }]} /></Card>
    </div><div className="stack-lg">
      {/* r48 O (3081): the same Forecast the owner sees, the next 12 months of each car */}
      <ForecastPanel f={forecast} admin testId="admin-owner-forecast" />
      <Card title="Calls and texts" testId="owner-calls"><PhoneTimeline t={calls} inbox="/admin/visitors?view=chat" /></Card>
    </div></div></>);
  }
  const reach = await door<Reach>(user.id, 'admin_read', 'notify_reach', { owner_id: id }).catch(() => null);
  // REQ-172 (5322): exit notices and buyout requests with the end of their notice
  const leaving = await door<LeavingData>(user.id, 'admin_read', 'owner_leaving', { owner_id: id }).catch(() => null);
  const [checklist, paper, manual] = await Promise.all([
    door<OwnerChecklistRow[]>(user.id, 'ops_read', 'owner_checklists', { owner: id }).then((r) => r[0] ?? null).catch(() => null),
    door<PaperRow[]>(user.id, 'ops_read', 'paper_signatures', { owner: id }).catch(() => [] as PaperRow[]),
    Promise.all(d.invoices.filter((i) => (i.manual ?? []).length > 0).map(async (i) => [i.id, await door<ManualRow[]>(user.id, 'ops_read', 'manual_payments', { invoice: i.id }).catch(() => [] as ManualRow[])] as const)).then((x) => new Map(x))]);
  const here = [`/admin/owners/${id}`];
  // r34: the one Onboarding checklist, the onboarding photos and the government forms (0821 to 0823)
  // r50 (4511): the owner pipeline, each car's stage with its one next action, override and advance
  const [ob, sign, stages] = await Promise.all([onboardingData(user.id, 'ops_read', { owner_id: id }), door<SignStatus>(user.id, 'ops_read', 'owner_sign_status', { owner_id: id }).catch(() => null),
    door<Stages>(user.id, 'admin_read', 'owner_stages', { owner_id: id }).catch(() => null)]);
  const o = d.owner;
  // r35 part X (0930): field staff prep each car joining the fleet; Fleet and Admin give it and see its progress
  const preps = await Promise.all((ob.overview?.cars ?? []).map(async (c) => [c, await door<PrepList>(user.id, 'ops_read', 'field_prep', { vehicle: c.vehicle_id }).catch(() => null)] as const));
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const issuable = d.vehicles.filter((v) => !v.upfront_invoice && ISSUABLE.includes(v.onboarding.status) && v.schedule && ['managed', 'self_managed'].includes(v.billing_case)).length;
  return (
    <>
      {head}
      <StageTracker data={stages} base="/admin" refresh={here} />
      <SignGate status={sign} refresh={here} />
      <OnboardingChecklist data={ob.overview} />
      {preps.map(([c, x]) => x && <PrepPanel key={c.vehicle_id} p={x} vehicle={{ id: c.vehicle_id, name: c.name }} title={`Onboarding prep: ${c.name}`} />)}
      {carTerms && <CarTermsTable data={carTerms} paths={here} />}
      <div className="pt-split">
        <div className="stack-lg">
          <CarBar rows={d.vehicles} />
      {/* order: the owner's cars */ <CarItems rows={d.vehicles}>{(v) => (
            <section key={v.vehicle_id} className="pt-card" aria-label={v.name} data-testid="admin-vehicle">
              <div className="pt-card__head"><h2 className="d4">{v.name}</h2><span className="badge badge--outline">{ONBOARDING_STATUS[v.onboarding.status] ?? v.onboarding.status}</span></div>
              <Dl rows={[['VIN, plate', `${v.vin}, ${v.plate ?? 'none'}`], ['Colour, odometer', `${v.colour ?? ''}, ${v.odometer_km?.toLocaleString('en-CA') ?? '?'} km`],
                ['Held by, status', `${v.onboarding.held_by ?? ''}, ${(v.onboarding.title_status ?? '').replace(/_/g, ' ')}${v.onboarding.finance_party_name ? ` (${v.onboarding.finance_party_name}, permission ${v.onboarding.finance_permission?.replace(/_/g, ' ')})` : ''}`],
                ['Asked for', `${MODE_LABEL[v.onboarding.proposed_management_mode ?? ''] ?? ''}, ${METHOD_LABEL[v.onboarding.proposed_onboarding_method ?? ''] ?? 'method not chosen'}${v.onboarding.situation ? ` (${v.onboarding.situation})` : ''}`],
                ['Registry estimate (owner pays)', v.onboarding.estimate_cents !== null ? `${money(v.onboarding.estimate_cents)}${v.onboarding.estimate_plus_tax ? ' plus any tax' : ''}` : ''],
                ['Current insurer', v.onboarding.current_insurer ?? ''],
                ['Damage or recall disclosed', v.onboarding.disclosures ? `${yes((v.onboarding.disclosures as Record<string, unknown>).damage)}${(v.onboarding.disclosures as Record<string, unknown>).details ? `: ${String((v.onboarding.disclosures as Record<string, unknown>).details)}` : ''}` : 'No'],
                ['Declined', v.onboarding.decline_reason ?? '']]} />
              {v.onboarding.pending_terms && (
                <div className="ow-warn"><b>Terms waiting for your approval</b>
                  <span>{money(v.onboarding.pending_terms.insurance_fee_cents)} insurance, {money(v.onboarding.pending_terms.tracker_fee_cents)} tracker, {pct(v.onboarding.pending_terms.revenue_share_bps)} management fee (Revenue Share), {money(v.onboarding.pending_terms.install_fee_cents)} install, {MODE_LABEL[v.onboarding.pending_terms.management_mode]}</span>
                  <PendingTerms ownerId={o.id} vehicleId={v.vehicle_id} /></div>
              )}
              {v.schedule && <p className="small" data-testid="admin-vehicle-terms"><b>On the Vehicle Schedule</b> ({v.schedule.schedule_number}{v.schedule.signed_at ? `, signed ${day(v.schedule.signed_at)}` : ', not signed yet'}): {money(v.schedule.insurance_fee_cents)} insurance, {money(v.schedule.tracker_fee_cents)} tracker, {pct(v.schedule.revenue_share_bps)} management fee (Revenue Share), {money(v.schedule.install_fee_cents)} install, {MODE_LABEL[v.schedule.management_mode]}, {METHOD_LABEL[v.schedule.onboarding_method]}.</p>}
              <ShareholderToggle ownerId={o.id} vehicleId={v.vehicle_id} on={!!v.is_shareholder_owned} />
              {/* setting the terms creates the Vehicle Schedule (with the method, the owner's lien and special terms); the amounts are then edited in Cars and terms */}
              {TERMS_OPEN.includes(v.onboarding.status) && !v.is_shareholder_owned && (
                <details open={!v.schedule}><summary className="link">{v.schedule ? 'Method, lien and special terms' : 'Set the terms'}</summary>
                  <TermsForm ownerId={o.id} vehicleId={v.vehicle_id} standard={v.standard} mode={v.schedule?.management_mode ?? v.onboarding.proposed_management_mode ?? 'managed'}
                    method={v.schedule?.onboarding_method ?? v.onboarding.proposed_onboarding_method} options={v.options} current={v.schedule} /></details>
              )}
              {v.billing_case !== 'turo_only' && v.billing_case !== 'shareholder' && (
                <div className="small stack" data-testid="admin-tracker">
                  <p><b>Tracker:</b> {v.tracker_installed_on ? `installed ${day(v.tracker_installed_on)}` : v.tracker_install_pending ? 'install pending (no tracker fees billed)' : 'not recorded'}{v.tracker_invoice ? `. Install invoice ${v.tracker_invoice.invoice_number}: ${money(v.tracker_invoice.total_cents, { cents: true })}, ${invoiceStatus({ status: v.tracker_invoice.status, pending: false }).label.toLowerCase()}.` : '. No install invoice yet.'}</p>
                  {v.schedule && (!v.tracker_invoice || v.tracker_install_pending) && <TrackerActions ownerId={o.id} vehicleId={v.vehicle_id} installed={v.tracker_install_pending} canIssue={!v.tracker_invoice} />}
                </div>
              )}
              {v.upfront_invoice && <p className="small">Upfront invoice <a href={`#inv-${v.upfront_invoice.invoice_number}`}>{v.upfront_invoice.invoice_number}</a>: {money(v.upfront_invoice.total_cents, { cents: true })}, {invoiceStatus({ status: v.upfront_invoice.status, pending: false }).label.toLowerCase()}.</p>}
            </section>
          )}</CarItems>}
          <More summary="Photos, government forms and VIN list" testId="owner-onboarding-more">
            <OnboardingPhotos photos={ob.photos} ownerId={id} viewer="admin" refresh={here} cars={d.vehicles.map((v) => ({ vehicle_id: v.vehicle_id, name: v.name }))} />
            <GovernmentForms data={ob.forms} viewer="admin" refresh={here} />
            <details className="pt-card" id="add-vins"><summary className="link">Add cars from a list of VINs</summary>
              <VinList ownerId={id} viewer="admin" refresh={here} fleet={!!(o as { onboarding_route?: string | null }).onboarding_route?.startsWith('fleet')} /></details>
          </More>
          {checklist && (
            <section className="pt-card stack" id="checklist" aria-labelledby="adm-ck"><h2 className="d4" id="adm-ck">Paid and signed</h2>
              <p className="small">Everything this owner signs and pays to get their cars on the road. Every agreement is signed in the owner portal.</p>
              <OwnerChecklist row={checklist} signer={o.owner_type === 'corporation' ? String(o.signing_officer_name ?? o.legal_name) : o.legal_name} today={today} refresh={here}
                portalOnly={(o as { onboarding_route?: string | null }).onboarding_route === 'fleet_supplier'} />
              <h3 className="d5">Paper signatures</h3>
              <PaperSignatureList rows={paper} canVoid refresh={here} />
            </section>
          )}
          <section className="stack" aria-labelledby="adm-inv"><h2 className="pt-section-title" id="adm-inv">Invoices</h2>
            {d.invoices.length ? <><CarBar rows={d.invoices} /><ul className="ow-rows" data-testid="admin-owner-invoices">{<CarItems rows={newestFirst(d.invoices, 'billing_date')}>{(i) => { const s = invoiceStatus(i); const paid = i.payments.find((x) => x.status === 'succeeded'); return (
              <li key={i.id} id={`inv-${i.invoice_number}`} data-invoice={i.invoice_number}>
                <span><b><Link prefetch={false} className="link" href={`/admin/invoices/${i.invoice_number}`}>{i.invoice_number}</Link></b> · {invoiceTitle(i, monthOf)} · {i.vehicle_name}</span>
                <span className="ow-amount">{money(i.total_cents, { cents: true })}</span>
                <span className="ow-meta"><span className={`badge ${s.badge}`} data-testid="admin-invoice-status">{i.partly_paid ? 'Partly paid' : s.label}</span>{i.paid_by ? <span>{i.paid_by.replace(/^Paid /, '')}</span> : paid && <span>{PAY_METHOD_LABEL[paid.method] ?? paid.method}{paid.reference ? ` ${paid.reference}` : paid.card_last4 ? ` ending ${paid.card_last4}` : ''}, {day(paid.processed_at ?? paid.created_at)}</span>}
                  {i.partly_paid && <span>{money(i.balance_cents, { cents: true })} owing</span>}</span>
                {manual.get(i.id) && <div style={{ flex: '1 1 100%' }}><ManualPaymentList rows={manual.get(i.id)!} canVoid refresh={here} /></div>}
                {i.payable && <div style={{ flex: '1 1 100%' }}><ManualPaymentForm invoice={i.id} number={i.invoice_number} balance={i.balance_cents} today={today} refresh={here} /></div>}
              </li>); }}</CarItems>}</ul></> : <p className="pt-empty muted">No invoices yet.</p>}
          </section>
        </div>
        <aside className="pt-split__aside stack-lg">
          <ReachCard reach={reach} who={{ owner_id: id }} />
          <section className="pt-card" id="adm-up" aria-labelledby="adm-up-h"><h2 className="d4" id="adm-up-h">Upfront invoices</h2>
            <p className="small">First and last month with HST, one invoice per vehicle whose terms are set. Other amounts: use the Invoices tab.</p>
            <IssueInvoices ownerId={o.id} count={issuable} />
          </section>
          {leaving && <LeavingCard data={leaving} refresh={here} />}
          <section className="pt-card stack" aria-labelledby="adm-signin"><h2 className="d4" id="adm-signin">Owner portal sign-in</h2>
            {o.user_id ? <><p className="small">Signs in as <b>{o.user_email ?? o.email}</b>.</p>
              <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}><ViewAsButton user={String(o.user_id)} portal="owner" testId="view-as-owner" /><PasswordLinkButton userId={String(o.user_id)} /></div></>
              : <><p className="small muted">No sign-in yet.</p><InviteRecordButton role="owner" recordId={o.id} email={o.email} name={o.legal_name} testId="invite-owner" /></>}</section>
          {unconfirmed ? <section className="pt-card stack" aria-labelledby="adm-confirm"><h2 className="d4" id="adm-confirm">Bank account to confirm</h2>
            <p className="small">{unconfirmed.holder}, ending {unconfirmed.last4}.</p>
            <Act ops action="partner_payout_verify" payload={{ account_id: unconfirmed.id }} label="Confirm this account" refresh={[`/admin/owners/${id}`]} fields={[{ name: 'method', label: 'How you checked it (a call to the number on file)', type: 'text', required: true }]} /></section> : null}
          {o.is_shareholder ? <section className="pt-card stack" id="adm-bank" aria-labelledby="adm-bank-h"><h2 className="d4" id="adm-bank-h">Payout bank account</h2>
            <More summary="Enter or replace it" testId="admin-owner-bank"><PayoutForm ownerId={o.id} /></More></section> : null}
          <section className="pt-card" id="send-link" aria-labelledby="adm-link"><h2 className="d4" id="adm-link">Send the owner a link</h2><SendLinkForm kind="portal" email={o.email ?? ''} name={o.legal_name} /></section>
        </aside>
      </div>
    </>
  );
}
