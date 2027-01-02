import { stop } from '@/lib/clock';
import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { PortalTabs } from '@/features/portal-nav/PortalTabs';
import { tabOf, type PageTab } from '@/features/portal-nav/tabs';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { whenTo } from '@/lib/clock';
import { requireOwner } from '@/server/owner/data';
import { viewAs } from '@/server/view-as';
import { PackageSignForm } from '@/features/signing/PackageSignForm';
import { partnerSignBooking } from '@/server/actions/partner-portal';
import { availabilityWords, blockNoteOf, lastBlockedDay, PARTNER_PORTAL, ruleLines, type PartnerRules } from '@/features/partner-portal/rules';
import { AgreementFileForm, AvailabilityWayForm, BlockForm, FileRemoveButton, PolicyForm, PriceForm, UnblockButton, VinListForm } from '@/features/partner-portal/PartnerForms';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Partner desk', path: '/owner/partner', noindex: true, description: 'Your cars and prices, availability, rules, insurance and agreements.' });

type Car = { id: string; name: string; plate: string | null; review: string; listed: boolean; base_cents: number | null; multi_day_cents: number | null; long_term_cents: number | null;
  pending: { id: string; base_cents: number } | null; rules: PartnerRules | null };
type Policy = { id: string; vehicle: string | null; insurer: string; policy_number: string; holder: string; ends_on: string; verified: boolean; state: string; covers_renters: boolean };
type Agreement = { id: string; booking_number: string; vehicle: string; pickup_at: string; return_at: string; title: string; renter_signed_at: string | null;
  partner_signed_at: string | null; partner_signer_name: string | null; document_id: string | null; document_sha256: string; can_sign: boolean };
export type PartnerDesk = {
  partner: { id: string; business_name: string; partner_number: string; status: string }; warn_days: number; cars: Car[];
  requests: Array<{ id: string; vehicle: string; base_cents: number; status: string; decision_note: string | null; created_at: string }>;
  blocks: Array<{ id: string; vehicle: string; starts_at: string; ends_at: string | null; note: string | null; mine: boolean }>;
  rules: PartnerRules | null; policies: Policy[]; agreements: Agreement[];
  files: Array<{ id: string; kind: 'agreement' | 'vin_list'; title: string | null; document_id: string | null; vin_count: number; matched: number | null; created_at: string }>;
  availability_method: { method: string | null; detail: string | null; updated_at: string | null } | null;
};

const T = PARTNER_PORTAL.tabs;
const TABS: PageTab[] = [
  { key: 'cars', href: '/owner/partner', label: T.cars }, { key: 'availability', href: '/owner/partner?tab=availability', label: T.availability },
  { key: 'agreements', href: '/owner/partner?tab=agreements', label: T.agreements }, { key: 'files', href: '/owner/partner?tab=files', label: T.files }, { key: 'rules', href: '/owner/partner?tab=rules', label: T.rules }
];
const STATE: Record<string, string> = { current: 'Current', expiring: 'Ends soon', expired: 'Ended' };

// REQ-989 (6433): a partner rental company's desk. Every list comes from app.partner_desk (its own cars only); actions go
// through server/actions/partner-portal.ts. A regular owner never reaches it (partner_desk refuses, the menu hides it).
export default async function PartnerDeskPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, home }, sp] = await Promise.all([requireOwner('/owner/partner'), searchParams]);
  if (home.kind !== 'partner') redirect('/owner');
  const d = (await rpc('server_partner_desk', { p_by: user.id }, { role: 'service_role' })) as unknown as PartnerDesk;
  const viewing = !!(await viewAs());
  const tab = tabOf(TABS, sp.tab);
  const approved = d.cars.filter((c) => c.review === 'approved').map((c) => ({ id: c.id, name: c.name }));
  const toSign = d.agreements.filter((a) => a.can_sign).length;
  return (
    <>
      <ChromePageHeader kicker={`Partner portal · ${d.partner.partner_number}`} title={PARTNER_PORTAL.title} purpose={PARTNER_PORTAL.lead}
        action={<Link prefetch={false} className="btn btn--primary btn--sm" href="/owner/partner/add" data-testid="partner-add-car">{PARTNER_PORTAL.addCar}</Link>} testId="partner-desk" />
      <PortalTabs label="Partner desk" tabs={TABS} current={tab.key} counts={{ agreements: toSign }} />

      {tab.key === 'cars' && (
        <section className="stack" data-testid="partner-cars">
          {d.cars.length === 0 && <p className="muted">No cars yet. <Link prefetch={false} className="link" href="/owner/partner/add">Add your first car</Link>.</p>}
          {d.cars.map((c) => (
            <article key={c.id} className="pt-card stack-sm" data-testid="partner-car">
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><h2 className="d4">{c.name}</h2>
                <span className="badge">{PARTNER_PORTAL.review[c.review] ?? c.review}{c.listed ? ' · listed' : ''}</span></div>
              <p className="small">Your rate: {c.base_cents != null ? `${money(c.base_cents)} a day` : 'not set'}
                {c.multi_day_cents != null && `, ${money(c.multi_day_cents)} a day for 3 days or more`}{c.long_term_cents != null && `, ${money(c.long_term_cents)} a day for a week or more`}</p>
              {c.pending && <p className="small muted">Asked: {money(c.pending.base_cents)} a day, waiting for CarmaCars.</p>}
              {!viewing && c.review !== 'retired' && <PriceForm vehicleId={c.id} pendingId={c.pending?.id ?? null} />}
            </article>
          ))}
          {d.requests.length > 0 && (
            <section className="pt-card stack-sm"><h2 className="d4">Price requests</h2>
              <SortBar list="owner-partner-requests" rows={d.requests} /><ul className="pt-list"><SortedItems list="owner-partner-requests" rows={d.requests}>{(r) => <li key={r.id}>{r.vehicle}: {money(r.base_cents)} a day, {PARTNER_PORTAL.priceStatus[r.status] ?? r.status}{r.decision_note ? ` (${r.decision_note})` : ''}, {whenTo(r.created_at, false)}</li>}</SortedItems></ul></section>
          )}
        </section>
      )}

      {tab.key === 'availability' && (
        <section className="stack" data-testid="partner-availability">
          {!viewing && <section className="pt-card stack"><h2 className="d4">Block days</h2><BlockForm cars={approved} /></section>}
          <section className="pt-card stack-sm"><h2 className="d4">Days not available</h2>
            {d.blocks.length === 0 ? <p className="muted">None.</p> : <ul className="pt-list">{/* order: days not free, by date */ d.blocks.map((b) => (
              <li key={b.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span>{b.vehicle}: {whenTo(b.starts_at, false)} to {b.ends_at ? whenTo(lastBlockedDay(b.ends_at), false) : 'further notice'}{blockNoteOf(b)}{b.mine ? '' : ', set by CarmaCars'}</span>
                {b.mine && !viewing && <UnblockButton id={b.id} />}</li>))}</ul>}
          </section>
        </section>
      )}

      {tab.key === 'agreements' && (
        <><SortBar list="owner-partner-agreements" rows={d.agreements} /><section className="stack" data-testid="partner-agreements">
          <p><Link prefetch={false} className="btn btn--ghost btn--sm" href="/owner/send-to-sign" data-testid="partner-send-to-sign">Send your own PDF to sign</Link></p>
          {d.agreements.length === 0 && <p className="muted">No booking agreements yet.</p>}
          <SortedItems list="owner-partner-agreements" rows={d.agreements}>{(a) => (
            <article key={a.id} className="pt-card stack-sm" data-testid="partner-agreement-row">
              <h2 className="d4">{a.booking_number}: {a.vehicle}</h2>
              <p className="small">{whenTo(a.pickup_at)} to {stop(whenTo(a.return_at))} {a.renter_signed_at ? `Renter signed ${stop(whenTo(a.renter_signed_at))}` : 'The renter has not signed yet.'}
                {a.partner_signed_at ? ` You signed ${whenTo(a.partner_signed_at)}${a.partner_signer_name ? ` (${a.partner_signer_name})` : ''}.` : ''}</p>
              {a.document_id && <p><Link prefetch={false} className="link" href={`/owner/documents/${a.document_id}`}>Read the agreement</Link></p>}
              {a.can_sign && !viewing && <>
                <p className="small muted">{PARTNER_PORTAL.signNote}</p>
                <PackageSignForm docs={[{ key: a.id, title: a.title }]} signerName={d.partner.business_name}
                  esign={{ kind: 'documents', role: 'partner', docs: [{ kind: 'partner_booking', ref: a.id, sha: a.document_sha256, title: a.title }] }}
                  consent={`I sign ${a.title} for ${d.partner.business_name}, as the car's owner.`} button="Sign"
                  action={partnerSignBooking.bind(null, { id: a.id, sha: a.document_sha256, title: a.title })} testId="partner-booking-sign" />
              </>}
            </article>
          )}</SortedItems>
        </section></>
      )}

      {tab.key === 'files' && (
        <section className="stack" data-testid="partner-files">
          <section className="pt-card stack-sm"><h2 className="d4">How you keep track of availability</h2>
            {!viewing ? <AvailabilityWayForm method={d.availability_method?.method ?? null} detail={d.availability_method?.detail ?? null} />
              : <p>{availabilityWords(d.availability_method?.method)}</p>}</section>
          <section className="pt-card stack-sm"><h2 className="d4">Your VIN list</h2>
            {newestFirst(d.files.filter((f) => f.kind === 'vin_list'), 'created_at').map((f) => (
              <div key={f.id} className="row small" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><span>{f.vin_count} VIN{f.vin_count === 1 ? '' : 's'}, sent {whenTo(f.created_at, false)}. {f.matched ?? 0} {f.matched === 1 ? 'is a car' : 'are cars'} on your page.</span>{!viewing && <FileRemoveButton id={f.id} />}</div>))}
            {!viewing && <VinListForm />}</section>
          <section className="pt-card stack-sm"><h2 className="d4">Your rental agreements</h2>
            {newestFirst(d.files.filter((f) => f.kind === 'agreement'), 'created_at').map((f) => (
              <div key={f.id} className="row small" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><span>{f.title ?? 'Rental agreement'}, sent {whenTo(f.created_at)}{f.document_id && <> · <Link prefetch={false} className="link" href={`/owner/documents/${f.document_id}`}>Open</Link></>}</span>{!viewing && <FileRemoveButton id={f.id} />}</div>))}
            {!viewing && <AgreementFileForm />}</section>
        </section>
      )}

      {tab.key === 'rules' && (
        <section className="stack" data-testid="partner-rules">
          <section className="pt-card stack-sm"><h2 className="d4">Your rules for renters</h2>
            {ruleLines(d.rules).length === 0 ? <p className="muted">None set. Call us to set a minimum age, deposit, kilometres, area, documents or cancellation terms.</p>
              : <dl className="kv">{ruleLines(d.rules).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            {d.cars.filter((c) => ruleLines(c.rules).length).map((c) => <p key={c.id} className="small">{c.name}: {ruleLines(c.rules).map(([k, v]) => `${k} ${v}`).join('; ')}</p>)}
            <p className="small muted">They show on the renter&apos;s page only for your cars, and only the rules that apply.</p>
          </section>
          <section className="pt-card stack-sm" data-testid="partner-policies"><h2 className="d4">Insurance</h2>
            {d.policies.length === 0 ? <p className="muted">No policy on file.</p> : <ul className="pt-list">{newestFirst(d.policies, 'ends_on').map((p) => (
              <li key={p.id} style={{ overflowWrap: 'anywhere' }}><b>{p.insurer} {p.policy_number}</b>
                <span className="small" style={{ display: 'block' }}>{p.vehicle ?? 'Every car'}, held by {p.holder}</span>
                <span className="small muted" style={{ display: 'block' }}>{STATE[p.state] ?? p.state}{p.state === 'expired' ? '' : ', ends'} {whenTo(p.ends_on, false)}{p.verified ? ', verified' : ', waiting for our check'}{p.covers_renters ? ', covers renters' : ''}</span></li>))}</ul>}
            <p className="small muted">We warn you {d.warn_days} days before a policy ends.</p>
          </section>
          {!viewing && <section className="pt-card stack"><h2 className="d4">Send a policy</h2><PolicyForm cars={d.cars.filter((c) => c.review !== 'retired').map((c) => ({ id: c.id, name: c.name }))} /></section>}
        </section>
      )}
    </>
  );
}
