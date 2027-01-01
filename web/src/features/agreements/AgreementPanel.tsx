import { stop } from '@/lib/clock';
import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { Card } from '@/features/admin/ui';
import { door } from '@/server/door';
import { when } from '@/features/agreement/model';
import { AgreementActions, AgreementEditAll, MarkSignedFromScreenshot, MissingFields, type AgreementCurrent, type Missing } from './AgreementActions';
import { AgreementWording, type WordingChange } from './AgreementWording';
import { CLAUSES, standardText } from '@/features/agreement/wording';
import { blindSpotBoxes } from './BlindSpotBoxes';
import { BlindSpotBoxesForm } from './BlindSpotBoxesForm';
import { ToolPane, ToolsProvider } from '@/features/admin/MoreMenu';
import { DisputePack, type DisputePackView } from '@/features/disputes/DisputePack';

// The booking page's Agreement card (migration 0154), for an Admin and the assistants: the current version of the two
// rental agreements and every earlier one (what changed, both PDFs, who signed or countersigned), a version waiting for
// signatures (resend the links, or sign on this device), what the agreements still print blank (fill it here; check-in
// stops on what a claim needs unless an Admin overrides with a reason), and the dispute evidence pack.
interface Version {
  id: string; version_no: number; kind: string; material: boolean; status: string; created_at: string; signed_at: string | null; note: string | null;
  countersigned_name: string | null; changes: Array<{ key?: string; label: string; before: string; after: string; material: boolean }>; carmacars: string | null; blindspot: string | null;
  signers: Array<{ id: string; role: string; name: string; status: string; signed_at: string | null; has_email: boolean; has_mobile: boolean }>;
}
interface State {
  booking_id: string; booking_number: string; status: string; plan_state: string; pending: { kind: string; material: boolean; changes: unknown[] } | null;
  versions: Version[]; waiting: { version_no: number; signers: Array<{ id: string; name: string; role: string; token: string }> } | null;
  missing: Missing[]; overrides: Array<{ at: string; reason: string; by: string | null }>; job: { due_at: string; attempts: number; last_error: string | null } | null; is_admin: boolean; /** 5921: Admin or staff who check cars out */ can_override?: boolean;
  /** 0195: the blanks the renter fills in from their account */
  renter_missing?: Array<{ key: string; label: string }>;
  /** 0183: every printed field with its value */
  current?: AgreementCurrent;
  /** 0198: the clauses worded for this booking, and every change */
  wording?: { is_admin: boolean; wording: Record<string, { action: string; text: string | null }>; history: WordingChange[] };
  disputes: Array<{ id: string; status: string; built_at: string | null; staged_at: string | null; submitted_at: string | null; document_id: string | null; error: string | null; size: number | null }>;
}
const KIND: Record<string, string> = { signed: 'as signed', pickup: 'as picked up', return: 'as returned', change: 'changed', correction: 'corrected' };
const STATUS: Record<string, string> = { signed: 'signed', filed: 'filed', awaiting_signature: 'waiting for signature', superseded: 'replaced' };

export async function AgreementPanel({ b, base, userId, aal, docBase, finance, openDocs = true }: { b: { id: string; status: string }; base: string; userId: string; aal?: 'aal1' | 'aal2' | null; docBase: string; finance: boolean;
  /** false for a role whose file route would answer 404 (fleet, sales): the versions show without their PDF links */
  openDocs?: boolean }) {
  const s = await door<State>(userId, 'ops_read', 'agreement_state', { booking: b.id }, aal).catch(() => null);
  if (!s) return null;
  const required = s.missing.filter((m) => m.required);
  const current = s.versions.find((v) => v.status !== 'superseded' && v.status !== 'awaiting_signature') ?? s.versions[0];
  const refresh = [base];
  const bsBoxes = openDocs ? await blindSpotBoxes(s.booking_id, userId) : null;
  // 5350 (REQ-037): the dispute pack with its deadline and checklist, for an Admin or Finance
  const pack = finance || s.is_admin ? await door<DisputePackView>(userId, 'ops_read', 'dispute_pack_view', { booking: b.id }, aal).catch(() => null) : null;
  return (
    <Card title="Rental agreements" testId="agreement-panel" tone={s.waiting || required.length ? 'warn' : undefined}>
      <ToolsProvider><div className="stack">
        {s.versions.length === 0 ? <p className="small muted">Versions start once the agreement is signed; until then it follows the booking.</p> : <>
          {current && <p data-testid="agreement-current">Current: <b>version {current.version_no}</b> ({KIND[current.kind] ?? current.kind}), {STATUS[current.status] ?? current.status} {stop(when(current.signed_at ?? current.created_at))}
            {openDocs && current.carmacars && <> <a className="link" href={`${docBase}/${current.carmacars}`} target="_blank" rel="noreferrer">CarmaCars PDF</a></>}
            {openDocs && current.blindspot && <> · <a className="link" href={`${docBase}/${current.blindspot}`} target="_blank" rel="noreferrer">Blind Spot PDF</a></>}</p>}
          {s.waiting && <div className="alert alert--warn" role="status" data-testid="agreement-waiting"><span className="alert__title">Agreement v{s.waiting.version_no} waiting for signature</span>
            <span>{s.waiting.signers.map((g) => g.name).join(', ')}. The link went by email and text. <span className="row" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
              {s.waiting.signers.map((g) => <Link key={g.id} prefetch={false} className="btn btn--ghost btn--sm" href={`/sign/agreement/${g.token}?in_person=1`} data-testid={`agreement-sign-here-${g.role}`}>{g.name.split(' ')[0]} signs on this device</Link>)}</span></span></div>}
          {s.pending && <p className="small muted" data-testid="agreement-pending">A new version ({KIND[s.pending.kind] ?? s.pending.kind}) is being made{s.job?.last_error ? `; the last try failed: ${s.job.last_error}` : '.'}</p>}
          <details data-testid="agreement-history"><summary className="link">Every version ({s.versions.length})</summary>
            <ol className="stack" style={{ paddingLeft: '1.2rem' }} reversed>{newestFirst(s.versions, 'created_at').map((v) => (
              <li key={v.id} className="small" data-testid={`agreement-version-${v.version_no}`}><b>Version {v.version_no}</b>, {KIND[v.kind] ?? v.kind}, {STATUS[v.status] ?? v.status}, {when(v.created_at)}{v.countersigned_name ? `, countersigned by ${v.countersigned_name}` : ''}{v.note ? `. ${v.note}` : ''}.
                {openDocs && v.carmacars && <> <a className="link" href={`${docBase}/${v.carmacars}`} target="_blank" rel="noreferrer">CarmaCars</a></>}{openDocs && v.blindspot && <> · <a className="link" href={`${docBase}/${v.blindspot}`} target="_blank" rel="noreferrer">Blind Spot</a></>}
                {v.changes.length > 0 && <ul>{v.changes.map((c, i) => c.key?.startsWith('wording.')
                  // a clause's wording: before and after in full, and the standard wording beside them
                  ? <li key={i} data-testid="agreement-wording-change">{c.label}{c.material ? ' (signed again)' : ''}: {c.before.length > 60 ? 'changed' : c.before} → {c.after.length > 60 ? 'changed' : c.after}
                      <details><summary className="link xs">What changed</summary>
                        <p className="xs"><b>Before</b></p><pre className="xs" style={{ whiteSpace: 'pre-wrap' }}>{c.before}</pre>
                        <p className="xs"><b>Now</b></p><pre className="xs" style={{ whiteSpace: 'pre-wrap' }}>{c.after}</pre>
                        {standardText(c.key.slice(8)) && <><p className="xs"><b>Standard wording</b></p><pre className="xs" style={{ whiteSpace: 'pre-wrap' }}>{standardText(c.key.slice(8))}</pre></>}
                      </details></li>
                  : <li key={i}>{c.label}: {c.before} → {c.after}{c.material ? ' (signed again)' : ''}</li>)}</ul>}
                {v.signers.length > 0 && <p className="xs muted">Signers: {v.signers.map((g) => `${g.name} ${g.status === 'signed' ? `signed ${when(g.signed_at)}` : g.status}`).join('; ')}</p>}
              </li>))}</ol>
          </details>
        </>}
        {(s.renter_missing?.length ?? 0) > 0 && ['pending_payment', 'confirmed', 'on_rent'].includes(s.status) && <p className="small" role="status" data-testid="agreement-renter-waiting"><b>Waiting for the renter&apos;s details:</b> {s.renter_missing!.map((m) => m.label).join('; ')}. Their account asks before they sign and pay; you can fill them below.</p>}
        <MissingFields booking={s.booking_id} missing={s.missing} refresh={refresh} isAdmin={s.can_override ?? s.is_admin} overrides={s.overrides} />
        {/* REQ-455: the editing tools fold away; the summary line, a waiting signature and missing details stay in view */}
        <details className="agreement-tools" open={!!s.waiting || required.length > 0} data-testid="agreement-tools"><summary className="link">Edit, fill and send</summary><div className="stack">
        {s.wording?.is_admin ? <AgreementWording booking={s.booking_id} refresh={refresh} now={s.wording.wording} history={s.wording.history}
            clauses={CLAUSES.map((c) => ({ code: c.code, part: c.part, title: c.title, removable: c.removable, editable: c.editable, standard: standardText(c.code) }))} />
          : s.wording && Object.keys(s.wording.wording).length > 0 && <p className="small" data-testid="agreement-wording-note">{Object.keys(s.wording.wording).length} clause{Object.keys(s.wording.wording).length === 1 ? ' is' : 's are'} worded for this booking by an Admin.</p>}
        {s.current && <AgreementEditAll booking={s.booking_id} current={s.current} refresh={refresh} isAdmin={s.is_admin} />}
        {bsBoxes && <ToolPane id="blindspot"><BlindSpotBoxesForm booking={s.booking_id} boxes={bsBoxes.boxes} log={bsBoxes.log} refresh={refresh} /></ToolPane>}
        <AgreementActions booking={s.booking_id} refresh={refresh} waiting={!!s.waiting} finance={finance || s.is_admin} disputes={s.disputes} docBase={openDocs ? docBase : ''}
          edit={!!s.current} wording={!!s.wording?.is_admin} blindspot={!!bsBoxes} />
        {s.is_admin && ['pending_payment', 'confirmed'].includes(s.status) && <MarkSignedFromScreenshot booking={s.booking_id} refresh={refresh} />}
        {pack && (pack.pack ? <DisputePack v={pack} refresh={refresh} docBase={openDocs ? docBase : ''} />
          : <details data-testid="dispute-pack-closed"><summary className="link small">Dispute evidence pack (deadline, IDs)</summary><DisputePack v={pack} refresh={refresh} docBase={openDocs ? docBase : ''} /></details>)}
        </div></details>
      </div></ToolsProvider>
    </Card>
  );
}
