// REQ-1343: an address that does not exist shows the not-found page without scripts too. When a page calls notFound() before
// anything was sent (/xyz, /cars/xyz, /guides/xyz), Next.js answers 404 with an empty body for the browser to fill in
// (next/dist/server/app-render/app-render.js, getErrorRSCPayload), so a visitor whose scripts are slow or fail saw a white
// page. An address no route matches gets the finished page (app/not-found.tsx). The servers send that one instead of an empty
// one: the same page, for any address. Loaded by scripts/vps-server.mjs and scripts/serve.mjs as it is (types only).
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';

/** An address no route of the site matches. */
const NO_ROUTE = '/no-page/at/this/address';
const EMPTY = '<html id="__next_error__">';
const DRAWN = 'data-page="not-found"';
const KEEP_MS = 60_000;
let kept: { at: number; page: Promise<Buffer | null> } | null = null;

async function finishedPage(port: number): Promise<Buffer | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${NO_ROUTE}`, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(5000) });
    const b = Buffer.from(await r.arrayBuffer());
    if (r.status === 404 && !b.includes(EMPTY) && b.includes(DRAWN)) return b;
  } catch { /* the app's own answer is sent */ }
  kept = null;
  return null;
}

/** The body to send for the app's 404 page: its own, or the finished not-found page when its own is empty. Never rejects. */
export async function drawn404(r: IncomingMessage, port: number): Promise<Readable> {
  const chunks: Buffer[] = [];
  try { for await (const c of r) chunks.push(c as Buffer); } catch { /* what arrived is sent */ }
  const own = Buffer.concat(chunks);
  if (!own.includes(EMPTY)) return Readable.from([own]);
  if (!kept || Date.now() - kept.at > KEEP_MS) kept = { at: Date.now(), page: finishedPage(port) };
  return Readable.from([(await kept.page) ?? own]);
}
