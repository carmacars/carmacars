import type { ReactNode } from 'react';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import type { Prompt } from './types';

// The pop-up of a task on Admin > Today, by task type (migration 0078). A task the database raises for the Admin (or for
// an assistant function nobody real holds yet) shows on Today by itself, as one line with its title and why. Without an
// entry here it gets the general pop-up: what it is, a link to where the work is done, Done and Later.
//
// To give a task type its own one-step pop-up, add an entry: the function receives the prompt (task_id, task_type,
// vehicle_id, owner_id, booking_number, related_table, related_id, title, why) and returns the control that does the
// work, usually an Act (features/admin/Act.tsx) with its fields pre-filled. When the work is done the database closes
// the task (or the prompt's own rule hides it) and the line disappears. Example, the first and last month invoice
// choice (raised as first_last_decide in the admin queue). A car waiting for the insurer (including a rental already
// under way, live_rental_insurance) has its own prompt with Insurer confirmed, not a task line.
//   first_last_decide: (p) => <FirstLastChoice vehicleId={p.vehicle_id!} ownerId={p.owner_id!} />,
export const TASK_PROMPTS: Record<string, (p: Prompt) => ReactNode> = {
  // REQ-1088: the monthly money sync opens the list of payments still not on a booking (Finance > Unmatched)
  money_sync: (p) => <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/finance?tab=unmatched" data-testid={`todo-act-${p.key}-open`}>Open Unmatched</Link>,
  // until its own pop-up plugs in here: the owner's Terms tab, where the choice is made
  first_last_decide: (p) => (p.owner_id ? <Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/owners/${p.owner_id}?tab=terms`} data-testid={`todo-act-${p.key}`}>Decide</Link> : null),
  // 0770: staff asked for an override (a pickup, a return, a past trip, or an offer booked now): one tap approves it
  // 0812: someone asked to change the legal name on their agreements
  name_change_approve: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="name_change_decide" payload={{ id: p.related_id, decision: 'approve' }} label="Approve" variant="primary" refresh={['/admin']} testId={`todo-act-${p.key}-approve`} done="Name changed." />
      <Act ops action="name_change_decide" payload={{ id: p.related_id, decision: 'decline' }} label="Decline" fields={[{ name: 'note', label: 'Why (kept in the log)', type: 'text' }]} refresh={['/admin']} testId={`todo-act-${p.key}-decline`} done="Declined." />
    </span>) : null),
  // 2870: a salesperson asked to see a lead's full phone: one tap shows it to them (for that lead only)
  lead_phone_ask: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="lead_phone_unlock" payload={{ lead: p.related_id, from_ask: true }} label="Show the phone" variant="primary" fields={[{ name: 'reason', label: 'Reason (optional, kept in the audit log)', type: 'text' }]} refresh={['/admin']} testId={`todo-act-${p.key}-show`} done="Shown for this lead only." />
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/sales-leads/${p.related_id}`} data-testid={`todo-act-${p.key}-open`}>Open the lead</Link>
    </span>) : null),
  // r49 (3610): a Sales rep reported an e-Transfer the renter sent: one tap records it (as Record a payment does), or
  // sends it back with the reason; the screenshot and what would be recorded are on the booking's Money tab
  etransfer_check: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="etransfer_decide" payload={{ id: p.related_id, decision: 'confirm' }} label="Confirm received" variant="primary" refresh={['/admin']} testId={`todo-act-${p.key}-confirm`}
        confirm="The payment is recorded as an e-Transfer and a booking waiting for payment is confirmed. Check the screenshot on the booking first if you have not." done="Recorded." />
      <Act ops action="etransfer_decide" payload={{ id: p.related_id, decision: 'decline' }} label="Not received" fields={[{ name: 'reason', label: 'Why (the rep sees it)', type: 'text', required: true }]} refresh={['/admin']} testId={`todo-act-${p.key}-decline`} done="Sent back to the rep." />
      {p.booking_number && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/bookings/${encodeURIComponent(p.booking_number)}?tab=money`} data-testid={`todo-act-${p.key}-open`}>See the screenshot</Link>}
    </span>) : null),
  // 5350 (REQ-038): an e-Transfer arrived and no booking was found by itself: match it (it becomes a Check e-Transfer), or
  // mark it not a booking payment with the reason
  etransfer_match: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="etransfer_receipt_decide" payload={{ receipt: p.related_id, decision: 'match' }} label="Match to a booking" variant="primary"
        fields={[{ name: 'booking', label: 'Booking number', type: 'text', required: true, placeholder: 'CC-10482' }]} refresh={['/admin']} testId={`todo-act-${p.key}-match`} done="Matched: confirm it in Check e-Transfer." />
      <Act ops action="etransfer_receipt_decide" payload={{ receipt: p.related_id, decision: 'ignore' }} label="Not a booking payment" fields={[{ name: 'reason', label: 'What it is (kept in the log)', type: 'text', required: true }]} refresh={['/admin']} testId={`todo-act-${p.key}-ignore`} done="Marked." />
    </span>) : null),
  // 5350 (REQ-037): the owner submits the dispute pack in the Airwallex dashboard, then marks it here
  dispute_pack_submit: (p) => (p.booking_number ? (
    <span className="adm-actions">
      <Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/bookings/${encodeURIComponent(p.booking_number)}?tab=documents`} data-testid={`todo-act-${p.key}-open`}>Open the pack</Link>
      <Act ops action="dispute_pack_mark_submitted" payload={{ booking: p.booking_number }} label="Mark submitted" refresh={['/admin']} testId={`todo-act-${p.key}-submitted`}
        confirm="Only after you submitted the pack in the Airwallex dashboard." done="Marked submitted." />
    </span>) : null),
  // REQ-928 (6610): an owner invoice to charge to the owner's card on file: one tap, one charge (a second press finds the same payment)
  owner_card_charge: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="owner_card_charge" payload={{ invoice: p.related_id }} label="Charge the card" variant="primary" refresh={['/admin', '/admin/owner-money']} testId={`todo-act-${p.key}-charge`}
        confirm="The invoice's balance is charged to the owner's card on file now, once. The owner is emailed the receipt." done="Done: see the result on the invoice." />
      {p.invoice_number && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/invoices/${encodeURIComponent(p.invoice_number)}`} data-testid={`todo-act-${p.key}-open`}>Open the invoice</Link>}
    </span>) : null),
  // REQ-1521 (7935): a renter wants a partner's car: the Admin asks the partner, then answers here; the Sales agent does the rest
  partner_car_check: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="partner_car_answer" payload={{ id: p.related_id, free: true }} label="It's available" variant="primary" refresh={['/admin']} testId={`todo-act-${p.key}-free`} done="The Sales agent sends the offer now." />
      <Act ops action="partner_car_answer" payload={{ id: p.related_id, free: false }} label="It's taken" refresh={['/admin']} testId={`todo-act-${p.key}-taken`} done="The Sales agent offers another car now." />
    </span>) : null),
  // REQ-1529: an alert opens these To dos alone, so each leads to the place where it is decided
  commission_request: (p) => <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/commission-requests" data-testid={`todo-act-${p.key}-open`}>Decide</Link>,
  owner_recruit_request: (p) => <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/money/commissions?tab=owners" data-testid={`todo-act-${p.key}-open`}>Decide</Link>,
  override_approve: (p) => (p.related_id ? (
    <span className="adm-actions">
      <Act ops action="override_decide" payload={{ id: p.related_id, decision: 'approve' }} label="Approve" variant="primary" refresh={['/admin']} testId={`todo-act-${p.key}-approve`} done="Approved." />
      <Act ops action="override_decide" payload={{ id: p.related_id, decision: 'decline' }} label="Decline" fields={[{ name: 'note', label: 'Why (the person who asked sees it on the booking)', type: 'text' }]} refresh={['/admin']} testId={`todo-act-${p.key}-decline`} done="Declined." />
      {p.booking_number && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/bookings/${encodeURIComponent(p.booking_number)}`} data-testid={`todo-act-${p.key}-open`}>Open the booking</Link>}
    </span>) : null)
};
