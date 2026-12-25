import { Act } from '@/features/admin/Act';
import { waitingWords, type ApprovalRow } from './model';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// Onboarding step 4 (1154): the staff members who confirmed the WhatsApp groups and wait for an Admin or a Fleet team member to approve.
// Approve opens their portal; Reject (with the reason, shown on their Welcome) keeps them held until they ask again. Shared by
// Admin > Settings > Staff onboarding and the Fleet portal's Field jobs page.
export function OnboardingApprovals({ rows, refresh, admin }: { rows: ApprovalRow[]; refresh: string[]; admin?: boolean }) {
  if (!rows.length) return <p className="small muted" data-testid="onboarding-approvals-empty">Nobody is waiting for onboarding approval.</p>;
  const others = rows.filter((r) => !r.self);
  return (
    <div className="stack" id="onboarding-approvals" data-testid="onboarding-approvals">
      <p className="small"><b>{rows.filter((r) => r.step !== 'whatsapp').length}</b> ready for your approval{rows.some((r) => r.step === 'whatsapp') ? `, ${rows.filter((r) => r.step === 'whatsapp').length} waiting only on the WhatsApp groups` : ''}.</p>
      {admin && others.filter((r) => r.step !== 'whatsapp').length > 1 && <div><Act ops action="staff_onboarding_approve_all" label={`Approve all ${others.filter((r) => r.step !== 'whatsapp').length}`} variant="primary" refresh={refresh} done="Approved."
        confirm={`Approve the onboarding of ${others.filter((r) => r.step !== 'whatsapp').map((r) => r.name).join(', ')}?`} testId="onboarding-approve-all" /></div>}
      <ul className="mr-list">{/* order: the longest waiting first (REQ-109) */ rows.map((r) => (
        <li key={r.user_id} data-testid={`onboarding-approval-${r.user_id}`}>
          <span><b>{r.name}</b> ({r.functions.join(', ') || 'staff'}){r.asked_at ? `, asked ${when(r.asked_at)}` : ''}{r.reject_reason ? `. Rejected: ${r.reject_reason}` : ''}
            {waitingWords(r.waiting_on) && <span className="small muted" data-testid={`onboarding-waiting-${r.user_id}`}><br />{waitingWords(r.waiting_on)}</span>}</span>
          {r.self ? <span className="small muted">Someone else approves your own onboarding.</span> : r.step === 'whatsapp' ? (admin
            ? <span className="adm-actions"><Act ops action="staff_whatsapp_approve" payload={{ user: r.user_id }} label="Confirm WhatsApp and approve" variant="primary" refresh={refresh} done="Approved."
                confirm={`Mark ${r.name}'s WhatsApp groups confirmed and approve their onboarding? Their portal opens now.`} testId={`onboarding-wa-approve-${r.user_id}`} /></span>
            : <span className="small muted">An Admin confirms the WhatsApp groups (or they do, on Welcome).</span>) : <span className="adm-actions">
            <Act ops action="staff_onboarding_approve" payload={{ user: r.user_id }} label={`Approve ${r.name}'s onboarding`} variant="primary" refresh={refresh} done="Approved."
              confirm={`Approve ${r.name}'s onboarding? Their portal opens now.`} testId={`onboarding-approve-${r.user_id}`} />
            <Act ops action="staff_onboarding_reject" payload={{ user: r.user_id }} label="Reject" title={`Reject ${r.name}'s onboarding`} submitLabel="Reject" refresh={refresh} done="Rejected."
              fields={[{ name: 'reason', label: 'Reason (they see it on Welcome)', required: true, placeholder: 'For example: join the Sales group with your work number' }]} testId={`onboarding-reject-${r.user_id}`} />
          </span>}
        </li>))}</ul>
      <p className="small muted">Ready means the academy is passed, the agreement signed and the WhatsApp groups confirmed. Each row says what is missing. Their portal opens once approved.</p>
    </div>
  );
}
