import 'server-only';
import { door } from '@/server/door';
import { carChosen, carPasses, readCarChoice, type CarFacts } from '@/features/car-picker/model';

/** REQ-1356: a list read with a row limit asks the database for the cars the filter leaves (`eq: { ...(await carScope(...)) }`), so
 *  the filter looks through every record and not only the newest few hundred. Empty while no car filter is chosen. For a
 *  table whose rows name their car (vehicle_id). */
export async function carScope(userId: string, sp: Record<string, string | undefined>): Promise<{ vehicle_id?: string[] }> {
  const choice = readCarChoice((n) => sp[n]);
  if (!carChosen(choice)) return {};
  const cars = await door<CarFacts[] | null>(userId, 'ops_read', 'car_index', {}).catch(() => null);
  return cars ? { vehicle_id: ['00000000-0000-0000-0000-000000000000', ...cars.filter((c) => carPasses(c, choice)).map((c) => c.id)] } : {};
}
