import { getMover } from '@/lib/site';

// REQ-845: the car cutout that drives across the pull to refresh, read once by the browser the first time the pull is on.
// Public art only (the same cutouts the home page shows). Rebuilt at most hourly.
export const revalidate = 3600;
export async function GET() {
  return Response.json({ mover: await getMover().catch(() => null) });
}
