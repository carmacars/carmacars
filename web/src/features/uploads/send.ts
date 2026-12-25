'use client';
import { reportClientError } from '@/lib/client-error/report';
import { reloadIfStale } from '@/lib/client-error/recover';
import { putFile } from './put-progress';
import { sendFileWith, type Reply, type UploadLink } from './send-file';

/** Waits, and up to 20 s more while the phone has no connection (a lift, a tunnel): it sends as soon as it is back. */
const wait = async (ms: number) => {
  await new Promise((r) => setTimeout(r, ms));
  if (navigator.onLine !== false) return;
  await new Promise<void>((r) => {
    const t = setTimeout(done, 20_000);
    function done() { clearTimeout(t); window.removeEventListener('online', done); r(); }
    window.addEventListener('online', done);
  });
};

/** REQ-1312: sends a file with a new link for each try (send-file.ts), in the browser. */
export async function sendFile<L extends UploadLink, C = null>(p: { body: Blob; link: () => Promise<Reply<L>>; confirm?: (ticket: string) => Promise<Reply<C>>; onProgress?: (pct: number) => void }) {
  try {
    return await sendFileWith<L, C>({ put: putFile, online: () => navigator.onLine !== false, wait, report: (m, detail) => { const e = new Error(m); e.stack = detail; reportClientError(e); } }, p);
  } catch (e) { reloadIfStale(e); throw e; }
}
