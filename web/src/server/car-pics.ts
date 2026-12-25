import 'server-only';
import { rpc } from '@/lib/db/repo';
import { publicEnv } from '@/lib/public-env';
import { moverUrl } from '@/lib/movers';
import { photoUrl } from '@/lib/photo';
import type { CarPic } from '@/features/phone/Phone';
import { carPhotos } from './car-photos';

type Cut = { path: string };

/** REQ-1323: the pictures the app's rows show for these cars: the side cutout (7632, as the widgets) and the first photo. The
 *  cars come from reads the person already passed; a car with neither is left out and its row shows a line car. */
export async function carPics(rows: ReadonlyArray<object>, key = 'vehicle_id'): Promise<Record<string, CarPic>> {
  const ids = [...new Set(rows.map((r) => (r as Record<string, unknown>)[key]).filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)))].slice(0, 500);
  if (!ids.length) return {};
  const [cuts, photos] = await Promise.all([
    rpc('server_widget_cars', { p_bookings: [], p_vehicles: ids }, { role: 'service_role' }).then((x) => (x as unknown as { cars: Record<string, Cut> }).cars).catch(() => ({}) as Record<string, Cut>),
    carPhotos(rows, key, 400)]);
  return Object.fromEntries(ids.filter((id) => cuts[id] || photos[id]).map((id) => [id, { cut: cuts[id] ? moverUrl(cuts[id].path, publicEnv.appUrl, photoUrl) : null, photo: photos[id] ?? null }]));
}

/** The same for bookings, by booking number: the cutout of each one's car (migration 7632). */
export async function bookingPics(numbers: ReadonlyArray<string | null | undefined>): Promise<Record<string, CarPic>> {
  const want = [...new Set(numbers.filter((n): n is string => !!n))].slice(0, 300);
  if (!want.length) return {};
  const got = await rpc('server_widget_cars', { p_bookings: want, p_vehicles: [] }, { role: 'service_role' }).then((x) => (x as unknown as { cars: Record<string, Cut> }).cars).catch(() => ({}) as Record<string, Cut>);
  return Object.fromEntries(Object.entries(got).map(([k, c]) => [k, { cut: moverUrl(c.path, publicEnv.appUrl, photoUrl), photo: null }]));
}
