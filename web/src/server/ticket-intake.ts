import 'server-only';
import { rpc } from '@/lib/db/repo';
import { storage } from '@/integrations/storage';
import { visionModel } from '@/integrations/vision';
import { decodeImage, smallJpegDataUrl } from '@/features/licence/barcode';
import { NOTICE_MAX_BYTES, noticeFileKind, readsAgree, visionSave, type TollSave } from '@/features/tolls/read-file';
import { TOLL_PROMPT, TOLL_SCHEMA, TOLL_SYSTEM, normalizeTollVision, type VisionRead } from '@/features/tolls/vision-schema';
import { pdfScans, readNoticeText, type NoticeContext } from '@/server/notice-read';
import { loadSharp } from '@/server/sharp';
import { storeUpload, unstoreUploads } from '@/server/upload-store';

// REQ-1552 (8034): a parking ticket or camera notice that reached us (tickets@ by email, or the renter's photo at the return)
// is stored, then read by the notices job and saved as the Read a notice screen saves one. The database says who may send,
// keeps each file once, and its automatic confirm decides; what was not read well waits for Finance. Nothing read is logged.
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, { role: 'service_role' }) as Promise<unknown>;
type Take = { ok: boolean; reason?: string; added?: number; paths?: string[] };

type Who = { source: 'email'; from: string } | { source: 'return'; token: string };
/** The switch and who may send, asked with no file. */
export const mayTakeTickets = (who: Who) => call('server_ticket_intake_add', { p: who }) as Promise<Take>;

export async function takeTicketFiles(o: Who & { files: Uint8Array[] }): Promise<Take> {
  const { files, ...who } = o;
  const may = await mayTakeTickets(who);
  if (!may.ok) return { ok: false, reason: may.reason };
  const good = files.filter((f) => f.length <= NOTICE_MAX_BYTES && (o.source === 'return' ? ['jpg', 'png'].includes(noticeFileKind(f, '')?.kind ?? '') : noticeFileKind(f, '')));
  if (!good.length) return { ok: false, reason: 'no_file' };
  const stored: Array<{ path: string; mime: string; sha256: string }> = [];
  let kept: string[] = []; let lost = false;
  try {
    // a storage that is down throws: the mail server sends the message again
    for (const f of good.slice(0, 10)) stored.push(await storeUpload(new Blob([f as BlobPart]), 'tolls'));
    // an answer that was lost may have been kept: its files stay
    const r = (await call('server_ticket_intake_add', { p: { ...who, files: stored } }).catch((e) => { lost = true; throw e; })) as Take;
    kept = r.paths ?? [];
    return { ok: r.ok, reason: r.reason, added: r.added };
  } finally {
    const extra = stored.map((s) => s.path).filter((p) => !kept.includes(p));
    if (extra.length && !lost) await unstoreUploads(extra);
  }
}

/** Upright and at most 1600 px, as the screen sends it. */
async function smallImage(bytes: Uint8Array): Promise<string | null> {
  const sharp = await loadSharp();
  if (sharp) {
    const jpg = await sharp(Buffer.from(bytes)).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer().catch(() => null);
    if (jpg) return `data:image/jpeg;base64,${jpg.toString('base64')}`;
  }
  const img = decodeImage(bytes);
  return img ? smallJpegDataUrl(img, 1600) : null;
}

/** A notice is one or two pages; a longer scan is a person's. */
const MAX_PAGES = 6;

/** The file read, or null: the model is busy or today's allowance is used, so it is tried again later. */
async function readFile(id: string, bytes: Uint8Array, ctx: NoticeContext, last: boolean): Promise<(TollSave & { agreed?: boolean }) | null> {
  const kind = noticeFileKind(bytes, '');
  if (!kind) return visionSave([], { kind: 'fine', pages: 0, model: null, neurons: 0, problems: ['The file could not be opened'] });
  const text = await readNoticeText(bytes, kind, ctx);
  if (text) return text;
  const scans = kind.kind === 'pdf' ? await pdfScans(bytes, MAX_PAGES + 1) : [bytes];
  const pages = scans.slice(0, MAX_PAGES);
  const reads: VisionRead[] = []; const problems: string[] = [];
  if (scans.length > MAX_PAGES) problems.push(`Only the first ${MAX_PAGES} pages were read`);
  let agreed = true;
  let model: string | null = null; let neurons = 0;
  for (const [i, page] of pages.entries()) {
    const image = page && await smallImage(page);
    if (!image) { problems.push(`Page ${i + 1} was not read: no picture on it could be opened`); continue; }
    const gate = (await call('server_ticket_intake_vision', { p_id: id })) as { allowed: boolean; enabled?: boolean; reason?: string; model: string; fallback_model: string | null };
    if (!gate.allowed) {
      if (gate.enabled && !last) return null;
      problems.push(`Page ${i + 1} was not read: ${gate.reason ?? 'the vision model is not available'}`);
      break;
    }
    const ask = async (models: string[]) => {
      const t0 = Date.now();
      const r = await (await visionModel()).read({ purpose: 'toll_read', imageDataUrl: image, system: TOLL_SYSTEM, prompt: TOLL_PROMPT, schema: TOLL_SCHEMA as unknown as Record<string, unknown>, maxOutputTokens: 2000 }, models);
      const used = r.model ?? r.tried[r.tried.length - 1] ?? models[0]!;
      await call('server_ticket_intake_vision', { p_id: id, p_call: { model: used, ok: r.ok, error: r.ok ? null : r.reason, neurons: r.usage?.neurons ?? 0, duration_ms: Date.now() - t0 } });
      return { r, used };
    };
    const both = [gate.model, gate.fallback_model ?? ''].filter(Boolean);
    const { r, used } = await ask(both);
    if (!r.ok) {
      if (!last) return null;
      problems.push(`Page ${i + 1} was not read: ${r.message}`);
      continue;
    }
    model = used; neurons += r.usage.neurons;
    const v = normalizeTollVision(r.data, { page: i + 1, plates: ctx.plates, fallbackKind: 'fine' });
    problems.push(...v.problems.map((p) => `Page ${i + 1}: ${p}`));
    reads.push(v);
    // the other model reads it too: a cheque goes only when both read the same (city_pay_checks), and a difference is a person's
    const other = both.find((m) => m !== used);
    const again = other && v.kind !== 'toll_invoice' && ((await call('server_ticket_intake_vision', { p_id: id })) as { allowed: boolean }).allowed ? (await ask([other])).r : null;
    if (!again?.ok || again.model === used) { agreed = false; continue; }
    neurons += again.usage.neurons;
    if (!readsAgree(v, normalizeTollVision(again.data, { page: i + 1, plates: ctx.plates, fallbackKind: 'fine' }))) { agreed = false; problems.push(`Page ${i + 1}: two readings of the number, plate, time, amount or due date do not agree`); }
  }
  return { ...visionSave(reads, { kind: 'fine', pages: pages.length, model, neurons, problems }), agreed: agreed && reads.length > 0 };
}

export async function runTicketIntake(ms = 120_000): Promise<{ read: number; duplicate: number; later: number }> {
  const out = { read: 0, duplicate: 0, later: 0 };
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const n = (await call('server_ticket_intake_next', {})) as { id: string; path: string; last: boolean; context: NoticeContext } | null;
    if (!n) break;
    let save: (TollSave & { agreed?: boolean }) | null = null;
    try {
      const bytes = await (await storage()).get('documents', n.path);
      if (!bytes) throw new Error('not in storage');
      save = await readFile(n.id, bytes, n.context, n.last);
    } catch (e) {
      console.warn(`notices job: a file was not read (${e instanceof Error ? e.name : 'error'})`);
      if (n.last) save = { method: 'manual', kind: 'fine', problems: ['Not read by itself: type the lines beside the notice'], lines: [] };
    }
    if (!save) { out.later += 1; continue; }
    try {
      const r = (await call('server_ticket_intake_save', { p_id: n.id, p_save: save })) as { result: 'read' | 'duplicate' };
      out[r.result] += 1;
    } catch (e) {
      // tried again in an hour; the database gives it to a person after the fourth time
      console.warn(`notices job: a read was not saved (${e instanceof Error ? e.name : 'error'})`);
      out.later += 1;
    }
  }
  return out;
}
