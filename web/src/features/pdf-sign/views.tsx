import { newestFirst } from '@/lib/sort';
import { notFound } from 'next/navigation';
import Link from '@/components/Link';
import { Badge } from '@/features/admin/ui';
import { PdfLayoutEditor } from '@/features/admin/company-documents/PdfLayoutEditor';
import { when } from '@/features/agreement/model';
import { signMay, signRead } from '@/server/pdf-sign';
import { PDF_SIGN_NOT_YET, signBase, statusTone, statusWord, type SignDoc, type SignPortal, type SignRow } from './model';
import { PdfSignNew } from './PdfSignNew';
import { PdfSignSigners, PdfSignSteps } from './PdfSignEdit';

// REQ-1339 (7552): Send to sign, the same two screens in the Admin, staff and owner portal: the list with the upload, and one
// document (a draft with its places, then who opened and signed it, then the signed copy). The database decides what each sees.
export const SEND_TO_SIGN = 'Send to sign';

// the owner portal has its own badge (portal.css); Admin and staff share the admin one
const SignBadge = ({ portal, s, signers }: { portal: SignPortal; s: SignDoc['status']; signers: Array<{ signed: boolean }> }) => (portal === 'owner'
  ? <span className={`badge ${s === 'sent' || s === 'expired' ? 'badge--red' : 'badge--outline'}`}>{statusWord(s, signers)}</span> : <Badge s={statusTone(s)}>{statusWord(s, signers)}</Badge>);

export async function SendToSignList({ portal }: { portal: SignPortal }) {
  const [rows, may] = await Promise.all([signRead<SignRow[]>(portal, 'pdf_sign_list'), portal !== 'owner' || signMay(portal)]);
  return (
    <div className="stack-lg">
      <section className="pt-card stack" aria-labelledby="pds-new"><h2 className="d4" id="pds-new">Upload a PDF</h2>{may ? <PdfSignNew portal={portal} /> : <p className="small muted" data-testid="pdf-sign-not-yet">{PDF_SIGN_NOT_YET}</p>}</section>
      <section className="stack" aria-labelledby="pds-list"><h2 className="d4" id="pds-list">Sent and drafts</h2>
        {!rows.length ? <p className="small muted" data-testid="pdf-sign-none">Nothing sent yet.</p>
          : <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }} data-testid="pdf-sign-list">{newestFirst(rows, 'created_at').map((r) => (
            <li key={r.id} className="pt-card" data-testid="pdf-sign-row">
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
                <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <p className="strong"><Link className="link" prefetch={false} href={`${signBase(portal)}/${r.id}`}>{r.title}</Link></p>
                  <p className="small muted">{r.signers.map((s) => s.name).join(', ')}. {r.completed_at ? `Signed ${when(r.completed_at)}` : r.sent_at ? `Sent ${when(r.sent_at)}` : `Made ${when(r.created_at)}`}{r.sender && !r.mine ? `, by ${r.sender}` : ''}</p>
                </div>
                <span className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}><SignBadge portal={portal} s={r.status} signers={r.signers} />
                  {r.has_copy && <a className="btn btn--ghost btn--sm" href={`${signBase(portal)}/${r.id}/signed`} target="_blank" rel="noreferrer">Signed copy</a>}</span>
              </div>
            </li>))}</ul>}
      </section>
    </div>
  );
}

export async function signDoc(portal: SignPortal, id: string): Promise<SignDoc> {
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await signRead<SignDoc>(portal, 'pdf_sign_one', { id }).catch((e: Error) => { if (/not found/i.test(e.message)) return null; throw e; });
  return d ?? notFound();
}

export function SendToSignOne({ portal, d }: { portal: SignPortal; d: SignDoc }) {
  const base = `${signBase(portal)}/${d.id}`;
  const draft = d.status === 'draft';
  const open = d.status === 'sent' || d.status === 'expired';
  return (
    <div className="stack-lg">
      <section className="pt-card stack" aria-labelledby="pds-state">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}><h2 className="d4" id="pds-state">Signers</h2><span data-testid="pdf-sign-status"><SignBadge portal={portal} s={d.status} signers={d.signers} /></span></div>
        {draft ? <PdfSignSigners portal={portal} id={d.id} signers={d.signers.map((s, i) => ({ name: s.name, email: s.email, role_label: s.role_label, from: i }))} />
          : <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 'var(--s-2)' }} data-testid="pdf-sign-people">{/* order: the order they sign in */ d.signers.map((s) => (
            <li key={s.id} style={{ overflowWrap: 'anywhere' }}><span className="strong">{s.name}</span>, {s.role_label}<br />
              <span className="small muted">{s.email}. {s.signed_at ? `Signed ${when(s.signed_at)}` : s.viewed_at ? `Opened ${when(s.viewed_at)}, not signed` : 'Not opened yet'}{s.expired && d.status === 'sent' ? '. Link expired: send a reminder' : ''}</span></li>))}</ul>}
        {open && d.expires_at && <p className="small muted">{d.status === 'expired' ? 'Links stopped working' : 'Links work until'}: {when(d.expires_at)}</p>}
        {d.status === 'signed' && (d.has_copy ? <p><a className="btn btn--primary btn--sm" href={`${base}/signed`} target="_blank" rel="noreferrer" data-testid="pdf-sign-copy">Open the signed copy</a></p>
          : <p className="small muted" data-testid="pdf-sign-making">The signed copy is being made. It comes by email in a few minutes.</p>)}
        {(draft || open) && <PdfSignSteps portal={portal} id={d.id} canRemind={open} draft={draft} />}
      </section>
      <section className="pt-card stack" aria-labelledby="pds-pages"><h2 className="d4" id="pds-pages">{draft ? 'Where they sign' : 'The document'}</h2>
        <PdfLayoutEditor key={d.signers.map((s) => s.id).join()} source={`${base}/source`} sign={{ portal, id: d.id }} signers={d.signers.map((s) => ({ name: s.name, role_label: s.role_label }))} initial={d.layout} readOnly={!draft} />
      </section>
    </div>
  );
}
