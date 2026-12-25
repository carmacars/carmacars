import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { rpc } from '@/lib/db/repo';
import { PackageSignForm } from '@/features/signing/PackageSignForm';
import { SignProgress, SignSummary, type SummaryRow } from '@/features/signing/Progress';
import { signPortalPackage } from '@/server/actions/signing';
import { viewAs } from '@/server/view-as';
import { homeAddressOf } from '@/features/staff/HomeAddress';
import { safeSummary } from '@/features/person-agreements/model';
import { DataCheckModal } from '@/features/data-checks/DataCheckModal';
import { dataChecks } from '@/server/data-checks';
import { SIGN } from '@/features/app-words/investor';

// The signing pages of the investor, VA and Field portals (migrations 0044 and 0049): every document waiting for the
// person's signature in one package (a generated agreement shows the key values it was filled with, each with a Fix
// note), one signature for all of them, given with the signing steps of every signature (0193: a code to the phone or
// email, the reading, the key terms initialled, the consents, the drawn signature), and what is already signed. A single
// document has its own page too.
type Open = { id: string; doc_type: string; title: string; document_id: string; sent_at: string; extra?: { summary?: SummaryRow[]; generated?: boolean } };
type Signed = { id: string; doc_type: string; title: string; document_id: string | null; signed_document_id?: string | null; method: string; signed_on: string; awaiting_countersignature?: boolean };
type Facts = { id: string; doc_type: string; title: string; status: string; signer_name: string; document_id: string; document_sha256: string; signed_at: string | null; method: string | null;
  signed_document_id: string | null; agreement_number: string | null; extra?: { summary?: SummaryRow[]; generated?: boolean } };
const SR = { role: 'service_role' as const };
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso));
const portalOf = (base: string) => (base.startsWith('/investor') ? 'investor' as const : 'staff' as const);
const consent = SIGN.consent;

export async function signCount(userId: string): Promise<number> {
  const r = (await rpc('my_sign_requests', { p_by: userId }, SR).catch(() => null)) as unknown as { open: Open[] } | null;
  return r?.open.length ?? 0;
}

/** What the person has to sign (each open document's facts) and what is signed: the page below and the app's screen
 *  (server/mobile/areas/investor.ts) read the same. */
export async function signPackage(userId: string): Promise<{ open: Facts[]; signed: Signed[] }> {
  const r = (await rpc('my_sign_requests', { p_by: userId }, SR)) as unknown as { open: Open[]; signed: Signed[] };
  const facts = (await Promise.all(r.open.map((x) => rpc('sign_request_facts', { p_by: userId, p_id: x.id }, SR).catch(() => null)))) as unknown as Array<Facts | null>;
  return { open: facts.filter((f): f is Facts => !!f && f.status === 'sent'), signed: r.signed };
}
/** One document sent to sign, or null when it is not this person's. */
export const signFacts = async (userId: string, id: string) => (/^[0-9a-f-]{36}$/.test(id) ? (await rpc('sign_request_facts', { p_by: userId, p_id: id }, SR).catch(() => null)) as unknown as Facts | null : null);

export async function SignList({ userId, base, embedded = false }: { userId: string; base: string; /** a tab of a page that has its own h1 (the investor's Documents, r27) */ embedded?: boolean }) {
  const { open, signed } = await signPackage(userId);
  const r = { signed };
  const viewing = !!(await viewAs());
  // r48 FE (3196): nothing to sign because the agreement waits for something the person gives: ask for it right here
  const needs = !open.length && !viewing && portalOf(base) === 'staff' ? (await dataChecks(userId, 'staff')).filter((i) => i.key === 'staff_agreement') : [];
  const summary = safeSummary(open.flatMap((f) => (f.extra?.summary ?? []).map((row) => ({ ...row, label: open.length > 1 ? `${f.title}: ${row.label}` : row.label }))));
  return (
    <div className="stack-lg">
      <header className="stack">{embedded ? <h2 className="d3">{SIGN.title}</h2> : <h1 className="d2">{SIGN.title}</h1>}
        <p className="muted">{open.length ? SIGN.leadOpen(open.length) : needs.length ? 'Your agreement is not ready yet: it needs what is below. Save it and the agreement is made and appears here to sign.' : SIGN.leadNone}</p></header>
      {needs.length > 0 && <DataCheckModal issues={needs} inline />}
      <SignProgress items={[...r.signed.map((x) => ({ key: x.id, label: x.title, done: true, note: x.method === 'paper' ? SIGN.paperNote : null })),
        ...open.map((x) => ({ key: x.id, label: x.title, done: false, here: true }))]} />
      {open.length > 0 && (
        <div className="pt-split">
          <div className="stack-lg">
            <SignSummary rows={summary} next={SIGN.checkNext} />
            <section className="pt-card stack" aria-labelledby="sg-open"><h2 className="d4" id="sg-open">{SIGN.documents(open.length)}</h2>
              <ul className="ow-rows" data-testid="sign-open" data-guide="sign-open">{open.map((x) => (
                <li key={x.id}><span><b>{x.title}</b>{x.agreement_number ? `, ${x.agreement_number}` : ''}</span>
                  <span className="ow-meta"><a className="link" href={`/sign-document/${x.document_id}`} target="_blank" rel="noreferrer" data-testid="sign-read">{SIGN.readPdf}</a></span></li>))}</ul>
              <p className="small muted">{SIGN.questions}</p></section>
          </div>
          <aside className="pt-split__aside">
            <section className="pt-card" aria-labelledby="sg-sign"><h2 className="d4" id="sg-sign">{SIGN.sign}</h2>
              {viewing ? <p className="small muted">{SIGN.readOnly}</p> : (
                <PackageSignForm docs={open.map((x) => ({ key: x.id, title: x.title }))} signerName={open[0]!.signer_name} investment={open.some((x) => x.doc_type === 'investment_agreement')}
                  esign={{ kind: 'documents', role: portalOf(base) === 'investor' ? 'investor' : 'staff', docs: open.map((x) => ({ kind: 'request' as const, ref: x.id, sha: x.document_sha256, title: x.title })) }}
                  statements={open.some((x) => x.doc_type === 'investment_agreement') ? [{ code: 'schedule_c', text: SIGN.schedule_c }] : []}
                  consent={consent(open.length)} button={open.length > 1 ? SIGN.signAll(open.length) : SIGN.sign} testId="portal-sign-form"
                  action={signPortalPackage.bind(null, { requests: open.map((x) => ({ id: x.id, sha: x.document_sha256, title: x.title, doc_type: x.doc_type })), portal: portalOf(base), next: base })} />
              )}
            </section>
          </aside>
        </div>
      )}
      <section className="stack" aria-labelledby="sg-done"><h2 className="pt-section-title" id="sg-done">{SIGN.signed}</h2>
        {r.signed.length ? <ul className="ow-rows" data-testid="sign-done" data-guide="sign-done">{newestFirst(r.signed, 'signed_on').map((x) => (
          <li key={x.id}><span><b>{x.title}</b></span><span className="ow-meta"><span>{SIGN.signedHow(x.method === 'paper', day(x.signed_on))}</span>{x.awaiting_countersignature && <span data-testid="awaiting-countersignature">{SIGN.countersign}</span>}
            {(x.signed_document_id ?? x.document_id) && <a className="link" href={`/sign-document/${x.signed_document_id ?? x.document_id}`}>{x.method === 'paper' ? SIGN.scan : SIGN.signedCopy}</a>}</span></li>))}</ul>
          : <p className="pt-empty muted">{SIGN.nothingSigned}</p>}
      </section>
    </div>
  );
}

export async function SignOne({ userId, base, id }: { userId: string; base: string; id: string }) {
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const f = await signFacts(userId, id);
  if (!f) notFound();
  const viewing = !!(await viewAs());
  const inv = f.doc_type === 'investment_agreement';
  // a staff agreement (0059): the staff member's own home address comes first (the layout asks for it at the top)
  const staffPortal = base.startsWith('/staff/field') ? 'field' : base.startsWith('/staff') ? 'va' : null;
  const needsAddress = f.doc_type === 'staff_agreement' && staffPortal !== null && !viewing && (await homeAddressOf(userId, staffPortal)).missing;
  return (
    <div className="stack-lg">
      <p><Link prefetch={false} className="link" href={base}>{SIGN.back}</Link></p>
      <header className="stack"><h1 className="d2">{f.title}</h1>{f.agreement_number && <p className="muted">{SIGN.agreement(f.agreement_number)}</p>}
        {f.status === 'sent' && <p data-testid="sign-one-next" data-guide="sign-one-next">{SIGN.oneNext}</p>}</header>
      {f.status === 'signed' ? (
        <section className="ow-status ow-status--paid" data-testid="sign-one-signed"><h2 className="d3">{SIGN.signed}</h2>
          <p>{SIGN.oneSigned(f.method === 'paper', f.signed_at ? day(f.signed_at) : null)}</p>
          <p><a className="btn btn--ghost" href={`/sign-document/${f.signed_document_id ?? f.document_id}`}>{SIGN.openSigned}</a></p></section>
      ) : f.status !== 'sent' ? (
        <p className="pt-empty muted">{SIGN.withdrawn}</p>
      ) : (
        <>
          <SignSummary rows={safeSummary(f.extra?.summary ?? [])} next={SIGN.checkNextOne} />
          <section className="pt-card stack" aria-labelledby="sg-read"><h2 className="d4" id="sg-read">{SIGN.read}</h2>
            <p><a className="btn btn--ghost" href={`/sign-document/${f.document_id}`} target="_blank" rel="noreferrer" data-testid="sign-read">{SIGN.openPdf}</a></p>
            <p className="small muted">{SIGN.opensNew}</p></section>
          <section className="pt-card stack" aria-labelledby="sg-sign"><h2 className="d4" id="sg-sign">{SIGN.sign}</h2>
            {viewing ? <p className="small muted">{SIGN.readOnly}</p>
              : needsAddress ? <p className="small" data-testid="sign-needs-address">First add your home address on your profile. Then you can sign.</p>
              : <PackageSignForm docs={[{ key: f.id, title: f.title }]} signerName={f.signer_name} investment={inv}
                  esign={{ kind: 'documents', role: portalOf(base) === 'investor' ? 'investor' : 'staff', docs: [{ kind: 'request', ref: f.id, sha: f.document_sha256, title: f.title }] }}
                  statements={inv ? [{ code: 'schedule_c', text: SIGN.schedule_c }] : []}
                  consent={consent(1)} button={SIGN.sign} testId="portal-sign-form"
                  action={signPortalPackage.bind(null, { requests: [{ id: f.id, sha: f.document_sha256, title: f.title, doc_type: f.doc_type }], portal: portalOf(base), next: base })} />}</section>
        </>
      )}
    </div>
  );
}
