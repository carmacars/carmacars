import { isNetworkError } from '../../lib/client-error/network.ts';
import type { PutResult } from './put-progress.ts';

// REQ-1312: the one way a picked file reaches private storage (the licence, selfie and coverage uploads, a change of
// protection, an owner's and staff's documents). A renter met "The upload did not finish. Try again." on every try: one
// failed send was final, no reason was kept, and every new try failed the same way (storage refuses a request whose cookies
// pass 8 KB, while the site's own pages take them). Now: up to three tries, each with a new link; the last one goes
// through our own server, which writes to storage itself; the reason is said and logged.
// No browser import here: the tries and the words are unit tested (pickers.test.ts).

export type Reply<T> = { ok: true; data: T } | { ok: false; message: string; code?: string };
export interface UploadLink { url: string; headers: Record<string, string>; ticket: string }
export type SendWhy = 'offline' | 'network' | 'timeout' | 'refused' | 'answer';
export class SendError extends Error {
  why: SendWhy;
  constructor(why: SendWhy, message: string) { super(message); this.name = 'SendError'; this.why = why; }
}
/** The server's answer when the stored file is not there: worth a new try, unlike any other refusal. */
export const NOT_ARRIVED = 'not_arrived';
export const RELAY_PATH = '/api/uploads/relay';

/** What the person reads once every try failed. */
export function sendFailure(why: SendWhy): string {
  switch (why) {
    case 'offline': return 'Your phone is offline. We keep the photo here: connect to Wi-Fi or mobile data, then press Send again.';
    case 'timeout': return 'The connection is too slow to send the photo. We keep it here: move to Wi-Fi or a stronger signal, then press Send again.';
    case 'network': return 'The connection dropped while the photo was sending. We keep it here: press Send again.';
    default: return 'Our server did not accept the photo after three tries. We have been told. Press Send again, or call us and we will help.';
  }
}

export interface SendIo {
  put: (url: string, body: Blob, headers: Record<string, string>, onProgress: (pct: number) => void, method?: 'PUT' | 'POST') => Promise<PutResult>;
  online: () => boolean;
  wait: (ms: number) => Promise<void>;
  /** keeps the reason for us (the client error log) */
  report: (message: string, detail: string) => void;
}

const TRIES = 3;
const PAUSE = [600, 1800];

/** The file is stored: asks to record it. An answer lost on the way is asked for again with the same ticket (the server records
 *  one file once), never by sending the file again: that would leave two documents. Null when no answer came. */
async function confirmSent<C>(io: SendIo, confirm: (ticket: string) => Promise<Reply<C>>, ticket: string, tried: string[]): Promise<Reply<C> | null> {
  for (let n = 0; n < TRIES; n++) {
    if (n) await io.wait(PAUSE[n - 1]!);
    try { return await confirm(ticket); } catch (e) {
      if (!isNetworkError(e)) throw e;
      tried.push('no answer to the save');
    }
  }
  return null;
}

/** Sends the file and returns the link's data and the confirmation. Throws SendError with the sentence to show. */
export async function sendFileWith<L extends UploadLink, C>(io: SendIo, p: {
  body: Blob; link: () => Promise<Reply<L>>; confirm?: (ticket: string) => Promise<Reply<C>>; onProgress?: (pct: number) => void;
}): Promise<{ link: L; confirmed: C | null }> {
  const tried: string[] = [];
  let why: SendWhy = 'network';
  const size = `${Math.round(p.body.size / 1024)} KB`;
  for (let n = 0; n < TRIES; n++) {
    if (n) await io.wait(PAUSE[n - 1]!);
    if (!io.online()) { why = 'offline'; tried.push('offline'); continue; }
    p.onProgress?.(0);
    try {
      const l = await p.link();
      if (!l.ok) throw new SendError('answer', l.message);
      // storage said no: it will say no again, so the next try goes through our server at once
      const last: boolean = n === TRIES - 1 || why === 'refused';
      const put: PutResult = last
        ? await io.put(RELAY_PATH, p.body, { 'content-type': l.data.headers['content-type'] ?? 'application/octet-stream', 'x-upload-ticket': l.data.ticket }, p.onProgress ?? (() => undefined), 'POST')
        : await io.put(l.data.url, p.body, l.data.headers, p.onProgress ?? (() => undefined));
      if (!put.ok) { why = put.why; tried.push(`${last ? 'our server' : 'storage'} ${put.status || put.why}`); continue; }
      let c: Reply<C> | null = null;
      if (p.confirm) {
        c = await confirmSent(io, p.confirm, l.data.ticket, tried);
        if (!c) { why = io.online() ? 'network' : 'offline'; break; }
      }
      if (c && !c.ok) {
        if (c.code !== NOT_ARRIVED) throw new SendError('answer', c.message);
        why = 'refused'; tried.push('not in storage'); continue;
      }
      // "Load failed": the error log files it with the network errors, so a try that worked raises no To do (app.client_error_kind)
      if (tried.length) io.report(`upload recovered: Load failed; ${tried.join(', ')}`, size);
      return { link: l.data, confirmed: c && c.ok ? c.data : null };
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      why = 'network'; tried.push('no answer');
    }
  }
  // offline is the phone's own state, not a fault of ours to log
  if (why !== 'offline') io.report(`upload failed: ${tried.join(', ')}`, size);
  throw new SendError(why, sendFailure(why));
}
