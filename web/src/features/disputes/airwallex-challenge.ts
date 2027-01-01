// REQ-811 (Dec 19): the dispute pack's evidence as Airwallex takes it on the dispute itself
// (POST /api/v1/pa/payment_disputes/{id}/challenge, docs: api/payments/payment_disputes/challenge). Pure, so the unit
// test runs it directly. Airwallex takes evidence files only as JPG, PNG or WEBP of at most 10 MB each, uploaded first
// to its File Service; the facts the PDF pack prints (agreement, dates, amounts) go in the text fields. The PDF pack
// itself stays in Admin for a bank or a court. No plate, VIN or address is sent.
import type { PackEvidence } from './pack-pdf.ts';

export const AWX_EVIDENCE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AWX_FILE_LIMIT = 10_000_000;
/** photos sent at most (pickup report first): enough to show the car handed over, not the whole report */
export const AWX_MAX_PHOTOS = 12;

export type AwxDocType = 'CUSTOMER' | 'ORDER';
export interface EvidenceFile { bucket: string; path: string; mime: string; type: AwxDocType; name: string }
/** one of the renter's own ID images, from the database (7981) */
export interface RenterFile { kind: string; path: string }

const EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** the image type of a stored file (its mime, else its extension); null when Airwallex would refuse it */
export function evidenceMime(mime: string | null | undefined, path: string): string | null {
  const m = (mime ?? '').toLowerCase();
  if ((AWX_EVIDENCE_MIMES as readonly string[]).includes(m)) return m;
  if (m && m !== 'application/octet-stream') return null;
  return EXT[path.split('.').pop()?.toLowerCase() ?? ''] ?? null;
}

/** The files to upload: the renter's licence, selfie and other IDs (CUSTOMER), then the report photos (ORDER), pickup first. */
export function evidenceFiles(ev: Pick<PackEvidence, 'licence' | 'reports' | 'booking'>): EvidenceFile[] {
  const out: EvidenceFile[] = [];
  for (const [i, l] of (ev.licence ?? []).entries()) {
    const mime = evidenceMime(l.mime, l.path);
    if (mime) out.push({ bucket: l.bucket, path: l.path, mime, type: 'CUSTOMER', name: `${ev.booking.booking_number}-id-${i + 1}.${mime.split('/')[1]}` });
  }
  const reports = [...(ev.reports ?? [])].sort((a, b) => Date.parse(a.performed_at) - Date.parse(b.performed_at));
  let n = 0;
  for (const r of reports) {
    for (const p of r.photos ?? []) {
      if (n >= AWX_MAX_PHOTOS) break;
      const mime = evidenceMime(null, p.path);
      if (!mime) continue;
      n++;
      out.push({ bucket: p.bucket, path: p.path, mime, type: 'ORDER', name: `${ev.booking.booking_number}-photo-${n}.${mime.split('/')[1]}` });
    }
  }
  return out;
}

/** REQ-1486: what an agent sends: of the ID images only the renter's own, never another driver's or a partner's */
export const agentFiles = (files: EvidenceFile[], own: RenterFile[]) => files.filter((f) => f.type !== 'CUSTOMER' || own.some((o) => o.path === f.path));
/** REQ-1486: the parts that did not go up; an agent sends the answer only when this is empty */
export const agentGaps = (sent: string[], own: RenterFile[]) =>
  ([['licence_front', 'licence front'], ['licence_back', 'licence back'], ['selfie', 'selfie']] as const).filter(([k]) => !own.some((o) => o.kind === k && sent.includes(o.path))).map(([, label]) => label);

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }) : null);

/** The challenge request. files: the Airwallex file ids by type. */
export function challengeBody(ev: PackEvidence, files: Record<AwxDocType, string[]>, requestId: string): Record<string, unknown> {
  const b = ev.booking;
  const car = b.vehicle ? `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model}` : 'a car';
  const signed = (ev.agreements ?? []).find((a) => a.kind === 'rental_agreement' && a.completed_at)?.completed_at ?? null;
  const total = ev.invoice?.totals.total_cents ?? b.total_cents;
  const returned = (ev.reports ?? []).filter((r) => r.completed_at).map((r) => r.completed_at).sort().slice(-1)[0] ?? null;
  const facts = [
    `Car rental of ${car}, booking ${b.booking_number}${b.agreement_number ? `, rental agreement ${b.agreement_number}` : ''}, booked from ${day(b.pickup_at)} to ${day(b.return_at)} (Toronto time).`,
    signed ? `The cardholder signed the rental agreement electronically on ${day(signed)}.` : null,
    b.handed_over_at ? `The cardholder showed their driver's licence and took the car on ${day(b.handed_over_at)}${files.ORDER.length ? '; photos from the condition reports are attached' : ''}.` : null,
    b.checked_in_at ? `The car was returned on ${day(b.checked_in_at)}.` : returned && (ev.reports ?? []).length > 1 ? `The car was returned on ${day(returned)}.` : null,
    (ev.trips?.previous_completed ?? 0) > 0 ? `The cardholder completed ${ev.trips.previous_completed} earlier rental(s) with us.` : null
  ].filter(Boolean).join(' ');
  const docs = [
    files.CUSTOMER.length ? { type: 'CUSTOMER', file_ids: files.CUSTOMER, description: `The cardholder's identity documents on file (${files.CUSTOMER.length} image${files.CUSTOMER.length === 1 ? '' : 's'}), checked when they booked and at pickup.` } : null,
    files.ORDER.length ? { type: 'ORDER', file_ids: files.ORDER, description: 'Photos from the condition reports at pickup and return: the car was handed over and used.' } : null
  ].filter(Boolean);
  const r = ev.renter;
  return {
    request_id: requestId,
    challenge_method: 'STANDARD',
    reason: 'PRODUCT_RECEIVED',
    product_type: 'RESERVE_OR_BOOKING',
    product_description: facts.slice(0, 2000),
    customer_info: { name: r.legal_name, ...(r.email ? { email: r.email } : {}) },
    ...(b.handed_over_at ? { delivery_info: { delivered_at: b.handed_over_at } } : {}),
    order_info: {
      id: b.booking_number, ...(b.agreement_number ? { invoice_number: b.agreement_number } : {}),
      total_amount: Math.round(total) / 100, total_currency: 'CAD',
      products: [{ name: `Car rental: ${car}`, type: 'car_rental', quantity: 1, unit_price: Math.round(total) / 100, effective_start_at: b.pickup_at, effective_end_at: b.return_at }]
    },
    ...(docs.length ? { supporting_documents: { documents: docs } } : {})
  };
}
