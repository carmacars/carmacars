import Link from '@/components/Link';
import { COMMON, PARTNER, signedHow } from '@/features/app-words/owner-docs';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { Back } from '@/features/portal/Blocks';
import { AgreementView } from '@/features/agreement/AgreementView';
import { PackageSignForm } from '@/features/signing/PackageSignForm';
import { signOwnerPackage } from '@/server/actions/signing';
import { partnerAgreementBlocks, PARTNER_AGREEMENT_TITLE } from '@/features/partner/agreement';
import { requireOwner } from '@/server/owner/data';
import { findOpen, partnerFacts, partnerSpec } from '@/server/signing/prepare';
import { PrepareDocs } from '@/features/signing/PrepareDocs';
import { viewAs } from '@/server/view-as';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Partner agreement', path: '/owner/partner-agreement', noindex: true, description: 'Your partner agreement with CarmaCars, signed on screen.' });

type State = { status: string; method: string | null; signed_at: string | null; document_id: string | null } | null;

// The partner agreement (migration 0046): a partner rental company reads it, filled from its record, and signs it here.
// CarmaCars countersigns automatically. It is signed here only (0720: no paper signature).
export default async function PartnerAgreementPage() {
  const { user } = await requireOwner('/owner/partner-agreement');
  const state = (await rpc('partner_agreement_state', { p_by: user.id }, { role: 'service_role' })) as unknown as State;
  if (!state) notFound();
  const facts = await partnerFacts(user.id);
  if (!facts) notFound();
  if (state.status === 'signed') {
    return (
      <>
        <Back href="/owner">{COMMON.home}</Back>
        <header className="stack"><h1 className="d2">{PARTNER_AGREEMENT_TITLE}</h1></header>
        <section className="ow-status ow-status--paid" data-testid="partner-agreement-signed"><h2 className="d3">{COMMON.signed}</h2>
          <p>{signedHow(state.method, state.signed_at)}. {COMMON.nothingElse}</p>
          {state.document_id && <p><a className="btn btn--ghost" href={`/owner/documents/${state.document_id}`}>{COMMON.openSignedCopy}</a></p>}</section>
      </>
    );
  }
  const viewing = !!(await viewAs());
  // no PDF is made on this page (0077): the open request with the same content, or the browser prepares it
  const spec = await partnerSpec(user.id, facts);
  const open = viewing ? null : (await findOpen(user.id, [spec])).get(spec.key) ?? null;
  return (
    <>
      <Back href="/owner">{COMMON.home}</Back>
      <header className="stack"><p className="pt-kicker">{PARTNER.kicker(facts.partner_number)}</p><h1 className="d2">{PARTNER_AGREEMENT_TITLE}</h1>
        <p className="muted">{PARTNER.lead}</p></header>
      <div className="stack-lg" style={{ maxWidth: '48rem' }}>
        <AgreementView blocks={partnerAgreementBlocks(facts)} id="partner-agreement" label={PARTNER_AGREEMENT_TITLE} />
        {open ? <section className="pt-card stack" aria-labelledby="pa-sign"><h2 className="d4" id="pa-sign">{PARTNER.signTitle}</h2>
          <PackageSignForm docs={[{ key: 'partner', title: PARTNER_AGREEMENT_TITLE }]} signerName={facts.partner.signer_name}
            esign={{ kind: 'documents', role: 'partner', docs: [{ kind: 'request', ref: open.id, sha: open.sha, title: PARTNER_AGREEMENT_TITLE }] }}
            consent={PARTNER.consent}
            button="Sign" action={signOwnerPackage.bind(null, { packet: [], requests: [{ id: open.id, sha: open.sha, title: PARTNER_AGREEMENT_TITLE }], next: '/owner/partner-agreement' })} testId="portal-sign-form" /></section>
          : viewing ? <p className="small muted">{COMMON.readOnly}</p> : <PrepareDocs targets={[spec.target]} titles={[spec.title]} />}
        <p className="small muted">{COMMON.signHereNote} <Link prefetch={false} className="link" href="/owner/documents">{COMMON.documents}</Link>.</p>
      </div>
    </>
  );
}
