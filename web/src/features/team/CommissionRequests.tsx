import { Card, PageHead, Table, $ } from '@/features/admin/ui';
import { Act } from '@/features/admin/Act';

// REQ-880 (6409, Mahad edit 14): a manager asks for a commission rate or a one-off amount for a member of their team; an Admin approves,
// changes or rejects it. Nothing changes before approval. The database checks every rule again.
export interface CrMember { id: string; name: string; rate_bps: number | null; scheme: string | null; month_cents: number }
export interface CrRequest { id: string; member: string; member_id: string; by: string; kind: 'percent' | 'one_off'; bps: number | null; amount_cents: number | null; start_on: string;
  reason: string; old_bps: number | null; status: 'pending' | 'approved' | 'rejected'; decided_at: string | null; decision_note: string | null; new_bps: number | null; created_at: string }
export interface CrData { admin: boolean; max_bps: number; members: CrMember[]; requests: CrRequest[] }

const pct = (bps: number | null) => (bps == null ? 'Default for their role' : `${(bps / 100).toFixed(2).replace(/\.00$/, '')}%`);
const ask = (r: CrRequest) => (r.kind === 'percent' ? pct(r.bps) : `${$(r.amount_cents ?? 0)} one-off`);
const STATUS: Record<string, string> = { pending: 'Waiting for an Admin', approved: 'Approved', rejected: 'Rejected' };

function History({ rows, admin }: { rows: CrRequest[]; admin: boolean }) {
  return (
    <Table rows={rows as unknown as Array<CrRequest & Record<string, unknown>>} testId="cr-list" empty="No requests yet." cols={[
      { key: 'member', label: 'Member' },
      ...(admin ? [{ key: 'by', label: 'Asked by' }] : []),
      { key: 'ask', label: 'Asked for', render: (r) => ask(r as unknown as CrRequest) },
      { key: 'old', label: 'Was', render: (r) => pct((r as unknown as CrRequest).old_bps) },
      { key: 'start_on', label: 'From' },
      { key: 'reason', label: 'Why' },
      { key: 'status', label: 'Status', render: (r) => {
        const q = r as unknown as CrRequest;
        return <span data-testid={`cr-status-${q.id}`}>{STATUS[q.status]}{q.status === 'approved' && q.kind === 'percent' ? `: ${pct(q.new_bps)}` : ''}{q.decision_note ? ` (${q.decision_note})` : ''}</span>;
      } },
      ...(admin ? [{ key: 'act', label: '', render: (r: unknown) => {
        const q = r as CrRequest;
        if (q.status !== 'pending') return null;
        return <span className="ad-actions">
          <Act action="commission_request_decide" payload={{ id: q.id, approve: true }} label="Approve" variant="primary" title={`Approve for ${q.member}`} refresh={['/admin/commission-requests']} done="Approved."
            testId={`cr-approve-${q.id}`} fields={q.kind === 'percent' ? [{ name: 'percent', label: 'Rate to set (change it if you want a different one)', type: 'number', value: (q.bps ?? 0) / 100, min: 0, max: 100 }] : []} />
          <Act action="commission_request_decide" payload={{ id: q.id, approve: false }} label="Reject" variant="danger" title={`Reject for ${q.member}`} refresh={['/admin/commission-requests']} done="Rejected."
            testId={`cr-reject-${q.id}`} fields={[{ name: 'note', label: 'Why', type: 'textarea', required: true }]} />
        </span>;
      } }] : [])]} />
  );
}

export function ManagerCommission({ d }: { d: CrData }) {
  return (
    <>
      <PageHead title="Team commission" kicker="Manager" purpose={`Ask an Admin for a commission rate or a one-off amount for someone on your team. Nothing changes until an Admin approves. You may ask for up to ${d.max_bps / 100}%.`} />
      <Card title={`Your team (${d.members.length})`} testId="cr-members">
        <Table rows={d.members as unknown as Array<CrMember & Record<string, unknown>>} testId="cr-members-list" empty="Nobody is assigned to you yet." cols={[
          { key: 'name', label: 'Name' },
          { key: 'rate', label: 'Their rate now', render: (m) => <>{pct((m as unknown as CrMember).rate_bps)}{(m as unknown as CrMember).rate_bps == null && (m as unknown as CrMember).scheme ? <span className="small muted"> ({(m as unknown as CrMember).scheme})</span> : null}</> },
          { key: 'month_cents', label: 'Commission this month', num: true, render: (m) => $((m as unknown as CrMember).month_cents) },
          { key: 'act', label: '', render: (m) => {
            const x = m as unknown as CrMember;
            return <span className="ad-actions">
              <Act ops action="commission_request_make" payload={{ member: x.id, kind: 'percent' }} label="Ask for a rate" title={`Ask for a rate for ${x.name}`} submitLabel="Send to an Admin" refresh={['/staff/team/commission']} done="Sent. It shows here as waiting for an Admin."
                testId={`cr-ask-rate-${x.id}`} fields={[{ name: 'percent', label: 'Rate (percent)', type: 'number', required: true, min: 0, max: d.max_bps / 100 }, { name: 'start_on', label: 'From', type: 'date' }, { name: 'reason', label: 'Why', type: 'textarea', required: true }]} />
              <Act ops action="commission_request_make" payload={{ member: x.id, kind: 'one_off' }} label="Ask for a one-off" title={`Ask for a one-off amount for ${x.name}`} submitLabel="Send to an Admin" refresh={['/staff/team/commission']} done="Sent. Nothing is paid before an Admin approves."
                testId={`cr-ask-one-${x.id}`} fields={[{ name: 'amount', label: 'Amount in dollars (a minus for a correction)', type: 'number', required: true }, { name: 'start_on', label: 'For the month of', type: 'date' }, { name: 'reason', label: 'Why (bonus, correction, adjustment)', type: 'textarea', required: true }]} />
            </span>;
          } }]} />
      </Card>
      <Card title="Your requests" testId="cr-history"><History rows={d.requests} admin={false} /></Card>
    </>
  );
}

export function AdminCommission({ d }: { d: CrData }) {
  return (
    <>
      <PageHead title="Commission requests" purpose="What managers ask for their team. Approve (and change the rate if you want), or reject with a reason. A one-off amount becomes a To do for you to pay; nothing is paid by approving." />
      <Card title={`Requests (${d.requests.filter((r) => r.status === 'pending').length} waiting)`} testId="cr-admin"><History rows={d.requests} admin /></Card>
    </>
  );
}
