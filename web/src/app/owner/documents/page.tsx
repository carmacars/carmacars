import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { DOCS, govFormKind, kindWord, madeOn, missingList, screenFormStatus, witnessIntro } from '@/features/app-words/owner-docs';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { day } from '@/features/owner/Blocks';
import { ownerDocuments, ownerForms, requireOwner } from '@/server/owner/data';
import { rpc } from '@/lib/db/repo';
import { WitnessedForms, type WForm } from '@/features/owner/WitnessedForms';
import { DocumentList, DocumentRow } from '@/components/portal-ui';
import { readableMissing } from '@/features/onboarding/missing';
import { door, sessionAal } from '@/server/door';
import type { GovData } from '@/features/onboarding/GovernmentForms';
import { needsSignature, signBadge, type SignState } from '@/features/onboarding/sign-state';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Documents', path: '/owner/documents', noindex: true, description: 'Your agreements, schedules and registry form data.' });


export default async function OwnerDocuments() {
  const { user, home } = await requireOwner('/owner/documents');
  const [docs, forms, witnessed, screen] = await Promise.all([ownerDocuments(user), ownerForms(user),
    rpc('owner_witnessed_forms', { p_by: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as WForm[]).catch(() => [] as WForm[]),
    // Forms A and B, signed on screen (migration 0044)
    rpc('owner_screen_forms', { p_by: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as Array<{ code: string; title: string; status: string; method: string | null; signed_at: string | null; document_id: string | null }>).catch(() => [])]);
  const name = (id: string | null) => home.vehicles.find((v) => v.vehicle_id === id)?.name;
  // r35 (1000): signed or not, for each form (the owner signs each one on screen)
  const gov = await door<GovData>(user.id, 'ops_read', 'government_forms', { owner_id: home.owner.id }, await sessionAal()).catch(() => null);
  const signOf = new Map<string, { state: SignState | null; signable: boolean; car: string }>();
  for (const c of gov?.cars ?? []) for (const f of c.forms) signOf.set(f.id, { state: f.sign_state ?? null, signable: f.signable ?? true, car: c.vehicle_id });
  // a car still in intake: its agreements can be read now, filled in, and signed once approved (0192)
  const pending = home.kind !== 'partner' && home.vehicles.some((v) => v.onboarding_status === 'intake');
  return (
    <>
      <ChromePageHeader title={DOCS.title} purpose={DOCS.purpose} action={<Link prefetch={false} className="btn btn--ghost btn--sm" href="/owner/send-to-sign" data-testid="owner-send-to-sign">Send a PDF to sign</Link>} />
      <div className="pt-split">
        <div className="stack-lg">
        {home.kind === 'partner' && (
          <section className="pt-card pt-card--next" aria-labelledby="ow-pa" data-testid="owner-partner-agreement">
            <h2 className="d4" id="ow-pa">{DOCS.partnerTitle}</h2>
            <p className="small">{DOCS.partnerBody}</p>
            <p><Link prefetch={false} className="btn btn--primary btn--sm" href="/owner/partner-agreement" data-testid="partner-agreement-link">{DOCS.partnerButton}</Link></p>
          </section>
        )}
        {screen.length > 0 && <section className="stack" aria-labelledby="ow-ab"><h2 className="pt-section-title" id="ow-ab">{DOCS.screenTitle}</h2>
          <DocumentList testId="owner-screen-forms" label={DOCS.screenTitle}>{/* order: the forms to sign, in form order */ screen.map((f) => (
            <DocumentRow key={f.code} href={`/owner/documents/screen/${f.code.toLowerCase()}`} badge={DOCS.screenBadge} accent={f.status !== 'signed'} title={f.title}
              meta={f.signed_at ? <span>{day(f.signed_at)}</span> : <span>{DOCS.screenMeta}</span>}
              status={<span className={`badge ${f.status === 'signed' ? 'badge--outline' : 'badge--red'}`} data-testid="screen-form-status">{screenFormStatus(f.status, f.method)}</span>} />))}
          </DocumentList></section>}
        {witnessed.length > 0 && <section className="stack" id="ow-wit" aria-labelledby="ow-wit-h"><h2 className="pt-section-title" id="ow-wit-h">{DOCS.witnessTitle}</h2>
          <p className="small muted">{witnessIntro(witnessed)}</p>
          <WitnessedForms forms={witnessed} />
        </section>}
        <section className="stack" aria-labelledby="ow-docs"><h2 className="pt-section-title" id="ow-docs">{DOCS.filesTitle}</h2>
          {docs.length ? <><SortBar list="owner-my-documents" rows={docs} /><DocumentList testId="owner-docs" label={DOCS.filesTitle}><SortedItems list="owner-my-documents" rows={docs}>{(d) => (
            <DocumentRow key={d.id} external href={`/owner/documents/${d.id}`} title={d.title ?? kindWord(d.kind)}
              meta={<><span>{kindWord(d.kind)}</span>{name(d.vehicle_id) && <span>{name(d.vehicle_id)}</span>}<span>{day(d.created_at)}</span></>} />)}</SortedItems>
          </DocumentList></>
            : <p className="pt-empty muted">{DOCS.filesEmpty} {home.signing.needed && <Link prefetch={false} href="/owner/sign">{DOCS.signNow}</Link>}</p>}
          {pending && <p className="small" data-testid="owner-docs-preview"><Link prefetch={false} className="link" href="/owner/sign#ow-preview">{DOCS.previewLink}</Link>{DOCS.previewRest}</p>}
        </section>
        </div>
        <aside className="pt-split__aside">
          <section className="pt-card" id="ow-forms" aria-labelledby="ow-forms-h"><h2 className="d4" id="ow-forms-h">{DOCS.govTitle}</h2>
            <p className="small">{DOCS.govBody}</p>
            {forms.length ? <DocumentList testId="owner-gov-forms" label={DOCS.govTitle}>{newestFirst(forms, 'generated_at').map((f) => (
              <DocumentRow key={f.id} external href={f.official ? `/owner/documents/forms/${f.id}/official` : `/owner/documents/forms/${f.id}`} badge={DOCS.govBadge} title={f.form_code}
                meta={<><span>{govFormKind(f)}</span><span>{f.vehicle_name}</span><span data-testid="owner-gov-form-made">{madeOn(day(f.generated_at))}</span>{f.missing.length > 0 && <span>{missingList(readableMissing(f.missing))}</span>}
                  {(() => { const g = signOf.get(f.id); const b = g ? signBadge(g.state, g.signable) : null; return b ? <span data-testid="owner-gov-form-sign" data-state={g!.state}><b>{b.text}</b>{g && needsSignature(g.state, g.signable) ? <> <Link prefetch={false} className="link" href={`/owner/sign/forms/${g.car}`}>{g.state === 'changed' ? DOCS.signAgain : DOCS.sign}</Link></> : null}</span> : null; })()}</>} />))}
            </DocumentList>
              : <p className="small muted">{DOCS.govEmpty}</p>}
            <p className="small muted">{DOCS.govPay}</p>
          </section>
        </aside>
      </div>
    </>
  );
}
