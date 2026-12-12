import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { embedMeta } from '@/features/photos-meta/image-meta';
import { metaFor, type FileFacts } from '@/features/photos-meta/build-meta';

// REQ (photo metadata): the facts of one stored file, and the backfill that stamps every file already stored (and every file
// written before its row existed). A file is stamped once (photo_meta_done); stamping again gives the same bytes, so a rerun
// is safe. Called by the listing worker's door a few files a run, so the existing photos and cutouts are done in the first
// hours after deploy and every later file within minutes.
const SR = { role: 'service_role' as const };

export async function fileFacts(path: string): Promise<FileFacts | null> {
  const j = (await rpc('photo_file_meta', { p_path: path }, SR)) as Json;
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const o = j as Record<string, Json | undefined>;
  const n = (v: Json | undefined) => (typeof v === 'number' ? v : null);
  const t = (v: Json | undefined) => (typeof v === 'string' ? v : null);
  return { year: n(o.year), make: t(o.make) ?? '', model: t(o.model) ?? '', trim: t(o.trim), colour: t(o.colour),
    kind: (t(o.kind) as FileFacts['kind']) ?? 'file', label: t(o.label), shot: t(o.shot), position: n(o.position), total: n(o.total), width: n(o.width), path };
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export interface MetaRun { stamped: number; skipped: number; failed: number; errors: string[] }

export async function runPhotoMetaNow({ max = 25, deadlineMs = 15_000 }: { max?: number; deadlineMs?: number } = {}): Promise<MetaRun> {
  const out: MetaRun = { stamped: 0, skipped: 0, failed: 0, errors: [] };
  const due = ((await rpc('photo_meta_due', { p_limit: max }, SR)) ?? []) as unknown as string[];
  if (!due.length) return out;
  const s = await storage();
  const end = Date.now() + deadlineMs;
  const done: string[] = [];
  for (const path of due) {
    if (Date.now() > end) break;
    const type = TYPES[path.split('.').pop()?.toLowerCase() ?? ''];
    try {
      const facts = type ? await fileFacts(path) : null;
      if (!type || !facts) { out.skipped++; done.push(path); continue; }
      const bytes = await s.get('vehicle-public' as Bucket, path);
      if (!bytes) { out.skipped++; done.push(path); continue; }
      const next = embedMeta(bytes, type, metaFor(facts));
      // put() looks the facts up again and stamps the same block: the result is the same bytes
      if (next !== bytes) await s.put('vehicle-public', path, next, type);
      out.stamped++; done.push(path);
    } catch (e) { out.failed++; out.errors.push(`${path}: ${e instanceof Error ? e.message.slice(0, 120) : 'failed'}`); }
  }
  if (done.length) await rpc('photo_meta_mark', { p_paths: done }, SR);
  return out;
}
