import http from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import type { Readable } from 'node:stream';

// REQ-1059, REQ-785 (Dec 23): the front server's request to the app on the same machine. Googlebot got a 502 at 10:05 UTC with
// the app and the database well: the link to the app broke before an answer and nothing asked again. Node keeps used
// connections for the next request, and the app may close one just as it is taken. Each request now opens its own (free on
// one machine), and a page read (GET, HEAD) whose link breaks before the answer starts is asked once more. A write is never
// sent twice: it may have gone through.
const link = new http.Agent({ keepAlive: false });

export interface AppAsk { port: number; method: string; path: string; headers: IncomingHttpHeaders; body: Readable; log: (why: string) => void }

export function askApp(a: AppAsk, onAnswer: (r: IncomingMessage) => void, onFail: () => void): void {
  // a read with a body (rare) is sent on as it comes, so it cannot be asked again
  const read = (a.method === 'GET' || a.method === 'HEAD') && !(Number(a.headers['content-length']) > 0) && !a.headers['transfer-encoding'];
  const ask = (last: boolean) => {
    let got = false;
    const up = http.request({ host: '127.0.0.1', port: a.port, method: a.method, path: a.path, headers: a.headers, agent: link }, (r) => { got = true; onAnswer(r); });
    up.on('error', (e: NodeJS.ErrnoException) => {
      a.log(`${e.code ?? e.message}${got ? ' after the answer began' : last ? '' : ', asked again'}`);
      if (got || last) onFail(); else ask(true);
    });
    if (read) up.end(); else a.body.pipe(up);
  };
  if (read) a.body.resume();
  ask(!read);
}
