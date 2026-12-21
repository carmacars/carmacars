import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { parseRange } from '@/features/live-map/range';

// REQ-676 (5680): the Live map's own street tiles: southern Ontario from OpenStreetMap as one PMTiles file, built on the company's
// server (infra/vps/bin/live-map-tiles) into a folder the site container mounts read only. PMTiles reads it with byte ranges, so
// this answers GET and HEAD with Range and an ETag (the reader notices a new file by it). No file: 404, and the map falls back to
// OpenFreeMap's tiles until the server has built it. Public data, so no sign-in; the Worker (no server disk) answers 404.
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const file = () => `${process.env.LIVE_MAP_TILES_DIR ?? '/data/tiles'}/ontario.pmtiles`;

async function serve(req: Request, head: boolean): Promise<Response> {
  let st;
  try { st = await stat(file()); } catch { return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } }); }
  if (!st.isFile()) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const etag = `"${st.size}-${Math.floor(st.mtimeMs)}"`;
  const h: Record<string, string> = { 'accept-ranges': 'bytes', 'content-type': 'application/octet-stream', etag, 'cache-control': 'public, max-age=3600' };
  const span = parseRange(req.headers.get('range'), st.size);
  if (span === 'bad') return new Response(null, { status: 416, headers: { ...h, 'content-range': `bytes */${st.size}` } });
  if (!span) {
    h['content-length'] = String(st.size);
    return new Response(head ? null : (Readable.toWeb(createReadStream(file())) as ReadableStream), { status: 200, headers: h });
  }
  h['content-length'] = String(span.end - span.start + 1);
  h['content-range'] = `bytes ${span.start}-${span.end}/${st.size}`;
  return new Response(head ? null : (Readable.toWeb(createReadStream(file(), { start: span.start, end: span.end })) as ReadableStream), { status: 206, headers: h });
}
export const GET = (req: Request) => serve(req, false);
export const HEAD = (req: Request) => serve(req, true);
