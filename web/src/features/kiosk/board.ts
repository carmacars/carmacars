// The In person page's rows (migration 7457) and the one next step of each (REQ-1306). Pure: the page and the app share it.
export interface BoardSent { number: string; status: 'requested' | 'offered' | 'pending_payment' | 'confirmed'; at: string; name: string | null; car: string | null; pickup_at: string; return_at: string; signed?: boolean }
export interface BoardStarted { id: string; at: string; name?: string; contact?: string; car?: string; car_id?: string; from?: string; to?: string; lead?: string }
export interface InPersonBoard { sent: BoardSent[]; started: BoardStarted[] }

export interface BoardStep { status: string; label: string | null; href: string | null }
/** What the staff member does next with a request made on the tablet. Only the customer accepts an offer, so while it is
 *  out there is nothing to press but the booking. */
export function sentStep(base: string, r: Pick<BoardSent, 'number' | 'status' | 'signed'>): BoardStep {
  const b = `${base}/bookings/${encodeURIComponent(r.number)}`;
  if (r.status === 'requested') return { status: 'Waiting for your offer', label: 'Make the offer', href: `${b}?tab=review` };
  if (r.status === 'offered') return { status: 'Customer to accept', label: 'Open', href: b };
  if (r.status === 'pending_payment') return r.signed ? { status: 'Signed, to pay', label: 'Take the payment', href: `${b}?tab=money` }
    : { status: 'Accepted, to sign', label: 'Sign on this device', href: `${b}/sign-now` };
  return { status: 'Booked', label: 'Open', href: b };
}
/** Send an offer, filled with what the customer typed before they left. */
export function startedHref(base: string, r: BoardStarted): string {
  const q = new URLSearchParams();
  if (r.lead) q.set('lead', r.lead);
  if (r.car_id) q.set('car', r.car_id);
  if (r.from && r.to) { q.set('from', r.from); q.set('to', r.to); }
  const s = q.toString();
  return `${base}/offers/new${s ? `?${s}` : ''}`;
}
