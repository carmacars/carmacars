import { realUser } from '@/server/portal/data';
import { door } from '@/server/door';
import { allCarsBlocks, allCarsCsv, carBlocks, carCsv, monthOf, type AllCars, type CarMonth } from '@/features/car-earnings/model';
import { csvFile, pdfFile } from '@/features/car-earnings/files';
import { torontoToday } from '@/lib/nav/range';

// Car earnings as CSV or PDF (REQ-974, migration 6576), for Admin and Finance (the database checks who):
// GET ?month=YYYY-MM&format=csv|pdf[&car=<vehicle>][&va=finance] every car for the month, or one car's month line by line.
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOOTER = 'CarmaCars. Car earnings: before HST; a booking counts in the month it ends.';

export async function GET(req: Request) {
  const user = await realUser();
  if (!user) return new Response('Not found', { status: 404 });
  const u = new URL(req.url);
  const month = monthOf(u.searchParams.get('month') ?? undefined, torontoToday());
  const car = u.searchParams.get('car');
  const pdf = u.searchParams.get('format') === 'pdf';
  // a staff member's function (Finance), checked again by the database
  const va = u.searchParams.get('va');
  const fn = va && /^[a-z_]{2,30}$/.test(va) ? { _va: va } : {};
  if (car && !UUID.test(car)) return new Response('Not found', { status: 404 });
  try {
    if (car) {
      const x = await door<CarMonth>(user.id, 'ops_read', 'car_earnings', { month, vehicle: car, ...fn });
      const name = `carmacars-earnings-${(x.car.plate ?? x.car.fleet_number ?? 'car').toLowerCase().replace(/[^a-z0-9]+/g, '')}-${month}`;
      return pdf ? pdfFile(carBlocks(x), `Earnings ${x.car.name} ${month}`, name, FOOTER) : csvFile(carCsv(x), name);
    }
    const x = await door<AllCars>(user.id, 'ops_read', 'car_earnings', { month, ...fn });
    return pdf ? pdfFile(allCarsBlocks(x), `Earnings by car ${month}`, `carmacars-earnings-all-cars-${month}`, FOOTER) : csvFile(allCarsCsv(x), `carmacars-earnings-all-cars-${month}`);
  } catch { return new Response('Not found', { status: 404 }); }
}
