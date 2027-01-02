import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { airwallexOnly } from '@/integrations/payments';
import { requestId } from '@/integrations/payments/airwallex-api';
import type { PackEvidence } from '@/features/disputes/pack-pdf';
import { AWX_FILE_LIMIT, agentFiles, agentGaps, challengeBody, evidenceFiles, type AwxDocType, type RenterFile } from '@/features/disputes/airwallex-challenge';

// REQ-811 (Dec 19, migration 7313): an Admin sends the dispute pack's evidence to Airwallex on the dispute itself, from the
// dispute pack in Admin or the connector (airwallex_dispute_submit, preview then confirm). The database finds the built pack
// and the Airwallex dispute and checks the Admin (server_dispute_airwallex_target); here the licence, selfie and report
// photos are uploaded to Airwallex's File Service and the challenge is posted; then the pack is marked submitted, which
// sets the dispute to evidence_submitted (server_dispute_airwallex_sent). No money moves.
const SR = { role: 'service_role' as const };

export interface DisputeTarget { pack_id: string; booking_id: string; booking_number: string; dispute_ref: string | null; intent_id: string | null; amount_cents: number; /** set when an agent sends it (REQ-1486) */ renter_files?: RenterFile[] }

export async function disputeTarget(by: string, booking: string): Promise<DisputeTarget> {
  return (await rpc('server_dispute_airwallex_target' as never, { p_by: by, p_booking: booking } as never, SR)) as unknown as DisputeTarget;
}

export async function submitDisputeToAirwallex(by: string, booking: string): Promise<{ booking_number: string; dispute: string; files: number; status: string | null }> {
  const a = await airwallexOnly();
  if (!a) throw new Error('Airwallex is not the card processor on this server');
  const t = await disputeTarget(by, booking);
  // the dispute as Airwallex shows it now: only one waiting for an answer is challenged (never a closed or another one)
  const found = t.intent_id ? (await a.api.disputes({ payment_intent_id: t.intent_id, size: 20 })).items : [];
  const d = t.dispute_ref ? found.find((x) => x.id === t.dispute_ref) ?? { id: t.dispute_ref, status: 'REQUIRES_RESPONSE' } : found.find((x) => x.status === 'REQUIRES_RESPONSE');
  if (!d || (t.renter_files && !found.includes(d as (typeof found)[number]))) throw new Error(`Airwallex shows no dispute waiting for an answer on the payment of ${t.booking_number}`);
  const record = (files: number, status: string | null) =>
    rpc('server_dispute_airwallex_sent' as never, { p_by: by, p_pack: t.pack_id, p: { dispute: d.id, files, status } as unknown as Json } as never, SR);
  // a retry after Airwallex took the answer but the pack was not marked: mark it, send nothing again
  if (d.status && d.status !== 'REQUIRES_RESPONSE') {
    if (d.status === 'CHALLENGED') { await record(0, d.status); return { booking_number: t.booking_number, dispute: d.id, files: 0, status: d.status }; }
    throw new Error(`Airwallex shows the dispute ${d.status}: nothing was sent`);
  }
  const ev = (await rpc('server_dispute_evidence', { p_pack: t.pack_id }, SR)) as unknown as PackEvidence;
  const s = await storage();
  const ids: Record<AwxDocType, string[]> = { CUSTOMER: [], ORDER: [] };
  const skipped: string[] = [];
  const sent: string[] = [];
  for (const f of t.renter_files ? agentFiles(evidenceFiles(ev), t.renter_files) : evidenceFiles(ev)) {
    const bytes = await s.get(f.bucket as Bucket, f.path).catch(() => null);
    if (!bytes || bytes.length === 0 || bytes.length > AWX_FILE_LIMIT) { skipped.push(f.name); continue; }
    const up = await a.api.uploadFile(f.name, bytes, f.mime, `Dispute evidence ${t.booking_number}`);
    if (up?.file_id) { ids[f.type].push(up.file_id); sent.push(f.path); } else skipped.push(f.name);
  }
  // REQ-1486: an agent sends the whole file or nothing
  const missing = t.renter_files ? [...agentGaps(sent, t.renter_files), ...skipped] : [];
  if (missing.length) throw new Error(`Nothing was sent: ${missing.join(', ')} could not be used (JPG, PNG or WEBP up to 10 MB). Hand this back with the deadline and these names`);
  // Airwallex takes one answer per dispute: none without the cardholder's ID
  if (!ids.CUSTOMER.length) throw new Error(`No ID image of the renter could be sent (JPG, PNG or WEBP up to 10 MB${skipped.length ? `; not sent: ${skipped.join(', ')}` : ''}): add it to the pack, or send the PDF from the Airwallex dashboard and press Mark submitted`);
  const disputeId = d.id;
  await rpc('server_dispute_airwallex_claim' as never, { p_pack: t.pack_id } as never, SR);
  const out = await a.api.challengeDispute(disputeId, challengeBody(ev, ids, await requestId(`dispute_challenge:${t.pack_id}`)));
  const files = ids.CUSTOMER.length + ids.ORDER.length;
  await record(files, out?.status ?? null);
  return { booking_number: t.booking_number, dispute: disputeId, files, status: out?.status ?? null };
}
