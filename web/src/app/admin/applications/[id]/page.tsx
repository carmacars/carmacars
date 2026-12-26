import { newestFirst } from '@/lib/sort';
import { GuideMeLink } from '@/features/guide-me/GuideMeLink';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { METHOD_LABEL } from '@/features/owner/types';
import { SignGate } from '@/features/owner-path/SignGate';
import type { SignStatus } from '@/features/owner-path/path';
import { Badge, Card, Kv, PageHead, Tabs, d, t } from '@/features/admin/ui';
import { ApproveStep, type Plan } from '@/features/owner-billing/ApproveStep';
import { SetupEmail } from '@/features/owner-billing/SetupEmail';
import { InvoiceList, type InvoiceListData } from '@/features/owner-billing/InvoiceList';
import { ApplicationChecks, ApplicationDecision, ApplicationNotes } from '@/features/admin/ApplicationActions';
import { APP_STATUS } from '@/features/admin/applications';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Application', path: '/admin/applications', noindex: true, description: 'One owner application.' });

type R = Record<string, unknown>;
interface View {
  application: { id: string; application_number: string; status: string; created_at: string; checks: Record<string, { status: string; note: string | null; at: string }>;
    requested_items: string[]; request_message: string | null; requested_at: string | null; owner_reply: string | null; owner_replied_at: string | null; decline_reason: string | null; decided_at: string | null;
    entered_by_name: string | null; sourced_by: string | null; signing_method: string | null; setup_emailed_at: string | null };
  owner: R & { id: string; legal_name: string; owner_type: string; email: string | null; phone: string | null; address: string; licence_number: string | null; licence_province: string | null;
    date_of_birth: string | null; has_account: boolean; corporation_name: string | null; is_test: boolean; other_applications: string[] };
  vehicles: Array<R & { id: string; name: string; vin: string; plate: string | null; colour: string | null; odometer_km: number | null; management_mode: string; onboarding_status: string;
    title_status: string | null; finance_party_name: string | null; current_insurer: string | null; proposed_onboarding_method: string | null; estimate_cents: number | null;
    decode: { ok: boolean; year: string | null; make: string | null; model: string | null; trim: string | null; body_class: string | null; fuel: string | null; drivetrain: string | null; error_code: string | null } | null }>;
  documents: Array<{ id: string; kind: string; title: string; vehicle: string | null; created_at: string }>;
  notes: Array<{ id: string; kind: string; body: string; at: string; by: string | null }>;
  invoices: Array<{ invoice_number: string; kind: string; status: string; total_cents: number }>;
  items: Array<{ code: string; label: string }>;
}

// One owner application on one page (October 16, 2026): the owner, the car with its VIN decode, the documents, the four
// checks, the notes; then Approve, Ask for something or Decline.
export default async function Application({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { user } = await page(`/admin/applications/${id}`);
  const v = await door<View>(user.id, 'ops_read', 'application', { id }).catch(() => null);
  if (!v) notFound();
  const a = v.application; const o = v.owner;
  const label = (s: string | null | undefined) => (s ? (s[0]!.toUpperCase() + s.slice(1)).replace(/_/g, ' ') : '');
  // 0067: an Invoices tab (every invoice of the application's cars, drafts included); Approve opens the terms and first
  // invoice step
  const tab = sp.tab === 'invoices' ? 'invoices' : 'overview';
  const head = (
    <>
      <PageHead kicker={<Link prefetch={false} className="link" href="/admin/applications">Applications</Link>} title={`${a.application_number}: ${o.legal_name}`}>
        <Badge s={a.status === 'new' ? 'requested' : a.status === 'waiting_on_owner' ? 'sent' : a.status}>{APP_STATUS[a.status]}</Badge>
      </PageHead>
      {a.entered_by_name && <p className="small" data-testid="app-entered-by"><b>Entered by staff: {a.entered_by_name}</b>. {a.sourced_by ? 'They sourced this owner.' : 'Entered for CarmaCars.'} The owner signs {a.signing_method === 'paper' ? 'on paper' : 'in the owner portal after the set-up email'}.</p>}
      <Tabs items={[[`/admin/applications/${id}`, 'Overview'], [`/admin/applications/${id}?tab=invoices`, 'Invoices', v.invoices.length]]} current={tab === 'invoices' ? `/admin/applications/${id}?tab=invoices` : `/admin/applications/${id}`} label="Application" />
    </>
  );
  if (tab === 'invoices') {
    const list = await door<InvoiceListData>(user.id, 'ops_read', 'owner_invoices_admin', { application_id: id });
    return <>{head}<InvoiceList data={list} owner={false} newHref={`/admin/invoices/new?application=${id}`} testId="app-invoice-list" /></>;
  }
  // r50 (3800): sign first: what keeps the owner's cars from being approved, with Send reminder
  const decided = a.status === 'approved' || a.status === 'declined';
  const sign = decided ? null : await door<SignStatus>(user.id, 'ops_read', 'owner_sign_status', { owner_id: o.id }).catch(() => null);
  const plans = door<Plan>(user.id, 'ops_read', 'application_approve_plan', { id });
  const [plan, facts] = await Promise.all([decided ? plans.catch(() => null) : plans,
    decided ? null : door<{ hst_bps: number; insurance_fee_hst?: boolean }>(user.id, 'ops_read', 'owner_add_car_facts', {})]);
  // an owner who already has cars with us: the ones this application asks about stand here, the rest are on their record
  // (once decided, a car still at intake came later and belongs to the next application)
  const asked = new Set(plan?.cars.filter((c) => !decided || c.onboarding_status !== 'intake').map((c) => c.vehicle_id));
  const cars = asked.size ? v.vehicles.filter((x) => asked.has(x.id)) : v.vehicles;
  const others = v.vehicles.length - cars.length;
  return (
    <>
      {head}
      <p className="gm-links"><GuideMeLink flow="approve-owner-car" /></p>
      {a.status === 'waiting_on_owner' && <p className="alert alert--warn" role="status"><span>Asked on {t(a.requested_at)} for: {v.items.filter((i) => a.requested_items.includes(i.code)).map((i) => i.label).join('; ')}.{a.request_message ? ` "${a.request_message}"` : ''} Waiting on the owner.</span></p>}
      {a.owner_reply && a.status === 'new' && <p className="alert alert--ok" role="status"><span className="alert__title">The owner answered on {t(a.owner_replied_at)}</span><span>{a.owner_reply}</span></p>}
      {a.status === 'declined' && <p className="alert alert--error" role="status"><span>Declined on {d(a.decided_at)}: {a.decline_reason}</span></p>}
      <div className="adm-cols adm-cols--main">
        <div className="stack">
          <Card title="Owner" testId="app-owner">
            <Kv rows={[['Name', o.legal_name], ['Type', o.owner_type === 'corporation' ? `Corporation${o.corporation_name ? `: ${o.corporation_name}` : ''}` : 'Individual'], ['Email', o.email], ['Phone', o.phone],
              ['Address', o.address], ['Licence', o.licence_number ? `${o.licence_number} (${o.licence_province ?? 'ON'})` : 'Not given'], ['Date of birth', o.date_of_birth ? d(o.date_of_birth) : 'Not given'],
              ['Sign-in', o.has_account ? 'Has an account' : 'No account yet'], ['Other applications', o.other_applications.join(', ')], ['Applied', t(a.created_at)]]} />
            <p className="small"><Link prefetch={false} className="link" href={`/admin/owners/${o.id}`}>{others > 0 ? `Open the owner record and their ${others} other car${others === 1 ? '' : 's'}` : 'Open the owner record'}</Link></p>
          </Card>
          {/* cars: one owner's cars */ cars.map((x) => (
            <Card key={x.id} title={x.name} testId="app-vehicle" guide="app-vehicle" aside={<Badge s={x.onboarding_status} />}>
              <Kv rows={[['VIN', <span key="v" className="pt-mono">{x.vin}</span>], ['VIN decode', x.decode ? (x.decode.ok ? [x.decode.year, x.decode.make, x.decode.model, x.decode.trim, x.decode.body_class, x.decode.fuel, x.decode.drivetrain].filter(Boolean).join(' · ') : `Could not decode (${x.decode.error_code ?? 'no answer'})`) : 'Not decoded yet'],
                ['Plate', x.plate], ['Colour', x.colour], ['Odometer', x.odometer_km ? `${x.odometer_km.toLocaleString('en-CA')} km` : ''], ['Held as', label(x.title_status)], ['Lender', x.finance_party_name],
                ['Insurer now', x.current_insurer], ['How it will work', label(x.management_mode)], ['Onboarding method', METHOD_LABEL[x.proposed_onboarding_method ?? ''] ?? label(x.proposed_onboarding_method)], ['Registry estimate', x.estimate_cents ? money(x.estimate_cents, { cents: true }) : '']]} />
              <p className="small"><Link prefetch={false} className="link" href={`/admin/vehicles/${x.id}`}>Open the car</Link></p>
            </Card>))}
          <Card title={`Documents uploaded (${v.documents.length})`} testId="app-documents" guide="app-documents">
            {v.documents.length ? <ul className="adm-list">{/* cars: one owner's cars */ newestFirst(v.documents, 'created_at').map((x) => <li key={x.id}><span><Link prefetch={false} className="link" href={`/admin/documents/${x.id}`}>{x.title || label(x.kind)}</Link>{x.vehicle ? <span className="muted"> · {x.vehicle}</span> : null}</span><span className="small">{d(x.created_at)}</span></li>)}</ul>
              : <p className="small muted">Nothing uploaded yet. Use Ask for something to request the ownership permit, the insurance slip or the lender&apos;s permission.</p>}
          </Card>
          {v.invoices.length > 0 && <Card title="Invoices" aside={<Link prefetch={false} className="link small" href={`/admin/applications/${id}?tab=invoices`}>All invoices</Link>}><ul className="adm-list">{v.invoices.map((i) => <li key={i.invoice_number}><span><Link prefetch={false} className="link" href={`/admin/invoices/${i.invoice_number}`}>{i.invoice_number}</Link> · {label(i.kind)}</span><span>{money(i.total_cents, { cents: true })} · {label(i.status)}</span></li>)}</ul></Card>}
        </div>
        <div className="stack">
          {sign && <SignGate status={sign} refresh={[`/admin/applications/${id}`]} testId="app-sign-gate" />}
          <Card title="Decide" testId="app-decide"><ApplicationDecision id={a.id} status={a.status} items={v.items} owner={o.legal_name} isTest={o.is_test}
            approve={plan && facts ? <ApproveStep plan={plan} owner={o.legal_name} isTest={o.is_test} hstBps={facts.hst_bps} insuranceHst={!!facts.insurance_fee_hst} /> : undefined}
            setup={a.entered_by_name ? <SetupEmail applicationId={a.id} sentAt={a.setup_emailed_at} /> : undefined} /></Card>
          <Card title="Checks" testId="app-checks" guide="app-checks"><ApplicationChecks id={a.id} checks={a.checks} disabled={a.status === 'approved' || a.status === 'declined'} /></Card>
          <Card title="Notes" testId="app-notes"><ApplicationNotes id={a.id} notes={v.notes} /></Card>
        </div>
      </div>
    </>
  );
}
