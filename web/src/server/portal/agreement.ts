import 'server-only';
import { companySignature } from '@/server/signature-lines';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { agreementBlocks, AGREEMENT_TEMPLATE_VERSION, when, type AgreementFacts, type SignatureRow } from '@/features/agreement/model';
import { sha256Hex } from '@/server/links';
import { loadBundle, privacyUrl, renderCarmaCars, verifyUrl, initialsOf, type Bundle } from '@/server/agreements/bundle';
import type { Certificate, CertSigner } from '@/features/signing/certificate';
import { signatureMethodLabel } from '@/features/signing/id-match';
// r48 size: a static import, not import(): each import() left a loader listing the target's chunks in every chunk
// that holds this module (hundreds of copies in the Worker, scripts/worker-size.mjs)
import { openCompanionQuietly, attachCompanionSigned } from '@/server/portal/blindspot';
import { attachPartnersSigned, openPartnersQuietly } from '@/server/portal/partner-agreements';

// Built-in signing (0019 section 4): the server renders the agreement for the approved offer, stores
// the PDF in the private agreements bucket and opens it with its SHA-256; after confirmation it renders
// the signed copy (signature images, the initials, the signature record and the certificate of completion, 0154).
// 0154: both documents print everything the booking holds (server/agreements/bundle.ts); an agreement opened while
// the check-in readings are in (signed at pickup) prints them, and the database keeps what it printed.
const SR = { role: 'service_role' as const };

export { privacyUrl };

export async function agreementFacts(bookingId: string, by: string): Promise<AgreementFacts> {
  return (await rpc('server_agreement_facts', { p_booking: bookingId, p_by: by }, SR)) as unknown as AgreementFacts;
}

/** The agreement's blocks for the screen and the PDF. With the bundle, the same as the PDF prints. */
export function blocksFor(f: AgreementFacts, signatures?: SignatureRow[], b?: Bundle | null) {
  return agreementBlocks(f, { privacyUrl: privacyUrl(), signatures, extra: b?.x ?? null, insurer: b?.bs.insurer ?? null, multiDayRateCents: b?.x.multi_day_rate_cents ?? b?.bs.multi_day_rate_cents ?? null, wording: b?.w ?? null });
}

/** The unsigned document: without the agreement number, which the opening assigns. */
export function unsignedFacts(f: AgreementFacts): AgreementFacts {
  return { ...f, booking: { ...f.booking, agreement_number: null } };
}
export const unsignedBundle = (b: Bundle): Bundle => ({ ...b, f: unsignedFacts(b.f) });

/** What the signing screens show: the unsigned agreement, exactly as its PDF. */
export async function screenBlocks(bookingId: string, by: string) {
  const b = unsignedBundle(await loadBundle(bookingId, by));
  return blocksFor(b.f, undefined, b);
}

export async function renderUnsigned(raw: Bundle): Promise<Uint8Array> {
  const b = unsignedBundle(raw);
  return renderCarmaCars(b, { title: `Rental agreement ${b.f.booking.booking_number}`, createdAt: new Date(b.f.booking.offer_approved_at ?? b.f.booking.booked_at ?? 0) });
}

/** Renders, stores and opens the agreement for the approved offer. The same document returns the open agreement.
 *  The agreement number is assigned by the opening itself, so the unsigned document carries the booking number
 *  and the signed copy carries both. */
export async function openAgreement(bookingId: string, by: string, o: { asStaff?: boolean } = {}): Promise<string> {
  const b = await loadBundle(bookingId, by);
  const pdf = await renderUnsigned(b);
  const sha = await sha256Hex(pdf);
  const key = `bookings/${bookingId}/agreement-v${b.f.booking.offer_approved_version ?? 'owner'}-${sha.slice(0, 16)}.pdf`;
  await (await storage()).put('agreements', key, pdf, 'application/pdf');
  // r44 (2812): staff open it when the renter has no account, or for a rental that has ended (an Admin's request)
  const args = { p_booking: bookingId, p_by: by, p_template_version: AGREEMENT_TEMPLATE_VERSION, p_document_sha256: sha, p_storage_path: key };
  const id = (await rpc(o.asStaff ? 'server_agreement_open_staff' : 'renter_open_agreement', args, SR)) as unknown as string;
  // what the document printed of the check-in (an agreement signed at pickup after the readings): the database
  // compares it with the completed check-in, so no separate pickup copy is made when they match
  const p = b.x.pickup;
  await rpc('server_agreement_rendered', { p_booking: bookingId, p_pickup: (p ? { report_id: p.report_id, odometer_km: p.odometer_km, fuel_pct: p.fuel_pct, completed: p.completed } : null) as unknown as Json }, SR).catch(() => undefined);
  // the second agreement (Blind Spot's, 0127) beside it, when its template is in use; never in the way of this one
  await openCompanionQuietly(bookingId, by, b);
  // REQ-157 (5280): each partner agreement due for the booking, signed in the same session
  await openPartnersQuietly(bookingId, by);
  // each additional driver with an email address gets their own signing link (migration 0040)
  const { sendFirstDriverLinks } = await import('@/server/portal/driver-links');
  await sendFirstDriverLinks(bookingId, by).catch(() => undefined);
  return id;
}

interface SigningRecord {
  agreement_id: string; agreement_number: string; status: string; template_version: string; document_sha256: string; signature_request_id: string;
  signed_document_id: string | null; document: { bucket: string; path: string } | null;
  records: Array<{ signer_role: string; signer_name: string; method: string; signed_at: string; ip_address: string | null; user_agent: string | null; provider_signature: string | null; typed_name: string | null }>;
}

/** After confirmation: the signed copy with each signature and the signature record, attached once; then the signed
 *  copy of the second agreement (0127), when the booking has one. */
export async function attachSignedCopy(bookingId: string, renterUserId: string): Promise<void> {
  await attachAgreementSignedCopy(bookingId, renterUserId);
  await attachCompanionSigned(bookingId, renterUserId);
  // REQ-157: the partner agreements' signed copies never fail this one; a failure becomes their own job (retries with
  // backoff, then an Admin task) and the signed agreement email waits for it (5280, outbox_wait_partner)
  try { await attachPartnersSigned(bookingId, renterUserId); } catch (e) {
    console.error('partner signed copy', bookingId, e instanceof Error ? e.message : e);
    await rpc('server_pdf_jobs_enqueue', { p: [{ kind: 'partner_signed_copy', ref: bookingId, user_id: renterUserId }] as unknown as Json }, SR)
      .catch((x) => console.error('partner signed copy job', bookingId, x));
  }
}

/** The signing sessions of the booking's live agreement (0154): the certificate of completion's signers. */
export async function certificateSigners(bookingId: string): Promise<CertSigner[]> {
  return ((await rpc('server_esign_certificate_for_booking', { p_booking: bookingId }, SR).catch(() => [])) as unknown as CertSigner[]) ?? [];
}

async function attachAgreementSignedCopy(bookingId: string, renterUserId: string): Promise<void> {
  const rec = (await rpc('server_signing_record', { p_booking: bookingId }, SR)) as unknown as SigningRecord | null;
  if (!rec || rec.status !== 'completed' || rec.signed_document_id) return;
  const b = await loadBundle(bookingId, renterUserId);
  const f = b.f;
  const s = await storage();
  const rows: SignatureRow[] = [];
  const company = await companySignature(rec.signature_request_id);
  const images = new Map<number, Uint8Array>();
  const add = async (party: string, name: string, r: SigningRecord['records'][number] | undefined) => {
    if (r?.method === 'drawn' && r.provider_signature) {
      const png = await s.get('agreements', r.provider_signature).catch(() => null);
      if (png) images.set(rows.length, png);
    }
    // REQ-186: "Drawn signature" only with the drawing; a past signature with none is an electronic acceptance (click)
    const drawn = r?.method === 'drawn' && images.has(rows.length);
    rows.push({ party, name, signature: r ? (r.method === 'typed' ? `Typed: ${r.typed_name ?? r.signer_name}` : r.method === 'automatic' ? (company.text ?? `Signed electronically for ${f.company.legal_name || 'CarmaCars'}.`)
      : drawn ? 'Drawn signature' : r.method === 'paper' ? 'Signed on paper' : 'Electronic acceptance (click)') : 'Not yet accepted', when: r ? when(r.signed_at) : '' });
  };
  const renterRec = rec.records.find((r) => r.signer_role === 'renter');
  await add('Renter', renterRec?.signer_name ?? f.renter?.legal_name ?? '', renterRec);
  for (const d of f.drivers.filter((x) => x.role === 'additional')) await add('Additional Driver', d.full_name, rec.records.find((r) => r.signer_role === 'additional_driver' && r.signer_name === d.full_name));
  const cc = rec.records.find((r) => r.signer_role === 'carmacars');
  await add('CarmaCars', cc?.signer_name ?? 'CarmaCars', cc);
  // signed in person on a staff member's device (0130): the record says who collected it
  const inPerson = (await rpc('server_in_person_lines', { p_request: rec.signature_request_id }, SR).catch(() => []) as unknown as Array<{ signer_role: string; signer_name: string; line: string }>) ?? [];
  const lines: string[][] = [
    ['Agreement', `${rec.agreement_number}, text version ${rec.template_version}`],
    ['Unsigned document SHA-256', rec.document_sha256],
    ...rec.records.map((r) => { const ip = inPerson.find((x) => x.signer_role === r.signer_role && x.signer_name === r.signer_name);
      return [`${r.signer_role.replace('_', ' ')}: ${r.signer_name}`, `${r.signed_at ? when(r.signed_at) : 'signed on paper'}; method ${signatureMethodLabel(r.method, r.method !== 'drawn' || !!r.provider_signature)}${r.ip_address ? `; IP address ${r.ip_address}` : ''}${ip ? `; ${ip.line}` : r.user_agent ? `; device ${r.user_agent}` : ''}`]; }),
    ...company.lines
  ];
  // 0154: the renter's initials on the key terms, and the certificate of completion
  // the signing sessions (0154); a signature from before them gets its audit page from its record (REQ-186)
  const sessions = await certificateSigners(bookingId);
  const signers: CertSigner[] = sessions.length ? sessions : recordSigners(rec.records);
  const renterCert = signers.find((x) => x.signer_role === 'renter');
  const cert: Certificate | null = signers.length ? {
    document: `Rental agreement ${rec.agreement_number} for booking ${f.booking.booking_number}`, hashes: [{ label: 'CarmaCars rental agreement', sha256: rec.document_sha256 }],
    signers, countersign: cc ? { name: cc.signer_name, at: cc.signed_at, text: company.text ?? 'Signed electronically for CarmaCars.' } : null, verifyUrl: verifyUrl(), at: cc?.signed_at ?? new Date().toISOString()
  } : null;
  const pdf = await renderCarmaCars(b, {
    title: `Signed rental agreement ${rec.agreement_number}`, createdAt: new Date(cc?.signed_at ?? Date.now()), images,
    initials: await initialsOf(b, renterCert), record: { heading: 'Signature record', lines }, certificate: cert
  });
  const sha = await sha256Hex(pdf);
  const key = `bookings/${bookingId}/agreement-${rec.agreement_number}-signed.pdf`;
  await s.put('agreements', key, pdf, 'application/pdf');
  await rpc('server_complete_signature_request', { p_request: rec.signature_request_id, p_signed_storage_path: key, p_signed_sha256: sha }, SR);
}

/** REQ-186: the audit page of a signature with no signing session, from its record only (nothing invented: no drawing,
 *  no identity check and no place it does not have). */
function recordSigners(records: SigningRecord['records']): CertSigner[] {
  return records.filter((r) => r.signer_role !== 'carmacars').map((r) => ({
    signer_name: r.signer_name, signer_role: r.signer_role, method: 'remote', signed_at: r.signed_at, ip_address: r.ip_address, user_agent: r.user_agent,
    signature_method: r.method === 'drawn' && r.provider_signature ? 'drawn' : r.method === 'typed' || r.method === 'paper' ? r.method : 'click', full_name: r.typed_name, record_only: true, id_match: 'not_checked',
    id_match_reason: 'signed before the ID comparison existed'
  }));
}
