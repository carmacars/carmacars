// POST /ocr?psm=6&whitelist=ABC... with the image bytes (JPEG or PNG) as the body: {"text": "...", "conf": 0-100}.
// One image at a time per slot (OCR_SLOTS), at most 8 MB, 60 s each. Nothing is stored: the image lives in /tmp for the run.
import http from 'node:http';
import { execFile } from 'node:child_process';
import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SLOTS = Number(process.env.OCR_SLOTS || 2);
const MAX = 8_000_000;
let busy = 0;
const run = (args) => new Promise((res, rej) => execFile('tesseract', args, { timeout: 60_000, maxBuffer: 4_000_000 }, (e, out) => (e ? rej(e) : res(out))));

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'GET') return send(200, { ok: true });
  if (req.method !== 'POST' || u.pathname !== '/ocr') return send(404, { error: 'not found' });
  // the body is read first, with a 15 s limit, and only then does the request take a slot: a slow upload never holds one
  let chunks = [], n = 0;
  const cut = setTimeout(() => req.destroy(), 15000);
  try { for await (const c of req) { n += c.length; if (n > MAX) { clearTimeout(cut); return send(413, { error: 'too large' }); } chunks.push(c); } }
  catch { return; } finally { clearTimeout(cut); }
  if (busy >= SLOTS) return send(503, { error: 'busy' });
  busy++;
  let dir;
  try {
    dir = await mkdtemp(join(tmpdir(), 'ocr-'));
    const f = join(dir, 'in');
    await writeFile(f, Buffer.concat(chunks));
    const psm = /^(3|4|6|7|11|12)$/.test(u.searchParams.get('psm') || '') ? u.searchParams.get('psm') : '6';
    const wl = (u.searchParams.get('whitelist') || '').replace(/[^A-Za-z0-9 \-\/:.,]/g, '');
    const args = [f, 'stdout', '--psm', psm, '-l', 'eng'];
    if (wl) args.push('-c', `tessedit_char_whitelist=${wl}`);
    const tsv = await run([...args, 'tsv']);
    // level 5 rows are words: group them into lines (block, paragraph, line), keep the mean confidence
    const lines = new Map(); const confs = [];
    for (const row of tsv.split('\n').slice(1)) {
      const c = row.split('\t');
      if (c.length < 12 || c[0] !== '5' || !c[11].trim() || Number(c[10]) < 0) continue;
      const k = `${c[2]}.${c[3]}.${c[4]}`;
      lines.set(k, [...(lines.get(k) || []), c[11].trim()]);
      confs.push(Number(c[10]));
    }
    const text = [...lines.values()].map((w) => w.join(' ')).join('\n');
    send(200, { text, conf: confs.length ? Math.round(confs.reduce((x, y) => x + y, 0) / confs.length) : 0 });
  } catch (e) { send(500, { error: 'ocr failed' }); }
  finally { busy--; if (dir) rm(dir, { recursive: true, force: true }).catch(() => {}); }
}).listen(8080, '0.0.0.0');
