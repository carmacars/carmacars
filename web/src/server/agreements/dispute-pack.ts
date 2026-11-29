import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { env } from '@/lib/env';
import { storage, type Bucket } from '@/integrations/storage';
import { sha256Hex } from '@/server/links';
import { stamp } from '@/features/signing/certificate';
import { renderWithinLimit, type PackEvidence, type StripeCharge } from '@/features/disputes/pack-pdf';

// The dispute evidence pack (migrations 0154, 3192, 5476; REQ-037, REQ-301): the evidence of public.server_dispute_evidence
// drawn as one PDF by features/disputes/pack-pdf.ts (a table of contents, then every evidence class: the signed agreements
// with their certificates, identity, card checks, invoice and payments, reports and photos, Tracker, charges, every call,
// text, chat and email, staff notes, the booking timeline and the website activity log, earlier rentals), kept under
// Stripe's 4.5 MB. With Stripe connected the file is uploaded and staged as the dispute's evidence (not submitted): an
// Admin checks it and presses Submit to Stripe. The non-card packs (e-Transfer or cash, insurer billing, a small claims
// bundle) are never staged in Stripe.
const SR = { role: 'service_role' as const };


async function stripe(path: string, init?: RequestInit & { form?: Record<string, string> }): Promise<Record<string, unknown>> {
  const key = env().STRIPE_SECRET_KEY;
  if (!key) throw new Error('Stripe is not connected');
  const body = init?.form ? new URLSearchParams(init.form).toString() : init?.body;
  const r = await fetch(`https://api.stripe.com/v1${path}`, { method: init?.method ?? (init?.form ? 'POST' : 'GET'), body, headers: { authorization: `Bearer ${key}`, ...(init?.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) } });
  const j = (await r.json()) as Record<string, unknown>;
  if (!r.ok) throw new Error(String((j.error as { message?: string } | undefined)?.message ?? `Stripe ${r.status}`));
  return j;
}
const stripeOn = () => env().PAYMENTS_PROVIDER === 'stripe' && !!env().STRIPE_SECRET_KEY;

async function chargeFacts(chargeId: string | null | undefined): Promise<StripeCharge | null> {
  if (!chargeId || !stripeOn()) return null;
  try {
    const c = await stripe(`/charges/${encodeURIComponent(chargeId)}`);
    const card = ((c.payment_method_details as Record<string, unknown> | undefined)?.card ?? {}) as Record<string, unknown>;
    const checks = (card.checks ?? {}) as Record<string, string | null>;
    return { brand: card.brand as string, last4: card.last4 as string, funding: card.funding as string, country: card.country as string, cvc: checks.cvc_check, line1: checks.address_line1_check,
      postal: checks.address_postal_code_check, three_ds: ((card.three_d_secure as Record<string, string> | undefined)?.result) ?? null, risk: ((c.outcome as Record<string, string> | undefined)?.risk_level) ?? null,
      billing_name: ((c.billing_details as Record<string, string> | undefined)?.name) ?? null, network_tx: (card.network_transaction_id as string) ?? null,
      wallet: ((card.wallet as Record<string, string> | null | undefined)?.type) ?? null, created: c.created as number };
  } catch (e) { console.error('dispute pack: the charge', e instanceof Error ? e.message : e); return null; }
}

export async function buildDisputePack(packId: string): Promise<void> {
  const ev = (await rpc('server_dispute_evidence', { p_pack: packId }, SR)) as unknown as PackEvidence;
  const s = await storage();
  const charge = await chargeFacts(ev.card_charge ?? ev.dispute?.charge_id);
  const { bytes, contents, letter, signers } = await renderWithinLimit(ev, { get: (bucket, path) => s.get(bucket as Bucket, path), charge, appUrl: env().NEXT_PUBLIC_APP_URL });
  const b = ev.booking; const r = ev.renter; const variant = ev.variant ?? 'card';
  const renter = (ev.agreements ?? []).flatMap((a) => a.signers).find((g) => g.role === 'renter');
  const sha = await sha256Hex(bytes);
  const key = `disputes/${b.id}/pack-${packId}.pdf`;
  await s.put('documents', key, bytes, 'application/pdf');
  // staged in Stripe (not submitted): the file and the text fields a reviewer reads
  let fileId: string | null = null; let stageError: string | null = null;
  if (stripeOn() && ev.pack.stripe_dispute_ref && variant === 'card') {
    try {
      const form = new FormData();
      form.set('purpose', 'dispute_evidence');
      form.set('file', new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }), `dispute-evidence-${b.booking_number}.pdf`);
      const up = await fetch('https://files.stripe.com/v1/files', { method: 'POST', body: form, headers: { authorization: `Bearer ${env().STRIPE_SECRET_KEY}` } });
      const uj = (await up.json()) as { id?: string; error?: { message?: string } };
      if (!up.ok || !uj.id) throw new Error(uj.error?.message ?? `Stripe files ${up.status}`);
      fileId = uj.id;
      const signing = signers.length ? signers.map((g) => `${g.signer_name}: ${g.otp_verified_at ? `code confirmed ${stamp(g.otp_verified_at)} (${g.otp_channel})` : 'no one-time code (not asked)'}, signed ${stamp(g.signed_at)}, IP ${g.ip_address ?? 'not recorded'}, ${g.user_agent ?? ''}`)
        : renter ? [`${renter.name}: signed ${stamp(renter.signed_at)} (${renter.method === 'drawn' && renter.drawing ? 'drawn signature' : renter.method === 'click' ? 'accepted by click' : renter.method}), IP ${renter.ip_address ?? 'not recorded'}, ${renter.user_agent ?? 'device not recorded'}`] : [];
      const visits = (ev.activity?.sessions ?? []).map((x) => `Website visit ${stamp(x.started_at)}: ${[x.city, x.region, x.country].filter(Boolean).join(', ') || 'place not recorded'}, ${x.device ?? 'device not recorded'}, ${x.page_views ?? 0} page(s)`);
      const log = [...signing, ...visits].join('\n');
      await stripe(`/disputes/${encodeURIComponent(ev.pack.stripe_dispute_ref)}`, { form: {
        'evidence[service_documentation]': fileId, 'evidence[customer_signature]': fileId, 'evidence[customer_name]': r.legal_name, 'evidence[customer_email_address]': r.email ?? '',
        'evidence[billing_address]': r.address ?? '', 'evidence[service_date]': (b.handed_over_at ?? b.pickup_at).slice(0, 10),
        'evidence[product_description]': `Car rental, ${b.vehicle ? `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model} (plate ${b.vehicle.plate ?? ''})` : ''}, ${b.pickup_at.slice(0, 10)} to ${b.return_at.slice(0, 10)}, under signed rental agreement ${b.agreement_number ?? ''}.`,
        'evidence[access_activity_log]': log.slice(0, 20000), 'evidence[uncategorized_text]': letter.paragraphs.join('\n').slice(0, 20000),
        ...letter.stripe, submit: 'false' } });
    } catch (e) { stageError = e instanceof Error ? e.message : String(e); console.error('dispute pack: staging', stageError); }
  }
  await rpc('server_dispute_pack_built', { p_pack: packId, p: { path: key, sha256: sha, size: bytes.length, stripe_file_id: fileId, stage_error: stageError, contents } as unknown as Json }, SR);
}

/** An Admin submits the staged evidence to Stripe. */
export async function submitDisputePack(packId: string, by: string): Promise<void> {
  const k = (await rpc('server_dispute_pack', { p_pack: packId }, SR)) as unknown as { status: string; stripe_dispute_ref: string | null; stripe_file_id: string | null } | null;
  if (!k) throw new Error('Not found');
  if (k.status === 'submitted') return;
  if (!stripeOn()) throw new Error('Stripe is not connected here: download the pack and upload it in Stripe\'s dashboard.');
  if (!k.stripe_dispute_ref || !k.stripe_file_id) throw new Error('The pack is not staged in Stripe yet: build it again.');
  try {
    await stripe(`/disputes/${encodeURIComponent(k.stripe_dispute_ref)}`, { form: { submit: 'true' } });
    await rpc('server_dispute_pack_submitted', { p_pack: packId, p_by: by }, SR);
  } catch (e) {
    await rpc('server_dispute_pack_submitted', { p_pack: packId, p_by: by, p_error: e instanceof Error ? e.message : String(e) }, SR).catch(() => undefined);
    throw e;
  }
}
