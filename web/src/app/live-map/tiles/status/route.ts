import { stat } from 'node:fs/promises';

// REQ-676: whether the server's own street tiles exist yet. Always 200 JSON, so the map asks here and never provokes a 404
// (a 404 is a console error on every portal page until the first tile build has run).
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(): Promise<Response> {
  let ready = false;
  try { ready = (await stat(`${process.env.LIVE_MAP_TILES_DIR ?? '/data/tiles'}/ontario.pmtiles`)).isFile(); } catch { /* not built yet */ }
  return Response.json({ ready }, { headers: { 'cache-control': 'no-store' } });
}
