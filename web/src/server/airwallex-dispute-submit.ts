import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { airwallexOnly } from '@/integrations/payments';
import { requestId } from '@/integrations/payments/airwallex-api';
import type { PackEvidence } from '@/features/disputes/pack-pdf';
import { AWX_FILE_LIMIT, challengeBody, evidenceFiles, type AwxDocType } from '@/features/disputes/airwallex-challenge';

// REQ-811 (Dec 19, migration 7313): an Admin sends the dispute pack's evidence to Airwallex on the dispute itself, from the
// dispute pack in Admin or the connector (airwallex_dispute_submit, preview then confirm). The database finds the built pack
// and the Airwallex dispute and checks the Admin (server_dispute_airwallex_target); here the licence, selfie and report
// photos are uploaded to Airwallex's File Service and the challenge is posted; then the pack is marked submitted, which
// sets the dispute to evidence_submitted (server_dispute_airwallex_sent). No money moves.
const SR = { role: 'service_role' as const };

export interface DisputeTarget { pack_id: string; booking_id: string; booking_number: string; dispute_ref: string | null; intent_id: string | null; amount_cents: number }

export async function disputeTarget(by: string, booking: string): Promise<DisputeTarget> {
  return (await rpc('server_dispute_airwallex_target' as never, { p_by: by, p_booking: booking } as never, SR)) as unknown as DisputeTarget;
}

export async function submitDisputeToAirwallex(by: string, booking: string): Promise<{ booking_number: string; dispute: string; files: number; status: string | null }> {
  const a = await airwallexOnly();
  if (!a) throw new Error('Airwallex is not the card processor on this server');
  const t = await disputeTarget(by, booking);
  let disputeId = t.dispute_ref;
  if (!disputeId && t.intent_id) {
    const l = await a.api.disputes({ payment_intent_id: t.intent_id, size: 20 });
    disputeId = (l.items.find((d) => d.status === 'REQUIRES_RESPONSE') ?? l.items[0])?.id ?? null;
  }
  if (!disputeId) throw new Error(`Airwallex shows no dispute on the payment of ${t.booking_number}`);
  const ev = (await rpc('server_dispute_evidence', { p_pack: t.pack_id }, SR)) as unknown as PackEvidence;
  const s = await storage();
  const ids: Record<AwxDocType, string[]> = { CUSTOMER: [], ORDER: [] };
  for (const f of evidenceFiles(ev)) {
    const bytes = await s.get(f.bucket as Bucket, f.path).catch(() => null);
    if (!bytes || bytes.length === 0 || bytes.length > AWX_FILE_LIMIT) continue;
    const up = await a.api.uploadFile(f.name, bytes, f.mime, `Dispute evidence ${t.booking_number}`);
    if (up?.file_id) ids[f.type].push(up.file_id);
  }
  const out = await a.api.challengeDispute(disputeId, challengeBody(ev, ids, await requestId(`dispute_challenge:${t.pack_id}`)));
  const files = ids.CUSTOMER.length + ids.ORDER.length;
  await rpc('server_dispute_airwallex_sent' as never, { p_by: by, p_pack: t.pack_id, p: { dispute: disputeId, files, status: out?.status ?? null } as unknown as Json } as never, SR);
  return { booking_number: t.booking_number, dispute: disputeId, files, status: out?.status ?? null };
}
