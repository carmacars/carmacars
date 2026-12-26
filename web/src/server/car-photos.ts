import 'server-only';
import { rpc } from '@/lib/db/repo';
import { photoUrl } from '@/lib/photo';
import { fitPath, FIT_WIDTHS } from '@/lib/photo-fit';
import { getFleet } from '@/lib/site';
import type { Photo } from '@/lib/types';

type CarPhoto = { path: string; variants?: Array<{ width: number; path: string }> | null };

/** REQ-1425: the one picture of a car, the photo its card on the website shows (public_listing_row, a shared read), by
 *  vehicle id. "Photos coming soon" is no picture of the car. A car that is not on the website is not in it. */
export async function siteCovers(): Promise<Record<string, Photo>> {
  const fleet = await getFleet().catch(() => []);
  return Object.fromEntries(fleet.flatMap((c) => (c.cover && !c.cover.placeholder ? [[c.vehicle_id, c.cover] as const] : [])));
}
/** A read's cars, each `car` with its id, with the photo of the car's card on the website: a car with no photo of its own has the drawing
 *  its card shows, not a letter. The read's own photo stays for a car that is not on the website. */
export async function withCovers<T>(read: Promise<T>): Promise<T> {
  const [x, covers] = await Promise.all([read, siteCovers()]);
  const walk = (o: unknown): void => {
    if (!o || typeof o !== 'object') return;
    const c = o as { id?: unknown; photo?: unknown };
    const p = 'photo' in c && typeof c.id === 'string' ? covers[c.id] : undefined;
    if (p) c.photo = { path: p.path, variants: p.variants ?? null, alt: p.alt };
    else Object.values(o).forEach(walk);
  };
  walk(x);
  return x;
}
/** Its address at least `width` wide: the server's WebP copy, or the drawing as it is. */
const coverUrl = (p: Photo, width: number) => fitPath(p.path, FIT_WIDTHS.find((w) => w >= width) ?? 1800, p.alt) ?? photoUrl(p.path);

// The photo of each car in a page's rows, the website card's (REQ-1425). A car that is not on the website has its cover photo
// (migration 0450): the smallest size at least that wide, else the original. The rows' cars come from reads the person already
// passed; a car without an approved cover is left out and its row shows the make's letter (CarCell).
export async function carPhotos(rows: ReadonlyArray<object>, key = 'vehicle_id', width = 96): Promise<Record<string, string>> {
  const ids = [...new Set(rows.map((r) => (r as Record<string, unknown>)[key]).filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)))].slice(0, 500);
  if (!ids.length) return {};
  const covers = await siteCovers();
  const out: Record<string, string> = {};
  for (const id of ids) if (covers[id]) out[id] = coverUrl(covers[id], width);
  const rest = ids.filter((id) => !out[id]);
  if (!rest.length) return out;
  try {
    const m = (await rpc('server_row_car_photos', { p_vehicles: rest }, { role: 'service_role' })) as unknown as Record<string, CarPhoto>;
    for (const [id, p] of Object.entries(m ?? {})) {
      if (!p?.path) continue;
      const v = (p.variants ?? []).filter((x) => x?.path && x.width >= width).sort((a, b) => a.width - b.width)[0];
      out[id] = photoUrl(v?.path ?? p.path);
    }
  } catch { /* the rows show the make's letter */ }
  return out;
}
