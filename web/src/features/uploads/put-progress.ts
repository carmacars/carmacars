'use client';

// co-owner doc 2 edit 3: a PUT to the short-lived storage link that reports how much is sent (fetch cannot report upload
// progress). REQ-1312: it also says why it failed, and gives up on a connection that stopped moving.
export type PutFailure = 'network' | 'timeout' | 'refused';
export type PutResult = { ok: true } | { ok: false; why: PutFailure; status: number };
/** No byte sent and no answer for this long: the connection is dead, a new attempt is faster than waiting. */
export const STALL_MS = 30_000;

export function putFile(url: string, body: Blob, headers: Record<string, string>, onProgress: (pct: number) => void, method: 'PUT' | 'POST' = 'PUT'): Promise<PutResult> {
  return new Promise((done) => {
    const x = new XMLHttpRequest();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; x.abort(); }, STALL_MS); };
    const end = (r: PutResult) => { clearTimeout(timer); done(r); };
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { alive(); if (e.lengthComputable && e.total > 0) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    x.onload = () => { const ok = x.status >= 200 && x.status < 300; if (ok) onProgress(100); end(ok ? { ok } : { ok, why: 'refused', status: x.status }); };
    x.onerror = () => end({ ok: false, why: 'network', status: 0 });
    x.onabort = () => end({ ok: false, why: stalled ? 'timeout' : 'network', status: 0 });
    x.ontimeout = () => end({ ok: false, why: 'timeout', status: 0 });
    x.timeout = 120_000;
    alive();
    x.send(body);
  });
}

/** The phone app's upload: true when storage accepted the file. */
export const putWithProgress = (url: string, body: Blob, headers: Record<string, string>, onProgress: (pct: number) => void): Promise<boolean> =>
  putFile(url, body, headers, onProgress).then((r) => r.ok);
