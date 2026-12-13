// REQ-422 (old script and style files stay at least a week across deploys): on the company's server each image holds only
// its own build's files (.next/static), so a tab opened before a deploy asked for files the new build no longer had and
// broke (the Worker build keeps them with scripts/deploy/keep-assets.mjs; this is the same rule for web/scripts/vps-server.mjs).
// At start: this build's files go into the kept folder (a volume that outlives deploys) and are marked as used now; a file
// of an earlier build is copied back next to this build's files while it was used in the last `days`, and deleted after.
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 86_400_000;
function files(dir: string, base = dir, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, base, out); else if (e.isFile()) out.push(path.relative(base, p));
  }
  return out;
}

/** Keeps earlier builds' static files beside this build's. Returns the counts, or null when there is no kept folder. */
export function keepAssets(current: string, kept: string | undefined, days = 8, now = Date.now()): { kept: number; restored: number; removed: number } | null {
  if (!kept || !fs.existsSync(current)) return null;
  fs.mkdirSync(kept, { recursive: true });
  const mine = new Set(files(current));
  const at = new Date(now);
  for (const rel of mine) {
    const dest = path.join(kept, rel);
    if (!fs.existsSync(dest)) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(current, rel), dest); }
    fs.utimesSync(dest, at, at);
  }
  let restored = 0, removed = 0;
  for (const rel of files(kept)) {
    if (mine.has(rel)) continue;
    const src = path.join(kept, rel);
    if (now - fs.statSync(src).mtimeMs > days * DAY_MS) { fs.rmSync(src); removed++; continue; }
    const dest = path.join(current, rel);
    if (!fs.existsSync(dest)) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); restored++; }
  }
  return { kept: mine.size, restored, removed };
}
