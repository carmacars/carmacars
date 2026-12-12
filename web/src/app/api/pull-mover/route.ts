import { getMovers } from '@/lib/site';

// REQ-845, REQ-1002: the car cutouts that drive across the pull to refresh (a different one on each pull), read once by
// the browser the first time the pull is on. Public art only (the same cutouts the home page shows). Rebuilt at most hourly.
export const revalidate = 3600;
export async function GET() {
  const movers = await getMovers().catch(() => []);
  return Response.json({ mover: movers[0] ?? null, movers });
}
