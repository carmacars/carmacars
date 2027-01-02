import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Card, PageHead, Table, t } from '@/features/admin/ui';

// REQ-999 (6394): the Unmatched list, one page for the Admin and staff (calls and texts staff: Admins, customer service,
// Sales, Fleet). A phone conversation from a number nobody knows (a payer who is not the renter, a friend calling for
// them) or an email from an address on no renter or owner is tied here to its booking or renter, or marked not a
// customer. The database decides (app.comms_link); a booking chosen also takes the conversation's calls and texts.
export interface UnmatchedThread extends Record<string, unknown> { id: string; number: string; name: string | null; last_at: string; last_direction: string | null; preview: string | null; calls: number; texts: number; insurer?: InsurerRentals | null }
export interface UnmatchedEmail extends Record<string, unknown> { id: string; from: string; name: string | null; to: string | null; subject: string | null; preview: string | null; received_at: string; insurer?: InsurerRentals | null }
/** 7363 (REQ-1235): an email or conversation from an insurer's address or phone, with that company's active rentals */
export interface InsurerRentals { id: string; name: string; adjuster: string | null; rentals: Array<{ booking_number: string; claim_number: string | null; renter: string; car: string | null; stage: string; mine: boolean }> }
/** REQ-1380 (7678): emails that filed themselves and are not a customer's. Admins only. */
export interface FiledEmail extends Record<string, unknown> { id: string; from: string; name: string | null; subject: string | null; received_at: string; filed_as: 'vendor' | 'payment_problem' | 'system' | 'insurer'; booking_number: string | null }
export interface Unmatched { days: number; threads: UnmatchedThread[]; emails: UnmatchedEmail[]; filed?: FiledEmail[];
  /** REQ-1529 (8005): the one email an alert opened, with its words, tied or not */
  one?: { id: string; from: string; name: string | null; to: string | null; subject: string | null; body: string | null; received_at: string; done: boolean; booking_number: string | null } | null }

const FILED: Record<FiledEmail['filed_as'], string> = { vendor: 'Vendor invoices to sort', payment_problem: 'Finance To do: bill not paid', system: 'Automatic notice', insurer: 'Insurance claim' };

const REFRESH = ['/admin/comms-unmatched', '/staff/comms-unmatched'];

/** The insurer's active rentals, adjuster's own first: open one, or tie this email or conversation to it in one tap (REQ-1235). */
function InsurerRentalsList({ kind, id, ins, base }: { kind: 'thread' | 'email'; id: string; ins: InsurerRentals; base: string }) {
  return (
    <div className="stack" data-testid="unmatched-insurer">
      <p className="small"><b>Insurance: {ins.name}</b>{ins.adjuster ? `, ${ins.adjuster}` : ''}. {ins.rentals.length ? 'Its active rentals:' : 'No active rental with this company.'}</p>
      <ul className="stack">{/* cars: one person's bookings */ ins.rentals.map((r) => (
        <li key={r.booking_number} className="small">
          <Link prefetch={false} className="link" href={`${base}/insurance-replacements/${encodeURIComponent(r.booking_number)}`}>{r.booking_number}</Link>
          {` ${r.claim_number ? `claim ${r.claim_number}, ` : ''}${r.renter}${r.car ? `, ${r.car}` : ''}, ${r.stage.replace(/_/g, ' ')}${r.mine ? ' (this adjuster)' : ''} `}
          <Act ops action="comms_link" payload={{ kind, id, booking: r.booking_number }} label={`Tie to ${r.booking_number}`} variant="quiet" confirm={`Tie this ${kind === 'email' ? 'email' : 'conversation'} to ${r.booking_number}?`}
            refresh={REFRESH} done={`Tied to ${r.booking_number}.`} testId={`unmatched-tie-${r.booking_number}`} />
        </li>))}</ul>
    </div>
  );
}

function Tie({ kind, id }: { kind: 'thread' | 'email'; id: string }) {
  return (
    <div className="adm-actions">
      <Act ops action="comms_link" payload={{ kind, id }} label="Tie to a booking" title="Tie to a booking" variant="primary" refresh={REFRESH} done="Tied to the booking."
        fields={[{ name: 'booking', label: 'Booking number', required: true, placeholder: 'CC-10482', hint: 'Its calls, texts or email show on that booking and its renter.' }]} />
      <Act ops action="comms_link" payload={{ kind, id }} label="Tie to a renter" title="Tie to a renter" refresh={REFRESH} done="Tied to the renter."
        fields={[{ name: 'renter', label: 'Renter', required: true, placeholder: 'Their email or phone', hint: 'Goes with their current booking.' }]} />
      {kind === 'email' && <Act ops action="comms_link" payload={{ kind, id }} label="A supplier" title="A supplier" refresh={REFRESH} done="Saved. Their next receipts file themselves."
        fields={[{ name: 'supplier', label: 'Supplier name', required: true, placeholder: 'Main Street Tire', hint: 'Their receipts go to Expenses, Vendor invoices to sort.' }]} />}
      <Act ops action="comms_link" payload={{ kind, id, dismiss: true }} label="Not a customer" title="Not a customer" variant="quiet" refresh={REFRESH} done="Taken off the list."
        fields={[{ name: 'reason', label: 'Why', required: true, placeholder: 'Spam, a supplier, a wrong number' }]} />
    </div>
  );
}

export function UnmatchedComms({ d, base = '/admin' }: { d: Unmatched; base?: '/admin' | '/staff' }) {
  if (d.one) {
    const e = d.one;
    return (
      <>
        <PageHead title="One email" kicker={t(e.received_at)}><Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/comms-unmatched`}>All unmatched</Link></PageHead>
        <Card title={e.subject ?? '(no subject)'} testId="unmatched-one">
          <p className="small"><b>{e.name ?? e.from}</b>{e.name ? ` ${e.from}` : ''}{e.to ? <span className="muted"> to {e.to}</span> : null}</p>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{e.body || 'No text in this email.'}</p>
          {e.booking_number ? <p><Link prefetch={false} className="link" href={`${base}/bookings/${encodeURIComponent(e.booking_number)}`}>Open {e.booking_number}</Link></p> : e.done ? <p className="small muted">Already dealt with.</p> : <Tie kind="email" id={e.id} />}
        </Card>
      </>);
  }
  return (
    <>
      <PageHead title="Unmatched calls, texts and emails" purpose={`From the last ${d.days} days: tie each one to its booking or renter.`} />
      <Card title={`Calls and texts (${d.threads.length})`} testId="unmatched-threads">
        <Table<UnmatchedThread> list="unmatched-threads" rows={d.threads} empty="Every call and text is tied to someone." testId="unmatched-threads-table" cols={[
          { key: 'number', label: 'Number', render: (r) => <>{r.number}{r.name ? <><br /><span className="muted">{r.name}</span></> : null}</> },
          { key: 'last_at', label: 'Last', render: (r) => t(r.last_at) },
          { key: 'preview', label: 'Last message', render: (r) => <>{r.preview ?? ''}<br /><span className="muted">{r.calls} calls, {r.texts} texts</span></> },
          { key: 'id', label: '', render: (r) => <>{r.insurer && <InsurerRentalsList kind="thread" id={r.id} ins={r.insurer} base={base} />}<Tie kind="thread" id={r.id} /></> }
        ]} />
      </Card>
      <Card title={`Emails (${d.emails.length})`} testId="unmatched-emails">
        <Table<UnmatchedEmail> list="unmatched-emails" rows={d.emails} empty="Every email is tied to someone." testId="unmatched-emails-table" cols={[
          { key: 'from', label: 'From', render: (r) => <>{r.name ?? r.from}{r.name ? <><br /><span className="muted">{r.from}</span></> : null}</> },
          { key: 'received_at', label: 'Received', render: (r) => t(r.received_at) },
          { key: 'subject', label: 'Email', render: (r) => <><strong>{r.subject ?? '(no subject)'}</strong><br /><span className="muted">{r.preview ?? ''}</span></> },
          { key: 'id', label: '', render: (r) => <>{r.insurer && <InsurerRentalsList kind="email" id={r.id} ins={r.insurer} base={base} />}<Tie kind="email" id={r.id} /></> }
        ]} />
      </Card>
      {d.filed && <Card title={`Filed by themselves (${d.filed.length})`} testId="unmatched-filed">
        <Table<FiledEmail> list="unmatched-filed" rows={d.filed} empty="No supplier, insurer or automatic email yet." testId="unmatched-filed-table" cols={[
          { key: 'from', label: 'From', render: (r) => <>{r.name ?? r.from}{r.name ? <><br /><span className="muted">{r.from}</span></> : null}</> },
          { key: 'received_at', label: 'Received', render: (r) => t(r.received_at) },
          { key: 'subject', label: 'Email', render: (r) => r.subject ?? '(no subject)' },
          { key: 'filed_as', label: 'Filed under', render: (r) => (r.booking_number ? `${FILED[r.filed_as]}, ${r.booking_number}` : FILED[r.filed_as]) }
        ]} />
      </Card>}
    </>
  );
}
