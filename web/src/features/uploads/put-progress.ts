'use client';

// Mahad doc 2 edit 3: a PUT to the short-lived storage link that reports how much is sent (fetch cannot report upload
// progress). Resolves true when storage accepted the file, false on any failure (the caller says "try again").
export function putWithProgress(url: string, body: Blob, headers: Record<string, string>, onProgress: (pct: number) => void): Promise<boolean> {
  return new Promise((done) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    x.onload = () => { if (x.status >= 200 && x.status < 300) onProgress(100); done(x.status >= 200 && x.status < 300); };
    x.onerror = () => done(false);
    x.onabort = () => done(false);
    x.ontimeout = () => done(false);
    x.timeout = 120_000;
    x.send(body);
  });
}
