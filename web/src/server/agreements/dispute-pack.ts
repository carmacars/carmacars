import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import { storage, type Bucket } from '@/integrations/storage';
import { sha256Hex } from '@/server/links';
import { renderWithinLimit, type PackEvidence } from '@/features/disputes/pack-pdf';

// The dispute evidence pack (migrations 0154, 3192, 5476; REQ-037, REQ-301): the evidence of public.server_dispute_evidence
// drawn as one PDF by features/disputes/pack-pdf.ts (a table of contents, then every evidence class: the signed agreements
// with their certificates, identity, card checks, invoice and payments, reports and photos, Tracker, charges, every call,
// text, chat and email, staff notes, the booking timeline and the website activity log, earlier rentals), kept under
// 4.5 MB. REQ-689: Stripe is gone, so nothing is staged at a processor: an Admin downloads the pack, uploads it in the
// Airwallex dashboard (a card dispute) or sends it where it goes, then presses Mark submitted.
const SR = { role: 'service_role' as const };


export async function buildDisputePack(packId: string): Promise<void> {
  const ev = (await rpc('server_dispute_evidence', { p_pack: packId }, SR)) as unknown as PackEvidence;
  const s = await storage();
  const { bytes, contents } = await renderWithinLimit(ev, { get: (bucket, path) => s.get(bucket as Bucket, path), charge: null, appUrl: env().NEXT_PUBLIC_APP_URL });
  const b = ev.booking;
  const sha = await sha256Hex(bytes);
  const key = `disputes/${b.id}/pack-${packId}.pdf`;
  await s.put('documents', key, bytes, 'application/pdf');
  await rpc('server_dispute_pack_built', { p_pack: packId, p: { path: key, sha256: sha, size: bytes.length, stripe_file_id: null, stage_error: null, contents } as unknown as Json }, SR);
}
