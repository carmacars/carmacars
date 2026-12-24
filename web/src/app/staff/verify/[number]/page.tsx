import { otherUploads } from '@/features/admin/doc-split';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { $, Badge, Card, Kv, PageHead, d, label } from '@/features/admin/ui';
import { VerifyUpload } from '@/features/va/VerifyUpload';
import { LicenceChecks, PrimarySwapBox } from '@/features/licence/LicenceChecks';
import type { LicenceCheck, LicenceRead, PrimarySwap } from '@/features/admin/todo/types';
import { Act } from '@/features/admin/Act';
import { AcceptCard } from '@/features/card/AcceptCard';
import type { ReviewCoverage } from '@/features/coverage/types';
import { storage, type Bucket } from '@/integrations/storage';
import { DocView } from '@/features/docs-view/DocView';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Identity review', path: '/staff', noindex: true, description: 'Identity and coverage documents of one booking.' });
const PAGE_KIND: Record<string, string> = { pink_slip: 'pink slip', endorsement: 'OPCF 27 endorsement page', card_benefit: 'card benefit document' };

type U = { id: string; kind: string; driver_id: string | null; status: string; uploaded_at: string; bucket: string; path: string; mime_type: string | null; purged_at?: string | null };
type V = { coverage?: ReviewCoverage | null; booking_id: string; booking_number: string; return_at: string; coverage_option: number | null; readiness: { all_drivers_verified: boolean; coverage_confirmed?: boolean };
  drivers: Array<{ driver_id: string; full_name: string; role: string; date_of_birth: string | null; licence_number: string | null; licence_class: string | null; licence_expiry: string | null; verified_on: string | null;
    licence_read?: LicenceRead | null; licence_checks?: LicenceCheck[] }>; uploads: U[]; primary_swap?: PrimarySwap | null };

// Identity document review (05-va.md section 4.2). The database opens it only while customer service has
// the review task for this booking, and logs every opening; images come through one-minute signed links and
// are never cached. Sales (0169) review the licence front, back and selfie here too: the screen has no coverage
// for them, and the database refuses the proof of coverage and the Protection Plan. r48 (3071): a decided document and each
// page of the proof open with View (a one-minute link made per view and logged); a purged one reads "Removed on <date>".
export default async function Verify({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const n = decodeURIComponent(number);
  const { read, fn } = await vaPage(`/staff/verify/${n}`, ['cs', 'sales']);
  const sales = fn === 'sales';
  const v = await read<V | null>('verification', { booking: n }).catch(() => null);
  if (!v) notFound();
  // Sales may review a licence on a booking whose own page they cannot open (the booking read is narrower)
  const bookingOpen = !sales || !!(await read<{ number: string } | null>('booking', { number: n }).catch(() => null));
  const s = await storage();
  const link = (u: U) => s.signedDownloadUrl(u.bucket as Bucket, u.path, 60);
  const links = new Map(await Promise.all(v.uploads.filter((u) => u.status === 'submitted' && !u.purged_at && u.bucket && u.path).map(async (u) => [u.id, await link(u)] as const)));
  const forDriver = (id: string | null) => v.uploads.filter((u) => u.driver_id === id);
  const cov = v.coverage ?? null;
  const cp = cov?.proof ?? null;
  return (
    <>
      <PageHead kicker={<><Link prefetch={false} className="link" href="/staff">Queue</Link> · {bookingOpen ? <Link prefetch={false} className="link" href={`/staff/bookings/${encodeURIComponent(n)}`}>{n}</Link> : n}</>} title={sales ? 'Licence review' : 'Identity and coverage'} />
      <p className="small muted">Identity {v.readiness.all_drivers_verified ? 'verified' : 'not verified yet'}{sales ? '' : ` · coverage ${v.readiness.coverage_confirmed ? 'confirmed' : 'not confirmed yet'}`} · return {d(v.return_at)}</p>
      {/* r48 (2920): the proof and the plan only when Approve all can approve them (app.coverage_state) */}
      {(v.uploads.some((u) => u.status === 'submitted') || (!sales && (cov?.proof_waiting || cov?.plan_waiting))) && (
        <Card title="Everything waiting, in one step" testId="va-approve-all">
          <p className="small">Look at each document below and each flagged line of the licence reader: no alteration, the selfie matches{sales ? '' : ', the coverage is active to the return date'}. Reject the wrong one first, with its reason.</p>
          <Act ops action="doc_review_approve_all" payload={{ booking: n }} label="Approve all" variant="primary" refresh={[`/staff/verify/${n}`]} testId="va-approve-all-go" done="Approved." />
        </Card>)}
      {v.primary_swap && <PrimarySwapBox booking={v.booking_id} swap={v.primary_swap} />}
      {/* order: the drivers of one booking */ v.drivers.map((dr) => (
        <Card key={dr.driver_id} title={<>{dr.full_name} <span className="muted small">{label(dr.role)}</span> {dr.verified_on ? <Badge s="approved">Verified</Badge> : null}</>}>
          <Kv rows={[['Date of birth', dr.date_of_birth ?? ''], ['Licence number', dr.licence_number ?? ''], ['Class', dr.licence_class ?? ''], ['Expiry', dr.licence_expiry ?? '']]} />
          <LicenceChecks read={dr.licence_read} checks={dr.licence_checks} />
          <div className="adm-cols adm-cols--3">{/* order: the pages of one driver's ID */ forDriver(dr.driver_id).map((u) => (
            <div key={u.id}><p className="pt-kicker">{label(u.kind)} <Badge s={u.status === 'submitted' ? 'needs_review' : u.status} /></p>
              {u.status === 'submitted' && links.get(u.id) ? <VerifyUpload id={u.id} kind={u.kind} src={links.get(u.id)!} pdf={u.mime_type === 'application/pdf'} />
                : <DocView upload={u.id} call="va_read" label={label(u.kind)} purgedAt={u.purged_at} testId={`va-${u.kind}-view`} />}</div>))}
          </div>
          {!forDriver(dr.driver_id).length && <p className="small muted">Nothing uploaded for this driver yet.</p>}
        </Card>
      ))}
      {otherUploads(v.uploads, v.drivers).length > 0 && (
        <Card title="Other documents" testId="va-other-docs">
          <p className="small muted">Not tied to a driver on this booking. Approve all counts them.</p>
          <div className="adm-cols adm-cols--3">{/* order: the pages of one driver's ID */ otherUploads(v.uploads, v.drivers).map((u) => (
            <div key={u.id}><p className="pt-kicker">{label(u.kind)} <Badge s={u.status === 'submitted' ? 'needs_review' : u.status} /></p>
              {u.status === 'submitted' && links.get(u.id) ? <VerifyUpload id={u.id} kind={u.kind} src={links.get(u.id)!} pdf={u.mime_type === 'application/pdf'} />
                : <DocView upload={u.id} call="va_read" label={label(u.kind)} purgedAt={u.purged_at} testId={`va-${u.kind}-view`} />}</div>))}
          </div>
        </Card>)}
      {!sales && <Card title={`Coverage${v.coverage_option ? `, option ${v.coverage_option}` : ''}`} testId="va-coverage">
        {cov && <Kv rows={[
          ['Option', cov.option_label], ['Confirmed', cov.confirmed ? 'Yes' : 'Not yet: the car is not handed over until it is'], ['Return', cov.return_date],
          ...(cov.option === 1 && cp ? [['Insurer', cp.insurer_name ?? ''], ['Policy number', cp.policy_number ?? ''],
            ['Policy expiry', `${cp.policy_expiry ?? ''}${cp.policy_valid ? ', after the return: fine' : ', NOT after the return date'}`],
            ['Pages (1401)', cov.opcf27_missing?.length ? `Still missing: ${cov.opcf27_missing.join(' and ')}. Approve is refused until both are in` : 'Pink slip and OPCF 27 endorsement page both sent']] as Array<[string, string]> : []),
          ...(cov.option === 2 ? [['Card paid with', cov.card.brand ? `${cov.card.brand.toUpperCase()} ending ${cov.card.last4 ?? ''}, ${cov.card.funding ?? 'unknown'}` : 'Not paid yet'],
            ['Cardholder', `${cov.card.cardholder_name ?? ''}${cov.card.name_matches ? ' (matches the renter)' : ' (does NOT match the renter)'}`],
            ['Eligible', cov.card.eligible ? 'Yes: a credit card in the renter\u2019s name' : (cov.card.message ?? 'No')],
            ['Card picked (1400)', cov.card_pick ? `${cov.card_pick.label ?? ''}${cov.card_pick.card_other ? ' (typed: not on the list)' : ''}` : 'Not picked'],
            ['Card check', cov.card_pick ? `${cov.card_pick.check.result === 'covered' ? 'Covers this car' : cov.card_pick.check.result === 'review' ? 'Check it' : 'Does NOT cover this car'}: ${cov.card_pick.check.message}` : ''],
            ['Car value used', cov.card_pick?.check.vehicle_value_cents ? `${$(cov.card_pick.check.vehicle_value_cents)} (${cov.card_pick.check.vehicle_value_source === 'black_book' ? 'Black Book' : 'estimate'})` : 'None on file: set it on the car'],
            ['Renter confirmed', cp?.renter_confirmed_at ? `${d(cp.renter_confirmed_at)}: ${cp.confirmation_text ?? ''}` : 'Not yet'],
            ['Still the Card on File', cp ? (cp.card_is_card_on_file ? 'Yes' : 'No: ask the renter again') : '']] as Array<[string, string]> : []),
          ...(cov.option === 3 ? [['Protection Plan on the booking', cov.protection_plan_line ? 'Yes' : 'No line yet']] as Array<[string, string]> : [])]} />}
        {/* r48 (2912): the card's name differs: never blocked, a person accepts it with a reason */}
        {cov?.card.cardholder_name && !cov.card.name_matches && <AcceptCard booking={v.booking_id} cardholder={cov.card.cardholder_name} renter={cov.card.renter_name ?? ''} />}
        {cp && cp.pages.length > 0 && <div className="adm-cols adm-cols--3">{cp.pages.map((pg, i) => (
          <div key={pg.id}><p className="pt-kicker">Page {i + 1}{cov?.page_kinds?.[pg.id] ? `: ${PAGE_KIND[cov.page_kinds[pg.id]!]}` : ''} <Badge s={pg.status === 'submitted' ? 'needs_review' : pg.status} /></p>
            <DocView upload={pg.id} call="va_read" label={`Page ${i + 1}`} testId={`va-page-${i + 1}-view`} /></div>))}</div>}
        {cov && (cov.needs?.length ?? 0) > 0 && <p className="alert alert--warn" role="note" data-testid="va-coverage-needs"><span>Waiting for the renter: {cov.needs!.map((x) => x.label.replace(/^your /, 'their ')).join('; ')}. Nothing to approve until it comes; the renter&apos;s checklist asks for exactly this.</span></p>}
        {cov && cp && cp.status === 'submitted' && (cov.option === 1 || cov.option === 2) && cov.proof_waiting !== false && (
          <div className="adm-actions">
            <Act action="coverage_review" payload={{ proof: cp.id, approve: true }} label="Approve the coverage" variant="primary" refresh={[`/staff/verify/${n}`]} testId="coverage-approve" />
            <Act action="coverage_review" payload={{ proof: cp.id, approve: false }} label="Reject" variant="danger" refresh={[`/staff/verify/${n}`]} testId="coverage-reject"
              fields={[{ name: 'reason', label: 'Reason the renter sees', type: 'text', required: true }]} />
          </div>)}
        {cov && cov.option === 3 && !cov.confirmed && cov.protection_plan_line && cov.plan_waiting !== false && (
          <Act action="protection_plan_confirm" payload={{ booking: n }} label="Confirm the Protection Plan is active" variant="primary" refresh={[`/staff/verify/${n}`]} testId="plan-confirm"
            fields={[{ name: 'ref', label: 'Activation reference', type: 'text' }]} />)}
        {!cp && cov?.option !== 3 && <p className="small muted">No proof of coverage yet.</p>}
      </Card>}
      {sales && <p className="small muted" data-testid="va-licence-only">The proof of coverage and the Protection Plan are reviewed by customer service or an Admin.</p>}
    </>
  );
}
