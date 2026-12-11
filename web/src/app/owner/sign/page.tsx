import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { money, pct } from '@/lib/format';
import { rpc } from '@/lib/db/repo';
import { Back } from '@/features/portal/Blocks';
import { AgreementView } from '@/features/agreement/AgreementView';
import { CONFIRMATIONS, confirmationsOf, documentBlocks, packetKeys, PENDING, PREVIEW_NOTICE, titleOf, type OwnerAgreementFacts, type PacketKey } from '@/features/owner-agreement/model';
import { partnerAgreementBlocks, PARTNER_AGREEMENT_TITLE } from '@/features/partner/agreement';
import { OwnerPackage } from '@/features/signing/OwnerPackage';
import type { EsignDoc } from '@/features/signing/types';
import { SignProgress, SignSummary, type ProgressItem, type SummaryRow } from '@/features/signing/Progress';
import { requireOwner } from '@/server/owner/data';
import { findOpen, formABFacts, formSpec, ownerAgreementFacts, ownerAgreementPreviewFacts, packetSpecs, partnerFacts, partnerSpec } from '@/server/signing/prepare';
import { PrepareDocs } from '@/features/signing/PrepareDocs';
import { SignTrouble } from './SignTrouble';
import { signOwnerPackage, type OwnerPackageSpec } from '@/server/actions/signing';
import { viewAs } from '@/server/view-as';

import { WhyDisabled } from '@/components/WhyDisabled';
import { COMMON, inPackageOf, ownerRows, partnerRows, SIGN, signItems, type ChecklistItem } from '@/features/app-words/owner-docs';
export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Sign your documents', path: '/owner/sign', noindex: true, description: 'Everything you sign with CarmaCars, filled from your records, signed once.' });

const SR = { role: 'service_role' as const };
type Checklist = { items: ChecklistItem[]; done: number; total: number };
type ScreenForm = { code: 'A' | 'B'; title: string; status: 'needed' | 'signed' };

// Signing, simply (migration 0049): every document the owner still signs, filled from what they already gave us, in one
// package. A short list of the key values with a Fix link for each, the full text one tap away, then the signing steps of
// every signature (0193: a code to the phone or email, the reading, the confirmations initialled, the consents, the drawn
// signature), one button. Forms C and D are signed on screen with the witnesses beside the owner on the same device
// (0720, the owner's decision of November 7: no paper signature for anyone): they show in the checklist with their own page.
export default async function OwnerSign() {
  const { user, home } = await requireOwner('/owner/sign');
  try {
    return await SignPage({ user, home });
  } catch (e) {
    // a redirect or another of Next's own signals goes on; anything else is shown as a friendly message (and logged)
    if (e && typeof e === 'object' && 'digest' in e && /^NEXT_|^DYNAMIC_SERVER_USAGE/.test(String((e as { digest: unknown }).digest))) throw e;
    console.error('owner sign page', e);
    return <SignTrouble />;
  }
}

async function SignPage({ user, home }: Awaited<ReturnType<typeof requireOwner>>) {
  const viewing = !!(await viewAs());
  const partner = home.kind === 'partner';
  // what this package holds, read in parallel; no PDF is made here (migration 0077)
  const [checklist, facts, screen, pFacts] = await Promise.all([
    rpc('server_my_signing_checklist', { p_by: user.id }, SR).catch(() => null) as unknown as Promise<Checklist | null>,
    partner ? Promise.resolve(null) : ownerAgreementFacts(home.owner.id, user.id),
    partner ? Promise.resolve([] as ScreenForm[]) : (rpc('owner_screen_forms', { p_by: user.id }, SR).catch(() => []) as unknown as Promise<ScreenForm[]>).then((x) => x.filter((f) => f.status !== 'signed')),
    partner && home.partner?.agreement_status !== 'signed' ? partnerFacts(user.id) : Promise.resolve(null)
  ]);
  const packetSpecsList = facts ? await packetSpecs(facts, home.owner.id, user.id) : [];
  const formSpecs = await Promise.all(screen.map(async (f) => formSpec(user.id, f.code, await formABFacts(user.id, f.code))));
  const paSpec = pFacts ? await partnerSpec(user.id, pFacts) : null;
  const all = [...packetSpecsList, ...formSpecs, ...(paSpec ? [paSpec] : [])];
  const open = await findOpen(user.id, all);
  const missing = all.filter((d) => !open.has(d.key));

  const packet = { facts, docs: packetSpecsList.map((d) => ({ key: (d.target as { key: PacketKey }).key, title: d.title, blocks: d.blocks, sha: open.get(d.key)?.sha ?? '' })) };
  const forms = formSpecs.map((d) => ({ code: (d.target as { code: 'A' | 'B' }).code, id: open.get(d.key)?.id ?? '', sha: open.get(d.key)?.sha ?? '', title: d.title, blocks: d.blocks }));
  const pa = paSpec && pFacts ? { id: open.get(paSpec.key)?.id ?? '', sha: open.get(paSpec.key)?.sha ?? '', facts: pFacts } : null;

  const docs = [
    ...packet.docs.map((d) => ({ key: d.key, title: d.title })),
    ...forms.map((f) => ({ key: `form-${f.code}`, title: f.title })),
    ...(pa ? [{ key: 'partner', title: PARTNER_AGREEMENT_TITLE }] : [])
  ];
  // what the signing session covers: each document with the SHA-256 shown (the database checks each, 0193)
  const esignDocs: EsignDoc[] = [
    ...packet.docs.map((d) => ({ kind: 'packet' as const, ref: d.key, sha: d.sha, title: d.title })),
    ...forms.map((x) => ({ kind: 'request' as const, ref: x.id, sha: x.sha, title: x.title })),
    ...(pa ? [{ kind: 'request' as const, ref: pa.id, sha: pa.sha, title: PARTNER_AGREEMENT_TITLE }] : [])
  ];
  const spec: OwnerPackageSpec = {
    packet: packet.docs.map((d) => ({ key: d.key, sha: d.sha, title: d.title })),
    requests: [...forms.map((f) => ({ id: f.id, sha: f.sha, title: f.title })), ...(pa ? [{ id: pa.id, sha: pa.sha, title: PARTNER_AGREEMENT_TITLE }] : [])]
  };

  // the checklist: what is in this package is marked; the rest says where it is done
  const inPackage = inPackageOf(packet.docs.length, forms.map((f) => f.code), !!pa);
  // before approval (0192): the agreements filled in from the application, read only, the terms pending
  const preview = !docs.length && !partner && home.vehicles.some((v) => v.onboarding_status === 'intake')
    ? await ownerAgreementPreviewFacts(home.owner.id, user.id).catch(() => null) : null;
  const previewDocs = preview?.preview ? packetKeys(preview).map((key) => ({ key, title: titleOf(preview, key), blocks: documentBlocks(preview, key) })) : [];
  const items: ProgressItem[] = signItems(checklist?.items ?? [], inPackage, previewDocs.length > 0);
  if (previewDocs.length && preview) return <PreviewPage facts={preview} docs={previewDocs} items={items} />;

  // the key values, each with where to fix it
  const f = packet.facts;
  const rows: SummaryRow[] = f ? ownerRows(f, { money, pct, pending: PENDING }) : pa ? partnerRows(pa.facts, pct) : [];

  const signer = f?.owner.signer_name ?? pa?.facts.partner.signer_name ?? home.owner.legal_name;
  const enrollment = packet.docs.some((d) => d.key === 'enrollment');
  return (
    <>
      <Back href="/owner">{COMMON.ownerPortal}</Back>
      <header className="stack">
        <p className="pt-kicker">{docs.length ? SIGN.kickerSome(docs.length) : SIGN.kickerNone}</p>
        <h1 className="d2">{docs.length ? SIGN.titleSome : SIGN.titleNone}</h1>
        {docs.length > 0 && <p className="muted">{SIGN.lead}</p>}
      </header>
      <SignProgress items={items} />
      {f?.waiting_for_owners && (
        <section className="ow-status" data-testid="owner-waiting-cosigners"><h2 className="d3">{SIGN.cosignTitle}</h2>
          <p>{SIGN.cosignBody}</p>
          <ul>{(f.cosigners ?? []).map((c) => <li key={c.id}>{c.name}: {SIGN.cosignState(c.status)}</li>)}</ul></section>
      )}
      {!docs.length ? (
        <div className="pt-empty"><p className="muted">{home.vehicles.some((v) => v.onboarding_status === 'intake') ? SIGN.emptyIntake : SIGN.emptyDone}</p>
          <Link prefetch={false} className="btn btn--primary" href="/owner/documents">{COMMON.documents}</Link></div>
      ) : (
        <div className="pt-split">
          <div className="stack-lg">
            <SignSummary rows={rows} />
            <section className="stack sg-docs" aria-labelledby="sg-docs-h">
              <h2 className="d4" id="sg-docs-h">{SIGN.docsTitle(docs.length)}</h2>
              <p className="small muted">{SIGN.docsLead}</p>
              {packet.docs.map((d) => <details key={d.key}><summary>{d.title}</summary><AgreementView blocks={d.blocks} id={`ow-doc-${d.key}`} label={d.title} /></details>)}
              {forms.map((x) => <details key={x.code}><summary>{x.title}</summary><AgreementView blocks={x.blocks} id={`form-${x.code.toLowerCase()}`} label={x.title} /></details>)}
              {pa && <details><summary>{PARTNER_AGREEMENT_TITLE}</summary><AgreementView blocks={partnerAgreementBlocks(pa.facts)} id="partner-agreement" label={PARTNER_AGREEMENT_TITLE} /></details>}
            </section>
          </div>
          <aside className="pt-split__aside">
            <section className="pt-card" aria-labelledby="ow-sign"><h2 className="d4" id="ow-sign">{SIGN.signTitle}</h2>
              {viewing ? <p className="small muted">{COMMON.readOnly}</p> : missing.length ? (
                <PrepareDocs targets={missing.map((d) => d.target)} titles={missing.map((d) => d.title)} />
              ) : (
                <OwnerPackage docs={docs} signerName={signer} role={partner ? 'partner' : 'owner'} esignDocs={esignDocs}
                  statements={enrollment ? (f ? confirmationsOf(f) : CONFIRMATIONS).map((c) => ({ code: c.code, text: c.text })) : []}
                  consent={SIGN.consent(docs.length, f?.cosigners ?? [])}
                  button={SIGN.button(docs.length)} action={signOwnerPackage.bind(null, spec)} />
              )}
            </section>
          </aside>
        </div>
      )}
    </>
  );
}

// Before approval (0192): the owner's two agreements filled in from the application, read only. The fees and the
// Revenue Share show as pending, never a number CarmaCars has not set; signing stays off until the terms are approved
// (the documents open for signature only once an Admin's terms make the agreements).
function PreviewPage({ facts: f, docs, items }: { facts: OwnerAgreementFacts; docs: Array<{ key: PacketKey; title: string; blocks: ReturnType<typeof documentBlocks> }>; items: ProgressItem[] }) {
  const rows: SummaryRow[] = ownerRows(f, { money, pct, pending: PENDING }, true);
  return (
    <>
      <Back href="/owner">{COMMON.ownerPortal}</Back>
      <header className="stack">
        <p className="pt-kicker">{SIGN.previewKicker}</p>
        <h1 className="d2">{SIGN.previewTitle}</h1>
        <p className="muted">{SIGN.previewLead}</p>
      </header>
      <p className="alert alert--warn" role="status" data-testid="owner-preview-pending"><span className="alert__title">{SIGN.previewAlert}</span><span>{PREVIEW_NOTICE}</span></p>
      <SignProgress items={items} />
      <div className="pt-split">
        <div className="stack-lg">
          <SignSummary rows={rows} title={SIGN.previewSummary} />
          <section className="stack sg-docs" id="ow-preview" aria-labelledby="sg-preview-h" data-testid="owner-preview-docs" data-guide="owner-preview-docs">
            <h2 className="d4" id="sg-preview-h">The documents ({docs.length})</h2>
            <p className="small muted">{SIGN.previewDocsLead(PENDING.toLowerCase())}</p>
            {docs.map((d) => <details key={d.key}><summary>{d.title}</summary><AgreementView blocks={d.blocks} id={`ow-preview-${d.key}`} label={`${d.title}, preview`} /></details>)}
          </section>
        </div>
        <aside className="pt-split__aside">
          <section className="pt-card stack" aria-labelledby="ow-sign"><h2 className="d4" id="ow-sign">{SIGN.signTitle}</h2>
            <p className="small">{PREVIEW_NOTICE} {SIGN.previewEmail}</p>
            <><button type="button" className="btn btn--primary" disabled aria-disabled="true" data-testid="owner-preview-sign" data-guide="owner-preview-sign" aria-describedby="why-page-199">{SIGN.previewButton}</button><WhyDisabled id="why-page-199" why={((true)) ? SIGN.previewWhy : null} /></>
            <Link prefetch={false} className="link small" href="/owner/documents">{COMMON.documents}</Link>
          </section>
        </aside>
      </div>
    </>
  );
}
