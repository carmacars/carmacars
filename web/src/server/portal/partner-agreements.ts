import 'server-only';
import { rpc } from '@/lib/db/repo';
import { storage, type Bucket } from '@/integrations/storage';
import { sha256Hex } from '@/server/links';
import { when } from '@/features/agreement/model';
import { appendCertificate, type Certificate, type CertSigner } from '@/features/signing/certificate';
import { stampPartner } from '@/features/partner-agreements/stamp';
import type { Field, FillFacts } from '@/features/partner-agreements/model';
import { initialsOf, loadBundle, verifyUrl, type Bundle } from '@/server/agreements/bundle';

// Partner rental agreements on a booking (REQ-157, migration 5280), beside Blind Spot's (0127): when the rental agreement
// opens, each partner agreement due for the booking is copied into the agreements bucket next to it (the partner's PDF as
// uploaded; the fields are drawn on the signed copy only). The renter's one signing session covers it (server_esign_signer
// lists it); once the rental agreement is countersigned the signed copy is stamped (the fields on the partner's pages) with
// the certificate of completion and filed once. Never in the way of the rental agreement: a failure here is logged and
// tried again on the next opening or the next signed copy job.
const SR = { role: 'service_role' as const };

export interface BookingPartner {
  id: string; status: 'open' | 'signed' | 'completed'; title: string; fields: Field[]; pages: Array<{ w: number; h: number }>;
  document_id: string; document_sha256: string; signed_document_id: string | null; renter_signed_at: string | null; esign_session_id: string | null;
  agreement_number: string | null; agreement_status: string; partner: string | null; document: { bucket: string; path: string } | null;
  renter_record: { signer_name: string; method: string; signed_at: string; ip_address: string | null; user_agent: string | null; provider_signature: string | null; typed_name: string | null } | null;
}

export async function partnersOf(bookingId: string): Promise<BookingPartner[]> {
  return ((await rpc('server_booking_partner_agreements', { p_booking: bookingId }, SR)) as unknown as BookingPartner[] | null) ?? [];
}

interface Due { id: string; title: string; bucket: string; path: string; sha256: string; live: { status: string; sha256: string; same_fields: boolean } | null }

/** Copies and opens each partner agreement due for the booking's open rental agreement. */
export async function openPartnerAgreements(bookingId: string, by: string): Promise<void> {
  const due = ((await rpc('server_partner_agreements_due', { p_booking: bookingId, p_by: by }, SR)) as unknown as Due[] | null) ?? [];
  const s = await storage();
  for (const d of due) {
    if (d.live && (d.live.status !== 'open' || (d.live.sha256 === d.sha256 && d.live.same_fields))) continue;
    const key = `bookings/${bookingId}/partner-${d.id.slice(0, 8)}-${d.sha256.slice(0, 16)}.pdf`;
    if (!d.live || d.live.sha256 !== d.sha256) {
      const bytes = await s.get(d.bucket as Bucket, d.path);
      if (!bytes) throw new Error(`The partner agreement ${d.id} is missing from storage`);
      if ((await sha256Hex(bytes)) !== d.sha256) throw new Error(`The partner agreement ${d.id} in storage does not match its SHA-256`);
      await s.put('agreements', key, bytes, 'application/pdf');
    }
    await rpc('server_open_partner_agreement', { p_booking: bookingId, p_by: by, p_agreement: d.id, p_storage_path: key, p_sha256: d.sha256 }, SR);
  }
}

/** Never a silent skip: a partner agreement that could not be opened raises an Admin task, and the database refuses the
 *  renter's signature until it is open (app.record_signature, server_partner_missing). */
export async function openPartnersQuietly(bookingId: string, by: string): Promise<void> {
  try { await openPartnerAgreements(bookingId, by); } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('partner agreement', bookingId, msg);
    await rpc('server_partner_open_failed', { p_booking: bookingId, p_error: msg }, SR).catch((x) => console.error('partner agreement task', bookingId, x));
  }
}

/** The partner agreements due for the booking that are not ready to sign (their copy could not be opened). */
export async function partnersMissing(bookingId: string): Promise<string[]> {
  return ((await rpc('server_partner_missing', { p_booking: bookingId }, SR)) as unknown as string[] | null) ?? [];
}

/** What the date, name and text fields print, from the booking. */
function facts(b: Bundle, signedAt: string | null, signer: string | null): FillFacts {
  const r = b.f.renter;
  const lic = b.f.drivers.find((d) => d.role === 'renter')?.licence_number ?? null;
  const v = b.f.vehicle;
  return {
    name: signer ?? r?.legal_name ?? '', signedOn: when(signedAt ?? new Date().toISOString(), false), booking_number: b.f.booking.booking_number,
    email: r?.email ?? null, phone: r?.mobile ?? null,
    address: r ? [r.address_line1, r.address_line2, r.city, r.province, r.postal_code].filter(Boolean).join(', ') : null,
    licence: lic, car: v ? `${v.year} ${v.make} ${v.model}${v.trim ? ` ${v.trim}` : ''}` : null, plate: v?.plate ?? null,
    pickup: when(b.f.booking.pickup_at), return: when(b.f.booking.return_at)
  };
}

/** After the rental agreement is countersigned: the signed copy of each signed partner agreement, filed once. */
export async function attachPartnersSigned(bookingId: string, by: string): Promise<void> {
  const rows = (await partnersOf(bookingId)).filter((c) => c.status === 'signed' && c.agreement_status === 'completed' && c.document);
  if (!rows.length) return;
  const s = await storage();
  const b = await loadBundle(bookingId, by);
  const ids = rows.map((r) => r.esign_session_id).filter((x): x is string => !!x);
  const sessions = (ids.length ? ((await rpc('server_esign_certificate_sessions', { p_sessions: ids }, SR)) as unknown as Array<CertSigner & { session_id: string; signature_path?: string | null }> | null) : null) ?? [];
  for (const c of rows) {
    const unsigned = await s.get(c.document!.bucket as Bucket, c.document!.path);
    if (!unsigned) throw new Error(`The partner agreement of booking ${bookingId} is missing from storage`);
    // the file stamped is the one the renter signed: its SHA-256 is the one their signing session covered
    if ((await sha256Hex(unsigned)) !== c.document_sha256) throw new Error(`The partner agreement of booking ${bookingId} in storage does not match the SHA-256 signed`);
    const r = c.renter_record;
    const cert = sessions.find((x) => x.session_id === c.esign_session_id) ?? null;
    // the drawn signature: the signature record's image, else the session's drawing; typed: the name in the script hand
    let sig: Uint8Array | null = r && r.method !== 'typed' && r.provider_signature ? await s.get('agreements', r.provider_signature).catch(() => null) : null;
    if (!sig && cert?.signature_method === 'drawn' && cert.signature_path) sig = await s.get('agreements', cert.signature_path).catch(() => null);
    const ini = await initialsOf(b, cert);
    const stamped = await stampPartner(unsigned, c.fields, { facts: facts(b, r?.signed_at ?? null, r?.typed_name ?? r?.signer_name ?? null), signaturePng: sig, initialsPng: ini.images.values().next().value ?? null });
    const certificate: Certificate | null = cert ? {
      document: `${c.title} for booking ${b.f.booking.booking_number} (signed with rental agreement ${c.agreement_number ?? ''})`,
      hashes: [{ label: c.title, sha256: c.document_sha256 }], signers: [cert], verifyUrl: verifyUrl(), at: r?.signed_at ?? new Date().toISOString()
    } : null;
    const out = certificate ? await appendCertificate(stamped.bytes, certificate) : stamped.bytes;
    const key = `bookings/${bookingId}/partner-${c.id.slice(0, 8)}-${c.agreement_number ?? 'x'}-signed.pdf`.toLowerCase();
    await s.put('agreements', key, out, 'application/pdf');
    await rpc('server_attach_partner_signed', { p_row: c.id, p_storage_path: key, p_sha256: await sha256Hex(out) }, SR);
  }
}
