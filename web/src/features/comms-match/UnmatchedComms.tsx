import { Act } from '@/features/admin/Act';
import { Card, PageHead, Table, t } from '@/features/admin/ui';

// REQ-999 (6394): the Unmatched list, one page for the Admin and staff (calls and texts staff: Admins, customer service,
// Sales, Fleet). A phone conversation from a number nobody knows (a payer who is not the renter, a friend calling for
// them) or an email from an address on no renter or owner is tied here to its booking or renter, or marked not a
// customer. The database decides (app.comms_link); a booking chosen also takes the conversation's calls and texts.
export interface UnmatchedThread extends Record<string, unknown> { id: string; number: string; name: string | null; last_at: string; last_direction: string | null; preview: string | null; calls: number; texts: number }
export interface UnmatchedEmail extends Record<string, unknown> { id: string; from: string; name: string | null; to: string | null; subject: string | null; preview: string | null; received_at: string }
export interface Unmatched { days: number; threads: UnmatchedThread[]; emails: UnmatchedEmail[] }

const REFRESH = ['/admin/comms-unmatched', '/staff/comms-unmatched'];

function Tie({ kind, id }: { kind: 'thread' | 'email'; id: string }) {
  return (
    <div className="ad-actions">
      <Act ops action="comms_link" payload={{ kind, id }} label="Tie to a booking" title="Tie to a booking" variant="primary" refresh={REFRESH} done="Tied to the booking."
        fields={[{ name: 'booking', label: 'Booking number', required: true, placeholder: 'CC-10482', hint: 'Its calls, texts or email show on that booking and its renter.' }]} />
      <Act ops action="comms_link" payload={{ kind, id }} label="Tie to a renter" title="Tie to a renter" refresh={REFRESH} done="Tied to the renter."
        fields={[{ name: 'renter', label: 'Renter', required: true, placeholder: 'Their email or phone', hint: 'Goes with their current booking.' }]} />
      <Act ops action="comms_link" payload={{ kind, id, dismiss: true }} label="Not a customer" title="Not a customer" variant="quiet" refresh={REFRESH} done="Taken off the list."
        fields={[{ name: 'reason', label: 'Why', required: true, placeholder: 'Spam, a supplier, a wrong number' }]} />
    </div>
  );
}

export function UnmatchedComms({ d }: { d: Unmatched }) {
  return (
    <>
      <PageHead title="Unmatched calls, texts and emails" purpose={`From the last ${d.days} days: tie each one to its booking or renter, so every conversation is on the booking it belongs to.`} />
      <Card title={`Calls and texts (${d.threads.length})`} testId="unmatched-threads">
        <Table<UnmatchedThread> rows={d.threads} empty="Every call and text is tied to someone." testId="unmatched-threads-table" cols={[
          { key: 'number', label: 'Number', render: (r) => <>{r.number}{r.name ? <><br /><span className="muted">{r.name}</span></> : null}</> },
          { key: 'last_at', label: 'Last', render: (r) => t(r.last_at) },
          { key: 'preview', label: 'Last message', render: (r) => <>{r.preview ?? ''}<br /><span className="muted">{r.calls} calls, {r.texts} texts</span></> },
          { key: 'id', label: '', render: (r) => <Tie kind="thread" id={r.id} /> }
        ]} />
      </Card>
      <Card title={`Emails (${d.emails.length})`} testId="unmatched-emails">
        <Table<UnmatchedEmail> rows={d.emails} empty="Every email is tied to someone." testId="unmatched-emails-table" cols={[
          { key: 'from', label: 'From', render: (r) => <>{r.name ?? r.from}{r.name ? <><br /><span className="muted">{r.from}</span></> : null}</> },
          { key: 'received_at', label: 'Received', render: (r) => t(r.received_at) },
          { key: 'subject', label: 'Email', render: (r) => <><strong>{r.subject ?? '(no subject)'}</strong><br /><span className="muted">{r.preview ?? ''}</span></> },
          { key: 'id', label: '', render: (r) => <Tie kind="email" id={r.id} /> }
        ]} />
      </Card>
    </>
  );
}
