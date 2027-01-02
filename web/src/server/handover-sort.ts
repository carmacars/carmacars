import 'server-only';
import { rpc } from '@/lib/db/repo';
import { storage, type Bucket } from '@/integrations/storage';
import { visionModel } from '@/integrations/vision';
import { heldBack } from '@/integrations/ai/chain';
import { chainDeps } from '@/integrations/ai/links';
import { decodeImage, shrink, smallJpegDataUrl } from '@/features/licence/barcode';
import { DAMAGE_PROMPT, DAMAGE_SYSTEM, SORT_PROMPT, SORT_SYSTEM, parseDamage, sortEach } from '@/features/handover/compare';

// REQ-1371: check-in and check-out photos are filed under their angle after they arrive (run behind the person, never in
// their way), and two photos of one angle can be asked about new damage. With the AI off or out of allowance the photos
// stay under Other, where staff move them by hand. What is left is tried again by sortLeft, from the five-minute tick (8039).
const SR = { role: 'service_role' as const, skipViewAs: true };
interface Unsorted { model: string | null; fallback_model: string | null; photos: Array<{ bucket: string; path: string }> }
const unsorted = async (booking: string) => (await rpc('server_handover_unsorted' as never, { p_booking: booking } as never, SR)) as unknown as Unsorted;
const small = async (bucket: string, path: string) => {
  const bytes = await (await storage()).get(bucket as Bucket, path);
  return bytes ? decodeImage(new Uint8Array(bytes)) : null;
};
const busy = new Set<string>();
const take = async () => (await rpc('server_handover_ai_take' as never, {} as never, SR)) as unknown as boolean;

async function sortAll(u: Unsorted | null): Promise<number> {
  const model = u?.model;
  if (!u || !model) return 0;
  const vision = await visionModel();
  return sortEach(u.photos, {
    open: (p) => small(p.bucket, p.path),
    // REQ-931: with today's or the month's AI used the photos wait: nothing is asked, counted or recorded as refused
    take: async () => !(await heldBack('handover_sort', chainDeps(), false)) && take(),
    tried: (p) => rpc('server_handover_try' as never, { p_path: p.path } as never, SR),
    ask: (img) => vision.read({ purpose: 'handover_sort', imageDataUrl: smallJpegDataUrl(img, 640), system: SORT_SYSTEM, prompt: SORT_PROMPT, maxOutputTokens: 40 }, [model, u.fallback_model ?? ''].filter(Boolean)),
    file: (p, angle) => rpc('server_handover_angle' as never, { p_path: p.path, p_angle: angle } as never, SR)
  });
}
const failed = (e: unknown) => { console.error('handover sort', e instanceof Error ? e.name : 'error'); return 0; };

export async function sortHandover(booking: string): Promise<void> {
  if (busy.has(booking)) return;
  busy.add(booking);
  try { await sortAll(await unsorted(booking)); } catch (e) { failed(e); } finally { busy.delete(booking); }
}

/** The photos of the last two weeks that no run has sorted, a few at a time. */
export async function sortLeft(limit = 8): Promise<number> {
  try { return await sortAll((await rpc('server_handover_sort_left' as never, { p_limit: limit } as never, SR)) as unknown as Unsorted); } catch (e) { return failed(e); }
}

/** Damage that may be new between two photos of one angle: a suggestion for a person, never recorded or charged. */
export async function newDamage(booking: string, before: { bucket: string; path: string }, after: { bucket: string; path: string }): Promise<{ ok: true; found: string[] } | { ok: false }> {
  const u = await unsorted(booking);
  const a = await small(before.bucket, before.path); const b = await small(after.bucket, after.path);
  if (!u?.model || !a || !b || !(await take())) return { ok: false };
  const l = shrink(a, 640); const r = shrink(b, 640);
  const width = l.width + r.width; const height = Math.max(l.height, r.height);
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const [img, dx] of [[l, 0], [r, l.width]] as const) for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), (y * width + dx) * 4);
  const out = await (await visionModel()).read({ purpose: 'handover_sort', imageDataUrl: smallJpegDataUrl({ width, height, data }, 1280), system: DAMAGE_SYSTEM, prompt: DAMAGE_PROMPT, maxOutputTokens: 300 },
    [u.model, u.fallback_model ?? ''].filter(Boolean));
  return out.ok ? { ok: true, found: parseDamage(out.data) } : { ok: false };
}
