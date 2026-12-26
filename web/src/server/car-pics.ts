import 'server-only';
import { rpc } from '@/lib/db/repo';
import { publicEnv } from '@/lib/public-env';
import { moverUrl } from '@/lib/movers';
import { photoUrl } from '@/lib/photo';
import { onePic } from '@/lib/car-pic';
import type { CarPic } from '@/features/phone/Phone';
import { carPhotos } from './car-photos';

type Cuts = Record<string, { path: string }>;
const SR = { role: 'service_role' } as const;
const cutsOf = (bookings: string[], vehicles: string[]) => rpc('server_widget_cars', { p_bookings: bookings, p_vehicles: vehicles }, SR)
  .then((x) => (x as unknown as { cars: Cuts }).cars).catch(() => ({}) as Cuts);
const pic = (cut: { path: string } | undefined, photo: string | undefined) => onePic(cut ? moverUrl(cut.path, publicEnv.appUrl, photoUrl) : null, photo ?? null, publicEnv.appUrl);
const kept = (list: Array<[string, CarPic | null]>) => Object.fromEntries(list.filter((x): x is [string, CarPic] => !!x[1]));

/** REQ-1323, REQ-1425: the picture the app's rows show for these cars: the photo of the car's card on the website, so a list never
 *  mixes cutouts with photos. The cars come from reads the person already passed; a car with none is left out and its row
 *  shows a line car. */
export async function carPics(rows: ReadonlyArray<object>, key = 'vehicle_id'): Promise<Record<string, CarPic>> {
  const ids = [...new Set(rows.map((r) => (r as Record<string, unknown>)[key]).filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)))].slice(0, 500);
  if (!ids.length) return {};
  const [cuts, photos] = await Promise.all([cutsOf([], ids), carPhotos(rows, key, 400)]);
  return kept(ids.map((id) => [id, pic(cuts[id], photos[id])]));
}

/** The same for bookings, by booking number (the car of each one: migration 7797). */
export async function bookingPics(numbers: ReadonlyArray<string | null | undefined>): Promise<Record<string, CarPic>> {
  const want = [...new Set(numbers.filter((n): n is string => !!n))].slice(0, 300);
  if (!want.length) return {};
  const [cuts, cars] = await Promise.all([cutsOf(want, []),
    rpc('server_booking_cars', { p_bookings: want }, SR).then((x) => (x ?? {}) as unknown as Record<string, string>).catch(() => ({}) as Record<string, string>)]);
  const photos = await carPhotos(Object.values(cars).map((vehicle_id) => ({ vehicle_id })), 'vehicle_id', 400);
  return kept(want.map((n) => [n, pic(cuts[n], photos[cars[n] ?? ''])]));
}
