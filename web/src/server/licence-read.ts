import 'server-only';
import { rpc } from '@/lib/db/repo';
import { sha256Hex } from '@/server/links';
import { readForPerson } from '@/integrations/vision';
import { LICENCE_PROMPT, LICENCE_SCHEMA, LICENCE_SYSTEM, fieldsFromModel, parseAamva, retakeMessage, type LicenceFields, type Quality, backQuality } from '@/features/licence/aamva';
import { decodeImage, readPdf417, smallJpegDataUrl } from '@/features/licence/barcode';
import { ocrRead } from '@/integrations/ocr';
import { ontarioLicenceFromOcr } from '@/features/ocr/read';

// The driver's licence reader (release 31, D2; migration 0602): every licence photo uploaded (the renter's verify page and
// booking request, an additional driver's own link, staff at the counter or in the field) is read here, on the server,
// once it is stored and registered. The back's PDF417 barcode first (barcode.ts, pure JavaScript), else the vision model
// within the day's AI allowance (purpose licence_read). The database records the read (staff only), fills the driver's
// empty licence fields, runs the checks, applies the Ontario rule for the main driver and, when an Admin turned it on,
// approves automatically. Nothing read is logged: an error is logged by its name only.
export type Side = 'licence_front' | 'licence_back';
export interface ReadOutcome { read: boolean; retake: string | null; primaryMoved: boolean }
const SR = { role: 'service_role' as const };
const NONE: ReadOutcome = { read: false, retake: null, primaryMoved: false };

type Who = { booking_id: string; driver_id: string } | { signer_id: string };

/** `again` (7734): the back was read before without its barcode. Only the barcode counts now; the earlier read stays otherwise. */
export async function readLicence(who: Who, side: string, bytes: Uint8Array, again = false): Promise<ReadOutcome> {
  if (side !== 'licence_front' && side !== 'licence_back') return NONE;
  try {
    const img = decodeImage(bytes);
    if (!img) return NONE;
    const sha256 = await sha256Hex(bytes);
    // no read, only what happened: a model that is down or out of allowance never uses up the photo's three tries (7734)
    const noRead = (error: string, more: Record<string, string | number | null> = {}) =>
      rpc('server_licence_read_record', { p: { ...who, side, source: 'none', quality: 'unreadable', error, call_only: true, sha256, ...more } }, SR).catch(() => undefined);
    let fields: LicenceFields | null = null;
    let source: 'barcode' | 'vision' = 'vision';
    let quality: Quality = 'unreadable';
    let model: string | null = null; let neurons = 0; let ms = 0; let error: string | null = null;
    if (side === 'licence_back') {
      const text = readPdf417(img);
      const f = text ? parseAamva(text) : null;
      if (f) { fields = f; source = 'barcode'; quality = 'ok'; }
      else if (again) { await noRead('no_barcode'); return NONE; }
    }
    // REQ-835: the server's OCR reads the front; it counts only when Ontario's number rule holds with the name and birth date
    // (the record's source column allows barcode, vision or none: it is kept as vision, the model column says ocr)
    if (!fields) {
      const o = await ocrRead(bytes);
      const f = o ? ontarioLicenceFromOcr(o.text) : null;
      if (f) { fields = f; quality = backQuality(side, 'front', 'ok'); model = 'ocr'; }   // the OCR rule reads a front
    }
    if (!fields) {
      const gate = (await rpc('server_licence_read_gate', {}, SR)) as unknown as { allowed: boolean; model?: string; fallback_model?: string | null };
      // image reads are switched off in Settings: staff read it themselves, as before
      if (!gate?.allowed || !gate.model) { await noRead('off'); return NONE; }
      const t0 = Date.now();
      const r = await readForPerson({ purpose: 'licence_read', imageDataUrl: smallJpegDataUrl(img), system: LICENCE_SYSTEM, prompt: LICENCE_PROMPT,
        schema: LICENCE_SCHEMA, maxOutputTokens: 300 }, [gate.model, gate.fallback_model ?? ''].filter(Boolean));
      ms = Date.now() - t0; model = r.model ?? r.tried[r.tried.length - 1] ?? gate.model; neurons = r.usage?.neurons ?? 0;
      if (!r.ok) {
        // the model did not answer: no read recorded beyond the call, and the renter is not asked to take it again
        await noRead(/allowance of today is used up/.test(r.message) ? 'allowance' : /refused the key/.test(r.message) ? 'unavailable' : r.reason, { model, neurons, duration_ms: ms });
        return NONE;
      }
      const m = fieldsFromModel(r.data);
      fields = m.fields; quality = backQuality(side, m.side, m.quality);
      if (m.side === 'back' && side === 'licence_front' && quality === 'ok') error = 'back uploaded as the front';
    }
    const res = (await rpc('server_licence_read_record', { p: { ...who, side, source, quality, model, neurons, duration_ms: ms, error, sha256, ...fields } }, SR)) as unknown as { primary?: string | null; tries?: number };
    // REQ-1475 (CC-10991): a photo is asked for again once; after that a person reads the one we have
    return { read: true, retake: quality !== 'not_licence' && (res?.tries ?? 1) > 1 ? null : retakeMessage(quality, side), primaryMoved: res?.primary === 'needed' };
  } catch (e) {
    console.error('licence read', e instanceof Error ? e.name : 'error');
    return NONE;
  }
}
