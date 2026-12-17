import 'server-only';
import { rpc } from '@/lib/db/repo';
import { marketingItem, studioItem, type MarketingStudioItem, type MarketingStudioRow, type StudioItem, type StudioItemRow } from '@/features/gemini-studio/studio';

// REQ-743: the Gemini studio's reads and writes (migration 5740). Every call names the Admin; the database checks it again.
const SR = { role: 'service_role' as const };

export async function studioList(adminId: string, limit = 60): Promise<StudioItem[]> {
  const r = (await rpc('server_studio_list', { p_admin: adminId, p_limit: limit }, SR)) as unknown as { items?: StudioItemRow[] } | null;
  return (r?.items ?? []).map(studioItem);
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
