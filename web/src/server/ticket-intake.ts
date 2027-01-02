import 'server-only';
import { rpc } from '@/lib/db/repo';
import { storage } from '@/integrations/storage';
import { visionModel } from '@/integrations/vision';
import { decodeImage, smallJpegDataUrl } from '@/features/licence/barcode';
import { NOTICE_MAX_BYTES, noticeFileKind, visionSave, type TollSave } from '@/features/tolls/read-file';
import { TOLL_PROMPT, TOLL_SCHEMA, TOLL_SYSTEM, normalizeTollVision, type VisionRead } from '@/features/tolls/vision-schema';
import { pdfScans, readNoticeText, type NoticeContext } from '@/server/notice-read';
import { loadSharp } from '@/server/sharp';
import { storeUpload, unstoreUploads } from '@/server/upload-store';

// REQ-1552 (8034): a parking ticket or camera notice that reached us (tickets@ by email, or the renter's photo at the return)
// is stored, then read by the notices job and saved as the Read a notice screen saves one. The database says who may send,
// keeps each file once, and its automatic confirm decides; what was not read well waits for Finance. Nothing read is logged.
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, { role: 'service_role' }) as Promise<unknown>;
type Take = { ok: boolean; reason?: string; added?: number; paths?: string[] };

export async function takeTicketFiles(o: ({ source: 'email'; from: string } | { source: 'return'; token: string }) & { files: Uint8Array[] }): Promise<Take> {
  const { files, ...who } = o;
  const may = (await call('server_ticket_intake_add', { p: who })) as Take;
  if (!may.ok) return { ok: false, reason: may.reason };
  const good = files.filter((f) => f.length <= NOTICE_MAX_BYTES && noticeFileKind(f, ''));
  if (!good.length) return { ok: false, reason: 'no_file' };
  const stored: Array<{ path: string; mime: string; sha256: string }> = [];
  let kept: string[] = [];
  try {
    // a storage that is down throws: the mail server sends the message again
    for (const f of good.slice(0, 10)) stored.push(await storeUpload(new Blob([f as BlobPart]), 'tolls'));
    const r = (await call('server_ticket_intake_add', { p: { ...who, files: stored } })) as Take;
    kept = r.paths ?? [];
    return { ok: r.ok, reason: r.reason, added: r.added };
  } finally {
    const extra = stored.map((s) => s.path).filter((p) => !kept.includes(p));
    if (extra.length) await unstoreUploads(extra);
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

/** The file read, or null: the model is busy or today's allowance is used, so it is tried again later. */
async function readFile(id: string, bytes: Uint8Array, ctx: NoticeContext, last: boolean): Promise<TollSave | null> {
  const kind = noticeFileKind(bytes, '');
  if (!kind) return visionSave([], { kind: 'fine', pages: 0, model: null, neurons: 0, problems: ['The file could not be opened'] });
  const text = await readNoticeText(bytes, kind, ctx);
  if (text) return text;
  const pages = kind.kind === 'pdf' ? await pdfScans(bytes, ctx.settings.max_pages || 40) : [bytes];
  const reads: VisionRead[] = []; const problems: string[] = [];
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
    const t0 = Date.now();
    const r = await (await visionModel()).read({ purpose: 'toll_read', imageDataUrl: image, system: TOLL_SYSTEM, prompt: TOLL_PROMPT, schema: TOLL_SCHEMA as unknown as Record<string, unknown>, maxOutputTokens: 2000 },
      [gate.model, gate.fallback_model ?? ''].filter(Boolean));
    const used = r.model ?? r.tried[r.tried.length - 1] ?? gate.model;
    await call('server_ticket_intake_vision', { p_id: id, p_call: { model: used, ok: r.ok, error: r.ok ? null : r.reason, neurons: r.usage?.neurons ?? 0, duration_ms: Date.now() - t0 } });
    if (!r.ok) {
      if (!last) return null;
      problems.push(`Page ${i + 1} was not read: ${r.message}`);
      continue;
    }
    model = used; neurons += r.usage.neurons;
    const v = normalizeTollVision(r.data, { page: i + 1, plates: ctx.plates, fallbackKind: 'fine' });
    problems.push(...v.problems.map((p) => `Page ${i + 1}: ${p}`));
    reads.push(v);
  }
  return visionSave(reads, { kind: 'fine', pages: pages.length, model, neurons, problems });
}

export async function runTicketIntake(ms = 120_000): Promise<{ read: number; duplicate: number; later: number }> {
  const out = { read: 0, duplicate: 0, later: 0 };
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const n = (await call('server_ticket_intake_next', {})) as { id: string; path: string; last: boolean; context: NoticeContext } | null;
    if (!n) break;
    let save: TollSave | null = null;
    try {
      const bytes = await (await storage()).get('documents', n.path);
      if (!bytes) throw new Error('not in storage');
      save = await readFile(n.id, bytes, n.context, n.last);
    } catch (e) {
      console.warn(`notices job: a file was not read (${e instanceof Error ? e.name : 'error'})`);
      if (n.last) save = { method: 'manual', kind: 'fine', problems: ['Not read by itself: type the lines beside the notice'], lines: [] };
    }
    if (!save) { out.later += 1; continue; }
    const r = (await call('server_ticket_intake_save', { p_id: n.id, p_save: save })) as { result: 'read' | 'duplicate' };
    out[r.result] += 1;
  }
  return out;
}
