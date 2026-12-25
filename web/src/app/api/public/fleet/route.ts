import { getFleet, siteUrl, photoUrl } from '@/lib/site';
import { fleetOut, refOf } from '@/features/fleet-api/map';

// REQ-1193: the public, read-only list of our cars for boook.ca and ajar.rent. The same data the website shows (the fleet
// read): no plate, VIN, owner or fleet number, no sample cars. `?ref=boook|ajar` tags each car address so a booking is
// credited to the site that sent it. Cached for 1 minute, so a new car or price reaches them within about 2 (REQ-1366); CORS open to read it from a browser.
export const revalidate = 60;

export async function GET(req: Request) {
  const ref = refOf(new URL(req.url).searchParams.get('ref'));
  const fleet = await getFleet().catch(() => []);
  const cars = fleetOut(fleet, siteUrl(), photoUrl, ref);
  return new Response(JSON.stringify({ v: 1, source: 'carmacars.ca', currency: 'CAD', count: cars.length, cars }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=30, s-maxage=60', 'access-control-allow-origin': '*', 'x-robots-tag': 'noindex' }
  });
}
