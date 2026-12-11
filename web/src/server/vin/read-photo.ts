import 'server-only';
import { rpc } from '@/lib/db/repo';
import { ocrRead } from '@/integrations/ocr';
import { vinFromOcr } from '@/features/ocr/read';
import { visionModel } from '@/integrations/vision';
import { VIN_PROMPT, VIN_SYSTEM, vinsFromModel, type VinRead } from '@/features/vin/vin-read';
import { clientIp } from '@/lib/security/client-ip';
import { env } from '@/lib/env';

// A photo of a VIN read on the server (release 28, migration 0560): the one reader of the website's /api/vin/read and the
// app's vin.read (REQ-844, src/ui/vin-scan.tsx). The database decides whether this person or this visitor may ask now
// (staff by the day's AI allowance; a signed-in person and a visitor each within a daily count; visitors together within a
// daily total) and which model. The server's OCR first; a VIN counts only when its check digit adds up, else the vision
// model reads the photo. The call is recorded with its neurons, never the VIN; the photo is not kept.
const SR = { role: 'service_role' as const };
export const VIN_PHOTO_MAX = 4_500_000;
export const VIN_PHOTO_RE = /^data:image\/(jpeg|png);base64,/;
export type VinPhotoAnswer = { ok: true; vins: VinRead[] } | { ok: false; reason: string; message: string };

/** A visitor is counted by a hash of the address and the day (never the address itself). */
export async function vinClientKey(header: (name: string) => string | null): Promise<string> {
  const ip = clientIp(header, env().APP_ENV !== 'local') ?? 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`vin-read|${day}|${ip}`));
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reads the VIN in a JPEG or PNG data URL (checked by the caller against VIN_PHOTO_RE and VIN_PHOTO_MAX). */
export async function readVinPhoto(image: string, userId: string | null, client: string): Promise<VinPhotoAnswer> {
  const gate = (await rpc('server_vin_read_gate', { p_by: userId ?? undefined, p_client: client }, SR)) as unknown as { allowed: boolean; reason?: string; model: string; fallback_model: string | null };
  if (!gate?.allowed) return { ok: false, reason: 'off', message: gate?.reason ?? 'Reading a VIN photo is not available now. Type the VIN.' };
  const o = await ocrRead(image, { psm: 6, whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -' });
  const coded = o ? vinFromOcr(o.text) : null;
  if (coded) {
    await rpc('server_vin_read_record', { p_by: userId ?? undefined, p_client: client, p: { model: 'ocr', ok: true, error: null, neurons: 0, duration_ms: 0, check_ok: true, corrected: null } }, SR).catch(() => undefined);
    return { ok: true, vins: [coded] };
  }
  const t0 = Date.now();
  const r = await (await visionModel()).read({ purpose: 'vin_read', imageDataUrl: image, system: VIN_SYSTEM, prompt: VIN_PROMPT,
    schema: { type: 'object', properties: { vin: { type: 'string' }, other: { type: 'array', items: { type: 'string' } } } }, maxOutputTokens: 120 },
  [gate.model, gate.fallback_model ?? ''].filter(Boolean));
  const vins = r.ok ? vinsFromModel(r.data) : [];
  await rpc('server_vin_read_record', { p_by: userId ?? undefined, p_client: client, p: { model: r.model ?? r.tried[r.tried.length - 1] ?? gate.model, ok: r.ok && vins.length > 0,
    error: r.ok ? (vins.length ? null : 'no VIN in the answer') : `${r.reason}: ${r.message}`, neurons: r.usage?.neurons ?? 0, duration_ms: Date.now() - t0,
    check_ok: vins[0]?.checkOk ?? null, corrected: vins[0]?.corrected ?? null } }, SR).catch(() => undefined);
  if (!vins.length) return { ok: false, reason: r.ok ? 'no_vin' : r.reason, message: 'No VIN could be read from this photo. Try a sharper photo, closer and in good light, or type it.' };
  return { ok: true, vins: vins.slice(0, 3) };
}
