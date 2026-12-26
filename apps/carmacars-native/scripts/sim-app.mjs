// REQ-1281, REQ-1323: the app on a Simulator, for the checks that drive it (sim-tour.mjs, sim-devices.mjs): simctl, and the crash
// reports the Mac writes when the app closes.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
const REPORTS = path.join(homedir(), 'Library/Logs/DiagnosticReports');
export const reports = () => (existsSync(REPORTS) ? readdirSync(REPORTS).filter((f) => /CarmaCars/i.test(f)).map((f) => path.join(REPORTS, f)) : []);
/** the exception and the app's own frames of a crash report */
function reason(file) {
  const [, ...rest] = readFileSync(file, 'utf8').split('\n');
  try {
    const j = JSON.parse(rest.join('\n')); const img = j.usedImages ?? []; const fr = (l) => (l ?? []).slice(0, 14).map((f) => `${img[f.imageIndex]?.name ?? '?'} ${f.symbol ?? ''}`);
    const t = (j.threads ?? []).find((x) => x.triggered);
    return { exception: j.exception, why: j.asi, last: fr(j.lastExceptionBacktrace), thread: fr(t?.frames) };
  } catch { return { raw: rest.join('\n').slice(0, 1500) }; }
}
/** what the newest crash report made after `before` says */
export function crashSince(before) {
  const file = reports().filter((f) => !before.has(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  return file ? reason(file) : {};
}
