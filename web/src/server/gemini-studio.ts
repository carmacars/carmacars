import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { marketingItem, readableRow, rowSources, sourceKey, studioItem, type MarketingStudioItem, type MarketingStudioRow, type StudioItem, type StudioItemRow } from '@/features/gemini-studio/studio';

// REQ-743: the Gemini studio's reads and writes (migration 5740). Every call names the Admin; the database checks it again.
const SR = { role: 'service_role' as const };

type StudioPick = { vehicle?: string; offset?: number };
async function studioRows(adminId: string, limit: number, pick: StudioPick): Promise<{ rows: StudioItemRow[]; total: number }> {
  const r = (await rpc('server_studio_list', { p_admin: adminId, p_limit: limit, p_vehicle: pick.vehicle, p_offset: pick.offset ?? 0 }, SR)) as unknown as { items?: StudioItemRow[]; total?: number } | null;
  return { rows: r?.items ?? [], total: r?.total ?? 0 };
}
/** REQ-1150 (7171): the files of the views are checked in storage first. A missing one is marked dead (server_studio_dead), and
 *  the list is read again, so the next readable photo of that angle takes its place; a check that fails is not a dead file. */
/** One car's views with `vehicle`, or the views from `offset` on; `total` says how many wait. */
export async function studioList(adminId: string, limit = 60, pick: StudioPick = {}): Promise<{ views: StudioItem[]; total: number }> {
  let { rows, total } = await studioRows(adminId, limit, pick);
  const seen = new Set<string>();
  const dead = new Set<string>();
  const s = await storage();
  for (let round = 0; round < 3; round++) {
    const fresh = rowSources(rows).filter((x) => !seen.has(sourceKey(x.bucket, x.path)));
    if (!fresh.length) break;
    const found: Array<{ bucket: string; path: string }> = [];
    for (let i = 0; i < fresh.length; i += 8) {
      await Promise.all(fresh.slice(i, i + 8).map(async (x) => {
        seen.add(sourceKey(x.bucket, x.path));
        if (!(await s.exists(x.bucket as Bucket, x.path).catch(() => true))) { found.push(x); dead.add(sourceKey(x.bucket, x.path)); }
      }));
    }
    if (!found.length) break;
    await rpc('server_studio_dead' as never, { p_admin: adminId, p_sources: found as unknown as Json } as never, SR);
    ({ rows, total } = await studioRows(adminId, limit, pick));
  }
  return { views: rows.map((r) => studioItem(readableRow(r, dead))), total };
}
/** REQ-1150: a source the studio page could not load is marked dead, so it is not offered again. */
export async function studioDead(adminId: string, bucket: string, path: string): Promise<void> {
  await rpc('server_studio_dead' as never, { p_admin: adminId, p_sources: [{ bucket, path }] as unknown as Json } as never, SR);
}
export async function studioFill(adminId: string, cars: number): Promise<{ cars: number; queued: number }> {
  return (await rpc('server_studio_fill', { p_admin: adminId, p_cars: cars }, SR)) as unknown as { cars: number; queued: number };
}
export async function studioReady(adminId: string, photoId: string, dry: boolean): Promise<{ ok: boolean; vehicle_id?: string; message?: string }> {
  return (await rpc('server_studio_ready', { p_admin: adminId, p_photo: photoId, p_dry: dry }, SR)) as unknown as { ok: boolean; vehicle_id?: string; message?: string };
}

// 5741: the Marketplace and social copies waiting for the studio, and the paste of one
export async function studioMarketingList(adminId: string, limit = 60): Promise<MarketingStudioItem[]> {
  const r = (await rpc('server_studio_marketing_list', { p_admin: adminId, p_limit: limit }, SR)) as unknown as { items?: MarketingStudioRow[] } | null;
  return (r?.items ?? []).map(marketingItem).filter((x): x is MarketingStudioItem => !!x);
}
export async function studioMarketingReady(adminId: string, copyId: string, dry: boolean): Promise<{ ok: boolean; vehicle_id?: string; message?: string }> {
  return (await rpc('server_studio_marketing_ready', { p_admin: adminId, p_copy: copyId, p_dry: dry }, SR)) as unknown as { ok: boolean; vehicle_id?: string; message?: string };
}
