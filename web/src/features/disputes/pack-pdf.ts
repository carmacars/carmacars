// The dispute evidence pack as a PDF (REQ-037, REQ-301; migrations 0154, 3192, 5476). Pure: it reads the evidence of
// public.server_dispute_evidence and files through io.get, and returns the bytes, so the unit tests run it directly
// (relative imports with their extension). server/agreements/dispute-pack.ts loads the evidence and stores the file.
// Order: a table of contents first, then each evidence class. Every signed agreement version goes in as its signed PDF
// with a certificate page from the record (the drawing, name, time, IP, place, device, ID check). A signature with no
// drawing on record is printed as "accepted by click"; a fact not on record is printed as not recorded, never guessed.
// Kept under 4.5 MB: photos are made smaller to fit; anything that still does not fit, and every class with no
// data, is listed on the contents page and at the end.
import { stop } from '../../lib/clock.ts';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from 'pdf-lib';
import { money } from '../../lib/format.ts';
import { drawBrandLogo } from '../brand/draw-logo.ts';
import { stamp, certificateLines, type CertSigner } from '../signing/certificate.ts';
import { idMatchLine, signatureMethodLabel } from '../signing/id-match.ts';
import { coverLetter, reasonOf, type Letter, type LetterCharge, type Variant } from './letters.ts';
import { compressToFit, shareOf } from './compress.ts';
import { evidenceLabel } from '../fee-evidence/model.ts';

/** A card dispute's evidence files are capped (4.5 MB was the limit we built for); the pack aims below it. */
export const PACK_LIMIT = 4_500_000;
export const BUDGET = 4_300_000;

export interface PackDoc { id: string; kind?: string; title: string; bucket: string; path: string; sha256: string | null; created_at?: string; mime: string | null }
export interface PackPlace { source?: string; lat?: number; lng?: number; city?: string | null; region?: string | null; country?: string | null }
export interface PackSigner {
  role: string; name: string; signed_at: string | null; method: string; drawing: string | null; ip_address: string | null; user_agent: string | null;
  full_name: string | null; place: PackPlace | null; id_match: string | null; id_match_reason: string | null; collected_in_person_by: string | null; session: CertSigner | null;
}
export interface PackAgreement { kind: 'rental_agreement' | 'version'; number: string; status: string; completed_at: string | null; document_sha256: string | null; signed_document: PackDoc | null; companion_document: PackDoc | null; signers: PackSigner[] }
export interface CommItem {
  kind: 'call' | 'sms' | 'chat' | 'email' | 'portal'; at: string; direction?: string | null; from?: string | null; to?: string | null; sender?: string | null; staff?: string | null;
  outcome?: string | null; duration_seconds?: number | null; transcript_text?: string | null; summary?: string | null; voicemail_text?: string | null; has_recording?: boolean;
  body?: string | null; subject?: string | null; template?: string | null; status?: string | null; channel?: string | null; conversation?: string | null;
}
type Point = { at: string; lat: number; lng: number; speed_kmh?: number | null; ignition?: boolean | null };

export interface PackEvidence {
  pack: { id: string; stripe_dispute_ref: string | null };
  dispute: { amount_cents: number; reason: string | null; evidence_due_at: string | null; charge_id: string | null; intent_id: string | null } | null;
  booking: { id: string; booking_number: string; agreement_number: string | null; status: string; pickup_at: string; return_at: string; handed_over_at: string | null; checked_in_at: string | null;
    vehicle: { year: number; make: string; model: string; plate: string | null; vin: string | null } | null; total_cents: number; deposit_cents: number };
  renter: { legal_name: string; email: string | null; mobile: string | null; address: string | null; postal_code: string | null; created_at: string };
  documents: PackDoc[];
  licence: Array<{ kind: string; status: string; driver: string; bucket: string; path: string; mime: string | null; uploaded_at: string }>;
  pickup_identity?: Array<{ at: string; driver: string; by: string; outcome: string; mismatches: string[]; results: Record<string, string>; card_last4: string | null }>;
  reports: Array<{ kind: string; performed_at: string; completed_at: string; odometer_km: number | null; fuel_pct: number | null; keys: number | null; by: string | null; renter_signed_at: string | null; plate: string | null;
    damages: Array<{ label: string; location: string; description: string; is_new: boolean }>; photos: Array<{ shot: string; bucket: string; path: string; taken_at: string; latitude: number | null; longitude: number | null }> }>;
  payments: Array<{ purpose: string; kind: string; method: string; amount_cents: number; status: string; card_brand: string | null; card_last4: string | null; at: string; charge_id: string | null }>;
  lines: Array<{ description: string; amount_cents: number; hst_cents: number; stage: string }> | null;
  messages: Array<{ at: string; channel: string; code: string; status: string; to?: string; body?: string }>;
  events: Array<{ at: string; kind: string; note: string | null }>;
  signing: { rental_agreement: CertSigner[]; amendments: CertSigner[]; versions: CertSigner[] };
  trips: { previous_completed: number };
  variant?: Variant;
  charges?: Array<{ line_item_id: string; charge_type: string; label: string; description: string | null; amount_cents: number; hst_cents: number; created_at: string;
    statement: { number: string; issued_at: string } | null; clause: string; agreement: { agreement_number: string | null; template_version: string | null; signed_at: string | null; sha256: string | null } | null;
    evidence_status: string; evidence_override: string | null; evidence: Record<string, unknown>;
    notices: Array<{ code: string; channel: string; to: string | null; status: string; queued_at: string; sent_at: string | null; provider_id: string | null }>;
    documents: Array<{ id: string; title: string; bucket: string; path: string; mime: string | null; sha256: string | null; created_at: string }>;
    attached: Array<{ kind: string; note: string | null; at: string; by: string | null }>;
    tracker: { kind: 'speed_series' | 'route'; points: Point[] } | null }>;
  return_location?: { at: string; lat: number; lng: number } | null;
  tracker_events?: Array<{ evidence_id: string; kind: string; tier: number | null; title: string; detail: string | null; at: string; lat: number | null; lng: number | null; speed_kmh: number | null;
    source: string; device: string | null; clause: string | null; fee_code: string | null; line_item_id: string | null; sha256: string | null; sealed_at: string | null;
    readings: Point[]; notices: Array<{ code: string; channel: string; status: string; queued_at: string; sent_at: string | null; provider_id: string | null }> }>;
  staff_notes?: Array<{ at: string; by: string | null; body: string }>;
  renter_replies?: Array<{ at: string; channel: string; subject: string | null; body: string | null }>;
  identity?: Array<{ driver: string | null; method: string | null; status: string; provider: string | null; face_match_score: number | null; verified_at: string | null; verified_by: string | null }>;
  history?: { same_person: Array<{ booking_number: string; pickup_at: string; status: string; disputed: boolean }>; same_card: Array<{ booking_number: string; pickup_at: string; card: string }> };
  offline?: Array<{ method: string; amount_cents: number; status: string; at: string; reference: string | null }> | null;
  insurer?: Array<{ invoice_number: string; claim_number: string | null; total_cents: number; balance_cents: number; status: string; sent_at: string | null }> | null;
  balance?: { charged_cents: number };
  /** 5476 */
  agreements?: PackAgreement[];
  comms?: { full: boolean; cut_at: string | null; more: boolean; items: CommItem[] };
  activity?: { sessions: Array<{ started_at: string; last_seen_at: string | null; city: string | null; region: string | null; country: string | null; device: string | null; via: string | null; referrer: string | null; landing_path: string | null; page_views: number | null; identified_by: string | null }>;
    events: Array<{ at: string; kind: string; path: string | null }>; event_count: number };
  tracker?: { trips: Array<{ started_at: string; ended_at: string; km: number; max_speed_kmh: number | null; start_lat: number | null; start_lng: number | null; end_lat: number | null; end_lng: number | null }>; points: Point[]; point_count: number };
  invoice?: { lines: Array<{ label: string | null; description: string | null; quantity: number | null; amount_cents: number; hst_cents: number; total_cents: number; stage: string; paid: boolean }>;
    totals: { subtotal_cents: number; hst_cents: number; total_cents: number } } | null;
  card_charge?: string | null;
}

export interface CardChecks { brand?: string; last4?: string; funding?: string; country?: string; cvc?: string | null; line1?: string | null; postal?: string | null; three_ds?: string | null; risk?: string | null;
  billing_name?: string | null; network_tx?: string | null; wallet?: string | null; created?: number }

export interface PackIO { get(bucket: string, path: string): Promise<Uint8Array | null>; charge: CardChecks | null; appUrl: string; budget?: number }
export interface PackSection { key: string; title: string; page: number | null; status: 'included' | 'partly' | 'no data'; note?: string }
export interface PackResult { bytes: Uint8Array; sections: PackSection[]; notIncluded: string[]; contents: Record<string, unknown>; letter: Letter; signers: CertSigner[] }

const QUOTES: Record<string, string> = { '\u2019': "'", '\u2018': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...' };
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, (c) => QUOTES[c] ?? '');
const label = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ');

class Writer {
  page!: PDFPage; y = 0; readonly M = 48; readonly W = 612; readonly H = 792;
  doc: PDFDocument; reg: PDFFont; bold: PDFFont;
  constructor(doc: PDFDocument, reg: PDFFont, bold: PDFFont) { this.doc = doc; this.reg = reg; this.bold = bold; }
  newPage() { this.page = this.doc.addPage([this.W, this.H]); this.y = this.H - this.M; }
  private wrap(text: string, size: number, f: PDFFont): string[] {
    const width = this.W - 2 * this.M; const out: string[] = []; let cur = '';
    for (const w of safe(text).split(/\s+/).filter(Boolean)) {
      const n = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(n, size) <= width) { cur = n; continue; }
      if (cur) out.push(cur);
      let rest = w; // a hash, an address or a device string longer than the line: broken
      while (f.widthOfTextAtSize(rest, size) > width) { let k = rest.length; while (k > 1 && f.widthOfTextAtSize(rest.slice(0, k), size) > width) k--; out.push(rest.slice(0, k)); rest = rest.slice(k); }
      cur = rest;
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  line(text: string, size = 9, bold = false, gap = 0) {
    const f = bold ? this.bold : this.reg;
    for (const l of this.wrap(text, size, f)) {
      if (this.y - size * 1.4 < this.M) this.newPage();
      this.y -= size * 1.4;
      this.page.drawText(l, { x: this.M, y: this.y, size, font: f, color: rgb(0.05, 0.05, 0.1) });
    }
    this.y -= gap;
  }
  head(text: string) { this.y -= 8; this.line(text, 12, true, 4); }
  sub(text: string) { this.y -= 4; this.line(text, 10, true, 2); }
  image(img: PDFImage, maxW: number, maxH: number, caption?: string) {
    const sc = Math.min(maxW / img.width, maxH / img.height, 1); const iw = img.width * sc, ih = img.height * sc;
    if (this.y - ih - 14 < this.M) this.newPage();
    this.page.drawImage(img, { x: this.M, y: this.y - ih - 4, width: iw, height: ih });
    this.y -= ih + 8;
    if (caption) this.line(caption, 7.5);
  }
}

/** 3192: the Tracker's readings drawn as a small route sketch (north up), the last reading marked. */
function drawRoute(w: Writer, pts: Array<{ lat: number; lng: number }>) {
  if (pts.length < 2) return;
  const W = 220, H = 120;
  if (w.y - H - 10 < w.M) w.newPage();
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const [a, bb, c, d] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const sx = (x: number) => w.M + ((x - c) / Math.max(d - c, 1e-6)) * W, sy = (y: number) => w.y - H + ((y - a) / Math.max(bb - a, 1e-6)) * H;
  w.page.drawRectangle({ x: w.M - 2, y: w.y - H - 2, width: W + 4, height: H + 4, borderWidth: 0.5, borderColor: rgb(0.6, 0.6, 0.65) });
  for (let i = 1; i < pts.length; i++) w.page.drawLine({ start: { x: sx(pts[i - 1]!.lng), y: sy(pts[i - 1]!.lat) }, end: { x: sx(pts[i]!.lng), y: sy(pts[i]!.lat) }, thickness: 0.8, color: rgb(0.1, 0.3, 0.7) });
  const last = pts[pts.length - 1]!;
  w.page.drawCircle({ x: sx(last.lng), y: sy(last.lat), size: 2.5, color: rgb(0.8, 0.1, 0.1) });
  w.y -= H + 10;
}

/** A signer's certificate lines. With a signing session: the certificate of completion (features/signing/certificate.ts).
 *  Without one: only what the signature record holds, each missing fact printed as not recorded. */
export function signerLines(s: PackSigner, doc: { document: string; sha256: string | null; verifyUrl: string }): Array<{ text: string; bold?: boolean; size?: number; gap?: number }> {
  const drawn = s.method === 'drawn' && !!s.drawing;
  if (s.session && s.role !== 'carmacars') {
    const cert: CertSigner = { ...s.session, signer_name: s.session.signer_name ?? s.name, signer_role: s.session.signer_role ?? s.role,
      signature_method: drawn ? 'drawn' : s.session.signature_method === 'drawn' ? 'click' : s.session.signature_method };
    return certificateLines({ document: doc.document, hashes: doc.sha256 ? [{ label: doc.document, sha256: doc.sha256 }] : [], signers: [cert], verifyUrl: doc.verifyUrl, at: s.signed_at ?? '' })
      .filter((l) => l.text !== 'Certificate of completion' && !/^Tamper evidence|^CarmaCars records the SHA-256/.test(l.text));
  }
  const how = s.method === 'click' ? 'accepted by click (no drawn signature on record)' : signatureMethodLabel(s.method, drawn);
  const where = s.place && (s.place.city || s.place.region || s.place.country) ? `Place (from the IP address): ${[s.place.city, s.place.region, s.place.country].filter(Boolean).join(', ')}`
    : s.place?.lat != null ? `Place (shared by the signer's device): ${Number(s.place.lat).toFixed(4)}, ${Number(s.place.lng).toFixed(4)}` : 'Place: not recorded for this signature';
  return [
    { text: `${s.name} (${label(s.role)})`, bold: true, size: 10.5, gap: 2 },
    { text: `Signed: ${stamp(s.signed_at) || 'time not recorded'}; ${how}${s.collected_in_person_by ? `; in person, collected by ${s.collected_in_person_by}` : ''}`, size: 8.5 },
    ...(s.full_name ? [{ text: `Name typed by the signer: ${s.full_name}`, size: 8.5 }] : []),
    ...(s.role === 'carmacars' ? [] : [
      { text: s.id_match ? idMatchLine(s.id_match, s.id_match_reason) : 'Signature against the ID on file: no comparison on record for this signature', size: 8.5 },
      { text: where, size: 8.5 },
      { text: `IP address: ${s.ip_address ?? 'not recorded'}; device: ${s.user_agent ?? 'not recorded'}`, size: 8.5 },
      { text: 'Source: the signature record (no signing session with an audit trail is stored for this signature).', size: 7.5 }]),
    { text: '', gap: 4 }];
}

export async function renderDisputePack(ev: PackEvidence, io: PackIO): Promise<PackResult> {
  const budget = io.budget ?? BUDGET;
  const doc = await PDFDocument.create();
  doc.setTitle(`Dispute evidence, booking ${ev.booking.booking_number}`); doc.setProducer('CarmaCars');
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  const b = ev.booking, r = ev.renter, charge = io.charge;
  const verifyUrl = `${io.appUrl.replace(/\/$/, '')}/verify`;
  const sections: PackSection[] = []; const notIncluded: string[] = []; const contents: Record<string, unknown> = {};
  let used = 0, shrunk = 0;
  const start = (key: string, title: string, has: boolean, note?: string) => {
    if (!has) { sections.push({ key, title, page: null, status: 'no data', note }); return null; }
    w.newPage(); const s: PackSection = { key, title, page: doc.getPageCount(), status: 'included', note }; sections.push(s); w.head(title); return s;
  };
  const partly = (s: PackSection | null, what: string) => { notIncluded.push(what); if (s) s.status = 'partly'; };

  const agreements = ev.agreements ?? [];
  const charges = ev.charges ?? [];
  const isImage = (p: string, mime?: string | null) => /\.(jpe?g|png)$/i.test(p) || /^image\/(jpeg|png)$/.test(mime ?? '');
  let imagesLeft = ev.reports.reduce((n, x) => n + x.photos.length, 0) + ev.licence.length + agreements.reduce((n, a) => n + a.signers.filter((g) => g.drawing).length, 0)
    + charges.reduce((n, c) => n + c.documents.filter((x) => isImage(x.path, x.mime)).length, 0);
  const embed = async (bucket: string, path: string): Promise<PDFImage | null> => {
    const raw = await io.get(bucket, path).catch(() => null);
    const target = shareOf(budget - used, imagesLeft);
    imagesLeft = Math.max(imagesLeft - 1, 0);
    if (!raw || used >= budget) return null;
    const fit = await compressToFit(raw, Math.min(target, budget - used)).catch(() => null);
    if (!fit || used + fit.bytes.length > budget) return null;
    try { const img = fit.jpeg ? await doc.embedJpg(fit.bytes) : await doc.embedPng(fit.bytes); used += fit.bytes.length; if (fit.compressed) shrunk++; return img; } catch { return null; }
  };
  // a stored PDF appended page by page; the signed agreements first, so they get the budget before anything else
  const mergedIds = new Set<string>();
  const merge = async (d: PackDoc, share: number): Promise<number> => {
    if (mergedIds.has(d.id)) return -1;
    const bytes = await io.get(d.bucket, d.path).catch(() => null);
    if (!bytes || used + bytes.length > budget * share) return 0;
    try {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pages = await doc.copyPages(src, src.getPageIndices());
      for (const p of pages) doc.addPage(p);
      used += bytes.length; mergedIds.add(d.id);
      return pages.length;
    } catch { return 0; }
  };

  // ---------------------------------------------------------------- 1. the summary
  start('summary', 'Summary of the rental', true);
  w.line(`Prepared ${stamp(new Date().toISOString())} by CarmaCars from its own records. Each stored document is the original; signed documents can be checked against their recorded SHA-256 at ${verifyUrl}.`, 8.5, false, 4);
  w.sub('The customer');
  w.line(`Name: ${r.legal_name}. Email: ${r.email ?? 'not recorded'}. Mobile: ${r.mobile ?? 'not recorded'}. Address: ${r.address ?? 'not recorded'}. Customer since ${r.created_at.slice(0, 10)}; ${ev.trips.previous_completed} earlier completed rental(s).`);
  w.sub('The service');
  w.line(`Car rental of a ${b.vehicle ? `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model}, plate ${b.vehicle.plate ?? ''}, VIN ${b.vehicle.vin ?? ''}` : 'car'}: booked from ${stamp(b.pickup_at)} to ${stamp(b.return_at)}; handed over ${stamp(b.handed_over_at) || 'not recorded'}; returned ${stamp(b.checked_in_at) || 'not recorded'}. Rental agreement ${b.agreement_number ?? ''}. Booking total ${money(b.total_cents, { cents: true })}; deposit ${money(b.deposit_cents, { cents: true })}.`);
  if (ev.dispute) { w.sub('The dispute'); w.line(`${money(ev.dispute.amount_cents, { cents: true })}, reason ${label(ev.dispute.reason) || 'not given'}, evidence due ${stop(stamp(ev.dispute.evidence_due_at))} Stripe dispute ${ev.pack.stripe_dispute_ref ?? ''}, charge ${ev.dispute.charge_id ?? ''}.`); }

  // ---------------------------------------------------------------- 2. the cover letter for the reason
  const renterSigner = agreements.flatMap((a) => a.signers).find((g) => g.role === 'renter');
  const sessions = [...ev.signing.rental_agreement, ...ev.signing.amendments, ...ev.signing.versions];
  const comms = ev.comms?.items ?? [];
  const calls = comms.filter((c) => c.kind === 'call');
  const photosOnFile = ev.reports.reduce((n, x) => n + x.photos.length, 0);
  const ids = ev.identity ?? [];
  const hist = ev.history ?? { same_person: [], same_card: [] };
  const variant: Variant = ev.variant ?? 'card';
  const lcharges: LetterCharge[] = charges.map((c) => ({ label: c.label, amount_cents: c.amount_cents, clause: c.clause,
    evidence: Object.keys(c.evidence).filter((k) => !['booking_record', 'signed_clause'].includes(k)).map(evidenceLabel),
    notice_sent_at: c.notices.find((n) => n.sent_at)?.sent_at ?? null, notice_status: c.notices.find((n) => n.sent_at)?.status ?? null }));
  const letter = coverLetter({ reason: ev.dispute?.reason ?? null, variant, bookingNumber: b.booking_number, agreementNumber: b.agreement_number, renter: r.legal_name,
    car: b.vehicle ? `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model}` : 'car', from: b.pickup_at, to: b.return_at, handedOver: b.handed_over_at, returned: b.checked_in_at,
    amountCents: ev.dispute?.amount_cents ?? ev.balance?.charged_cents ?? null, charges: lcharges, signedWithCode: sessions.length > 0 && sessions.every((g) => g.otp_verified_at),
    signedAt: renterSigner?.signed_at ?? sessions[0]?.signed_at ?? null, ip: renterSigner?.ip_address ?? sessions[0]?.ip_address ?? null,
    idChecked: ids.some((x) => ['verified', 'approved', 'passed'].includes(x.status)),
    faceMatch: ids.find((x) => x.face_match_score !== null && x.face_match_score !== undefined)?.face_match_score ?? null,
    previousTrips: hist.same_person.length, sameCardTrips: hist.same_card.length, avs: charge?.line1 ?? charge?.postal ?? null, cvc: charge?.cvc ?? null, threeDs: charge?.three_ds ?? null,
    refundsCents: ev.payments.filter((p) => p.kind === 'refund' && p.status === 'succeeded').reduce((n, p) => n + p.amount_cents, 0), paymentsCount: ev.payments.length,
    signature: renterSigner ? (renterSigner.method === 'drawn' && renterSigner.drawing ? 'drawn' : renterSigner.method) : null,
    calls: calls.length, recordedCalls: calls.filter((c) => c.has_recording || c.transcript_text).length, reportPhotos: photosOnFile });
  start('letter', letter.title, true);
  for (const p of letter.paragraphs) w.line(p, 9, false, 4);
  contents.reason = reasonOf(ev.dispute?.reason); contents.variant = variant;

  // ---------------------------------------------------------------- 3. every signed agreement: certificate page, then the signed PDF
  const ag = start('agreement', 'Signed rental agreement and certificate of each signature', agreements.length > 0, agreements.length ? undefined : 'no signed agreement on record for this booking');
  let agreementPages = 0;
  for (const a of agreements) {
    if (a !== agreements[0]) w.newPage();
    const name = a.kind === 'version' ? `Rental agreement ${b.agreement_number ?? ''}, ${a.number}` : `Rental agreement ${a.number}`;
    w.sub(`${name}: ${a.status}${a.completed_at ? `, ${stamp(a.completed_at)}` : ''}`);
    w.line(`SHA-256 of the document signed: ${a.document_sha256 ?? 'not recorded'}.${a.signed_document ? ` Signed PDF: SHA-256 ${a.signed_document.sha256 ?? 'not recorded'}, its pages follow this page.` : ' No signed PDF is stored for it.'}`, 8);
    for (const g of a.signers) {
      if (g.drawing) {
        const img = await embed('agreements', g.drawing);
        if (img) w.image(img, 220, 70, `The signature ${g.name} drew, ${stamp(g.signed_at)}`);
        else partly(ag, `The drawn signature image of ${g.name} (${name}) did not fit or could not be read; it is kept by CarmaCars.`);
      }
      for (const l of signerLines(g, { document: name, sha256: a.document_sha256, verifyUrl })) w.line(l.text, l.size ?? 9, !!l.bold, l.gap ?? 0);
    }
    for (const d of [a.signed_document, a.companion_document]) {
      if (!d) continue;
      const n = await merge(d, 0.55);
      if (n > 0) agreementPages += n;
      else if (n === 0) partly(ag, `${d.title} (SHA-256 ${d.sha256 ?? ''}): not appended, it did not fit or could not be read; kept by CarmaCars.`);
    }
    if (!a.signed_document) partly(ag, `${name}: no signed PDF is stored; the certificate page above is from the signature record.`);
  }
  contents.agreements = agreements.length; contents.agreement_pages = agreementPages;
  contents.signers = agreements.reduce((n, a) => n + a.signers.length, 0);

  // ---------------------------------------------------------------- 4. identity: the ID check, the selfie match, the licence images
  const checks = ev.pickup_identity ?? [];
  const idSec = start('identity', 'Identity: ID check, selfie match and licence', ids.length + ev.licence.length + checks.length > 0, 'no ID check, licence or selfie on record');
  for (const x of ids) w.line(`${x.driver ?? 'Driver'}: ${label(x.method) || 'check'} ${x.status}${x.provider ? ` (${x.provider})` : ''}${x.face_match_score != null ? `; selfie compared with the licence photo, score ${x.face_match_score}` : '; no selfie match score on record'}${x.verified_at ? `; verified ${stamp(x.verified_at)}${x.verified_by ? ` by ${x.verified_by}` : ''}` : ''}.`, 8.5);
  for (const l of ev.licence) {
    const img = await embed(l.bucket, l.path);
    w.line(`${l.driver}: ${label(l.kind)} (${l.status}), uploaded ${stamp(l.uploaded_at)}`, 8.5);
    if (img) w.image(img, 240, 160); else partly(idSec, `${l.driver}: ${label(l.kind)} image did not fit or could not be read; kept by CarmaCars.`);
  }
  if (checks.length) {
    w.sub('Identity check at the pickup');
    w.line('At the pickup the licence the person held was photographed and compared with the licence and photo on file, and the card they showed with the card on file.', 8.5);
    for (const c of checks) {
      const said = Object.entries(c.results).filter(([, v]) => v !== 'not_checked').map(([k, v]) => `${label(k)}: ${label(v)}`).join('; ');
      w.line(`${stamp(c.at)}  ${c.driver}, checked by ${c.by}: ${c.outcome}${said ? ` (${said})` : ''}${c.card_last4 ? `. Card shown ending ${c.card_last4}` : ''}`, 8.5);
      for (const m of c.mismatches) w.line(`  ${m}`, 8);
    }
  }
  contents.licence = ev.licence.length; contents.pickup_identity = checks.length;

  // ---------------------------------------------------------------- 5. the card checks from the card processor
  start('card', 'Card checks (from the card processor)', !!charge, 'The card processor gave no card checks here (none read, or no card charge on the booking)');
  if (charge) {
    w.line(`${(charge.brand ?? '').toUpperCase()} ending ${charge.last4 ?? ''}, ${charge.funding ?? ''}, issued in ${charge.country ?? ''}. Name on the card: ${charge.billing_name ?? 'not given'}. Wallet: ${charge.wallet ?? 'none'}.`);
    w.line(`CVC check: ${charge.cvc ?? 'not checked'}; address line 1 check: ${charge.line1 ?? 'not checked'}; postal code check: ${charge.postal ?? 'not checked'}; 3D Secure: ${charge.three_ds ?? 'not used'}; Stripe risk level: ${charge.risk ?? 'not given'}${charge.network_tx ? `; network transaction ${charge.network_tx}` : ''}${charge.created ? `; charged ${stop(stamp(new Date(charge.created * 1000).toISOString()))}` : '.'} Charge ${ev.card_charge ?? ev.dispute?.charge_id ?? ''}.`);
    contents.card = true;
  }

  // ---------------------------------------------------------------- 6. the invoice, receipts and payments
  const inv = ev.invoice?.lines ?? [];
  const otherDocs = ev.documents.filter((d) => !mergedIds.has(d.id));
  const receipts = otherDocs.filter((d) => d.kind === 'receipt' || d.kind === 'renter_statement');
  const invSec = start('invoice', 'Invoice, receipts and payments', inv.length + receipts.length + ev.payments.length > 0, 'no invoice lines, receipts or payments on record');
  if (inv.length) {
    w.sub('Invoice');
    for (const l of inv) w.line(`${label(l.stage)}: ${l.label ?? l.description ?? ''}${l.quantity && l.quantity !== 1 ? ` x ${l.quantity}` : ''}  ${money(l.amount_cents, { cents: true })} + HST ${money(l.hst_cents, { cents: true })} = ${money(l.total_cents, { cents: true })}${l.paid ? ', paid' : ''}`, 8);
    if (ev.invoice) w.line(`Subtotal ${money(ev.invoice.totals.subtotal_cents, { cents: true })}; HST ${money(ev.invoice.totals.hst_cents, { cents: true })}; total ${money(ev.invoice.totals.total_cents, { cents: true })}.`, 8.5, true);
  }
  if (ev.payments.length) {
    w.sub('Payments');
    for (const p of ev.payments) w.line(`${stamp(p.at)}  ${label(p.purpose)} ${p.kind}  ${money(p.amount_cents, { cents: true })}  ${p.method}${p.card_last4 ? ` ${(p.card_brand ?? '').toUpperCase()} ending ${p.card_last4}` : ''}  ${p.status}${p.charge_id ? `  charge ${p.charge_id}` : ''}`, 8);
  }
  if (ev.offline?.length) { w.sub('Payments by e-Transfer or cash'); for (const p of ev.offline) w.line(`${stamp(p.at)} ${label(p.method)} ${money(p.amount_cents, { cents: true })} ${p.status}${p.reference ? `, ref. ${p.reference}` : ''}`, 8); }
  if (ev.insurer?.length) { w.sub('Insurer invoices'); for (const x of ev.insurer) w.line(`${x.invoice_number}${x.claim_number ? `, claim ${x.claim_number}` : ''}: ${money(x.total_cents, { cents: true })}, balance ${money(x.balance_cents, { cents: true })}, ${x.status}${x.sent_at ? `, sent ${stamp(x.sent_at).slice(0, 16)}` : ''}`, 8); }
  for (const d of receipts) {
    const n = await merge(d, 0.75);
    if (n > 0) w.line(`${d.title}: appended after this page (${n} page(s)).`, 8);
    else if (n === 0) partly(invSec, `${d.title} (SHA-256 ${d.sha256 ?? ''}): not appended to stay under the size limit; kept by CarmaCars.`);
  }

  // ---------------------------------------------------------------- 7. the check-in and check-out reports with photos
  const repSec = start('reports', 'Check-in and check-out reports with photos (time and GPS)', ev.reports.length > 0, 'no completed check-in or check-out report on record');
  let photos = 0, listed = 0;
  for (const rep of ev.reports) {
    if (rep !== ev.reports[0]) w.newPage();
    w.sub(`${rep.kind === 'pickup' ? 'Check-in (pickup)' : rep.kind === 'return' ? 'Check-out (return)' : label(rep.kind)} report, ${stamp(rep.completed_at)}`);
    w.line(`Plate ${rep.plate ?? ''}; odometer ${rep.odometer_km ?? ''} km; fuel or charge ${rep.fuel_pct ?? ''}%; keys ${rep.keys ?? ''}; by ${rep.by ?? ''}; the renter signed the report ${stamp(rep.renter_signed_at) || 'no'}.`);
    if (!rep.photos.length) w.line('No photos are stored with this report.', 8.5);
    for (const d of rep.damages) w.line(`${d.is_new ? 'New damage' : 'Damage noted'} ${d.label}: ${d.location}, ${d.description}`, 8.5);
    let x = w.M; let rowH = 0;
    for (const ph of rep.photos) {
      const img = await embed(ph.bucket, ph.path);
      const cap = `${label(ph.shot)} ${stamp(ph.taken_at).slice(0, 16)}${ph.latitude != null ? ` (${ph.latitude.toFixed(4)}, ${(ph.longitude ?? 0).toFixed(4)})` : ' (no GPS)'}`;
      if (!img) { listed++; partly(repSec, `Photo ${cap}: did not fit; kept by CarmaCars.`); continue; }
      photos++;
      const sc = Math.min(160 / img.width, 120 / img.height); const iw = img.width * sc, ih = img.height * sc;
      if (x + iw > w.W - w.M) { x = w.M; w.y -= rowH + 18; rowH = 0; }
      if (w.y - ih - 18 < w.M) { w.newPage(); x = w.M; rowH = 0; }
      w.page.drawImage(img, { x, y: w.y - ih, width: iw, height: ih });
      w.page.drawText(safe(cap), { x, y: w.y - ih - 9, size: 6.5, font: w.reg });
      x += iw + 10; rowH = Math.max(rowH, ih);
    }
    w.y -= rowH + 20;
  }
  contents.photos = photos; contents.photos_listed = listed;

  // ---------------------------------------------------------------- 8. the Tracker
  const tr = ev.tracker ?? { trips: [], points: [], point_count: 0 };
  const tevents = ev.tracker_events ?? [];
  start('tracker', 'Tracker readings', tr.trips.length + tr.points.length + tevents.length > 0 || !!ev.return_location, 'no Tracker readings on record for the rental');
  if (tr.points.length) {
    w.line(`${tr.point_count} readings from the car's Tracker between the handover and the return${tr.point_count > tr.points.length ? `; ${tr.points.length} of them, evenly spaced, are drawn and listed` : ''}.`, 8.5);
    drawRoute(w, tr.points);
    const first = tr.points[0]!, last = tr.points[tr.points.length - 1]!;
    w.line(`First: ${stamp(first.at)} at ${first.lat.toFixed(5)}, ${first.lng.toFixed(5)}. Last: ${stamp(last.at)} at ${last.lat.toFixed(5)}, ${last.lng.toFixed(5)}.`, 8);
  }
  for (const t of tr.trips) w.line(`Trip ${stamp(t.started_at).slice(0, 16)} to ${stamp(t.ended_at).slice(11, 16)}: ${t.km} km${t.max_speed_kmh != null ? `, top speed ${t.max_speed_kmh} km/h` : ''}${t.start_lat != null ? `, from ${t.start_lat}, ${t.start_lng} to ${t.end_lat}, ${t.end_lng}` : ''}.`, 8);
  if (ev.return_location) w.line(`The car's location at the return: ${ev.return_location.lat.toFixed(5)}, ${ev.return_location.lng.toFixed(5)} at ${stop(stamp(ev.return_location.at))}`, 8.5);
  for (const [i, t] of tevents.entries()) {
    w.sub(`Event ${i + 1}. ${t.title}`);
    w.line(`${stamp(t.at)}${t.speed_kmh != null ? `, ${t.speed_kmh} km/h` : ''}${t.lat != null && t.lng != null ? `, at ${Number(t.lat).toFixed(5)}, ${Number(t.lng).toFixed(5)}` : ''}. Source: ${label(t.source)}${t.device ? `, tracker ${t.device}` : ''}.`, 8.5);
    if (t.detail) w.line(t.detail, 8.5);
    if (t.clause) w.line(`Clause: ${t.clause}.${t.line_item_id ? ' Charged: see the charges section.' : ' Not charged.'}`, 8);
    for (const x of t.notices) w.line(`Notice to the renter: ${label(x.code)} by ${x.channel}, ${x.status}${x.sent_at ? ` ${stamp(x.sent_at)}` : ` (queued ${stamp(x.queued_at)})`}${x.provider_id ? `, provider message ${x.provider_id}` : ''}.`, 8);
    for (const p of t.readings.slice(0, 40)) w.line(`Tracker ${stamp(p.at)}: ${p.speed_kmh ?? '?'} km/h at ${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`, 7.5);
    w.line(`Evidence record ${t.evidence_id}, SHA-256 ${t.sha256 ?? 'pending'}${t.sealed_at ? `, sealed ${stop(stamp(t.sealed_at))}` : '.'}`, 7.5);
  }
  contents.tracker_points = tr.points.length; contents.tracker_events = tevents.length;

  // ---------------------------------------------------------------- 9. the charges after the rental and their proof
  const chSec = start('charges', 'Charges after the rental and their proof', charges.length > 0, 'no charge after the rental');
  for (const [i, c] of charges.entries()) {
    w.line(`${i + 1}. ${c.label}: ${money(c.amount_cents, { cents: true })} plus tax ${money(c.hst_cents, { cents: true })}${c.statement ? `, statement ${c.statement.number} of ${stamp(c.statement.issued_at).slice(0, 16)}` : ''}.`, 10, true, 2);
    if (c.description) w.line(c.description, 8.5);
    w.line(`Clause: ${c.clause}, rental agreement ${c.agreement?.agreement_number ?? b.agreement_number ?? ''}${c.agreement?.template_version ? `, text version ${c.agreement.template_version}` : ''}${c.agreement?.signed_at ? `, signed ${stop(stamp(c.agreement.signed_at))}` : '.'}`, 8.5);
    for (const x of c.notices) w.line(`Notice before billing: ${label(x.code)} by ${x.channel}${x.to ? ` to ${x.to}` : ''}, ${x.status}${x.sent_at ? ` ${stamp(x.sent_at)}` : ''}${x.provider_id ? `, provider message ${x.provider_id}` : ''}.`, 8);
    const found = Object.keys(c.evidence).filter((k) => k !== 'booking_record');
    if (found.length) w.line(`Evidence on record: ${found.map(evidenceLabel).join('; ')}.`, 8);
    if (c.evidence_override) w.line(`Charged by an Admin without part of its evidence: ${c.evidence_override}`, 8);
    for (const a of c.attached) w.line(`Staff note (${label(a.kind)}${a.by ? `, ${a.by}` : ''}, ${stamp(a.at).slice(0, 16)}): ${a.note ?? ''}`, 8);
    if (c.tracker?.points.length) {
      const pts = c.tracker.points;
      if (c.tracker.kind === 'speed_series') for (const p of pts) w.line(`Tracker ${stamp(p.at)}: ${p.speed_kmh ?? '?'} km/h at ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, 7.5);
      else w.line(`Tracker route: ${pts.length} readings from ${stamp(pts[0]!.at).slice(0, 16)} to ${stamp(pts[pts.length - 1]!.at).slice(0, 16)}.`, 8);
      drawRoute(w, pts);
    }
    for (const d of c.documents) {
      if (isImage(d.path, d.mime)) {
        const img = await embed(d.bucket, d.path);
        if (img) w.image(img, 260, 180, `${d.title}, SHA-256 ${d.sha256 ?? ''}`); else partly(chSec, `${d.title}: image did not fit; kept by CarmaCars (SHA-256 ${d.sha256 ?? ''}).`);
      } else {
        const n = await merge({ ...d }, 0.85);
        if (n > 0) w.line(`${d.title}: appended after this page.`, 7.5); else if (n === 0) partly(chSec, `${d.title}: not appended to stay under the size limit; kept by CarmaCars (SHA-256 ${d.sha256 ?? ''}).`);
      }
    }
    w.y -= 6;
  }
  contents.charges = charges.length;

  // ---------------------------------------------------------------- 10. every call, text, chat and email
  const cut = ev.comms?.cut_at ?? null;
  const cmSec = start('comms', 'Communications: calls with transcripts, texts, chats, portal messages and emails', comms.length + ev.messages.length > 0, 'no call, text, chat, portal message or email on record');
  if (comms.length || ev.messages.length) {
    w.line(ev.comms?.full ? 'Every call, text, chat, portal message and email between CarmaCars and the customer, from the platform\'s own records (phone system, messages log, website chat), oldest first. Card and ID numbers are taken out.'
      : `The communications up to the car being received (${stamp(cut) || 'not handed over yet'}), from the platform's own records, oldest first. Card and ID numbers are taken out.`, 8.5, false, 4);
    for (const c of comms) {
      if (c.kind === 'call') {
        w.line(`${stamp(c.at)}  Call ${c.direction === 'in' ? 'from the customer' : 'to the customer'}${c.staff ? `, ${c.staff}` : ''}: ${label(c.outcome) || 'no outcome recorded'}${c.duration_seconds != null ? `, ${c.duration_seconds} s` : ''}${c.has_recording ? ', recorded' : ''}.`, 8.5, true);
        if (c.summary) w.line(`Summary: ${c.summary}`, 8);
        if (c.transcript_text) w.line(`Transcript: ${c.transcript_text.replace(/\n/g, ' / ')}`, 7.5);
        if (c.voicemail_text) w.line(`Voicemail: ${c.voicemail_text}`, 7.5);
      } else {
        const what = c.kind === 'email' ? `Email${c.subject ? ` "${c.subject}"` : ''}` : c.kind === 'chat' ? `Chat${c.conversation ? ` ${c.conversation}` : ''}` : c.kind === 'portal' ? 'Portal message' : (c.channel === 'whatsapp' ? 'WhatsApp' : 'Text');
        w.line(`${stamp(c.at)}  ${what} ${c.direction === 'in' ? 'from the customer' : `to the customer${c.sender ? ` (${c.sender})` : ''}`}${c.status ? `, ${c.status}` : ''}: ${c.body ?? ''}`, 7.5);
      }
    }
    if (ev.comms?.more) partly(cmSec, 'Communications after the first 2000 items are kept by CarmaCars.');
    if (ev.messages.length) {
      w.sub('Notices the platform sent');
      for (const m of ev.messages) w.line(`${stamp(m.at)}  ${m.channel}  ${label(m.code)}  ${m.status}${m.to ? `  to ${m.to}` : ''}${m.body ? `: ${m.body}` : ''}`, 7.5);
    }
  }
  contents.calls = calls.length; contents.messages = comms.length - calls.length + ev.messages.length;

  // ---------------------------------------------------------------- 11. staff notes
  start('notes', 'Staff notes', (ev.staff_notes ?? []).length > 0, 'no staff notes');
  for (const x of ev.staff_notes ?? []) w.line(`${stamp(x.at)} ${x.by ?? ''}: ${x.body}`, 8);

  // ---------------------------------------------------------------- 12. the booking timeline and the website activity log
  const act = ev.activity ?? { sessions: [], events: [], event_count: 0 };
  start('timeline', 'Booking timeline', ev.events.length > 0, 'no booking events');
  for (const e of ev.events) w.line(`${stamp(e.at)}  ${label(e.kind)}${e.note ? `: ${e.note}` : ''}`, 7.5);
  const acSec = start('activity', 'Website activity log', act.sessions.length + act.events.length > 0, 'no website visits linked to the customer');
  for (const s of act.sessions) w.line(`Visit ${stamp(s.started_at)} to ${stamp(s.last_seen_at).slice(11, 16)}: ${[s.city, s.region, s.country].filter(Boolean).join(', ') || 'place not recorded'}; ${s.device ?? 'device not recorded'}${s.via === 'app' ? ', the app' : ''}; ${s.page_views ?? 0} page(s); first page ${s.landing_path ?? ''}${s.referrer ? `; came from ${s.referrer}` : ''}${s.identified_by ? `; known by ${label(s.identified_by)}` : ''}.`, 7.5);
  if (act.events.length) w.sub('Pages and steps');
  for (const e of act.events) w.line(`${stamp(e.at)}  ${label(e.kind)}${e.path ? `  ${e.path}` : ''}`, 7);
  if (act.event_count > act.events.length) partly(acSec, `Website activity: ${act.event_count - act.events.length} later steps kept by CarmaCars.`);

  // ---------------------------------------------------------------- 13. earlier rentals by the same person or card
  start('history', 'Earlier rentals by the same person or card', hist.same_person.length + hist.same_card.length > 0, 'no earlier rental by the same person or card');
  for (const x of hist.same_person) w.line(`${x.booking_number}: from ${stamp(x.pickup_at).slice(0, 16)}, ${x.status}${x.disputed ? ', disputed' : ', not disputed'}`, 8.5);
  for (const x of hist.same_card) w.line(`${x.booking_number}: the same card (${x.card}), from ${stamp(x.pickup_at).slice(0, 16)}`, 8.5);

  // ---------------------------------------------------------------- 14. other documents (amendments, statements)
  const rest = ev.documents.filter((d) => !mergedIds.has(d.id) && !receipts.includes(d));
  const dSec = start('documents', 'Other documents (amendments and earlier signed copies)', rest.length > 0, 'no other documents');
  for (const d of rest) {
    const n = await merge(d, 0.95);
    if (n > 0) w.line(`${d.title}: appended after this page (${n} page(s)).`, 8);
    else if (n === 0) partly(dSec, `${d.title} (SHA-256 ${d.sha256 ?? ''}): not appended to stay under the size limit; kept by CarmaCars.`);
  }
  contents.documents = [...mergedIds].length; contents.photos_shrunk = shrunk;

  // ---------------------------------------------------------------- the list of what is not in this file
  if (notIncluded.length) {
    start('not_included', 'Not in this file (kept by CarmaCars, available on request)', true);
    for (const t of notIncluded) w.line(`- ${t}`, 8);
  }

  // ---------------------------------------------------------------- the table of contents, first
  const toc = doc.insertPage(0, [w.W, w.H]);
  drawBrandLogo(toc, w.M, w.H - w.M + 10, 110);
  let y = w.H - w.M - 40;
  const put = (t: string, size: number, bold = false) => { toc.drawText(safe(t).slice(0, 120), { x: w.M, y, size, font: bold ? w.bold : w.reg, color: rgb(0.05, 0.05, 0.1) }); y -= size * 1.5; };
  put(`Dispute evidence: booking ${b.booking_number}`, 16, true);
  put(`${r.legal_name}; rental agreement ${b.agreement_number ?? ''}; prepared by CarmaCars from its own records.`, 8.5);
  y -= 8; put('Contents', 12, true);
  for (const s of sections) {
    if (s.page !== null) s.page += 1;
    put(`${s.title}${s.page !== null ? `  .....  page ${s.page}` : ''}`, 9, s.status !== 'no data');
    if (s.status !== 'included') put(`    ${s.status === 'partly' ? 'Partly included: see "Not in this file"' : `Not in this file: ${s.note ?? 'no data on record'}`}`, 7.5);
  }
  const total = doc.getPageCount();
  doc.getPages().forEach((p, i) => p.drawText(safe(`Booking ${b.booking_number}, page ${i + 1} of ${total}`), { x: w.W - w.M - 120, y: 14, size: 6.5, font: w.reg, color: rgb(0.4, 0.4, 0.4) }));

  contents.sections = sections.map((s) => ({ key: s.key, status: s.status, page: s.page }));
  contents.not_included = notIncluded.length;
  const bytes = await doc.save({ useObjectStreams: true });
  return { bytes, sections, notIncluded, contents, letter, signers: sessions };
}

/** The pack under the size limit: built again with a smaller budget for photos and documents while it is too large. */
export async function renderWithinLimit(ev: PackEvidence, io: PackIO): Promise<PackResult> {
  let budget = io.budget ?? BUDGET;
  let out = await renderDisputePack(ev, { ...io, budget });
  for (let i = 0; i < 3 && out.bytes.length > PACK_LIMIT; i++) {
    budget = Math.floor(budget * Math.min(0.85, (PACK_LIMIT * 0.95) / out.bytes.length));
    out = await renderDisputePack(ev, { ...io, budget });
  }
  return out;
}
