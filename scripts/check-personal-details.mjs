#!/usr/bin/env node
// No real person's email address or phone number, and no company owner's name, in this public repository (REQ-1382; docs/engineering-rules.md).
//   node scripts/check-personal-details.mjs              every tracked text file
//   node scripts/check-personal-details.mjs --self-test  the rules on made-up examples
// It prints the file and the line, never the value: the CI logs are public too.
//
// Write made-up people instead: name@example.test, and a number with 555 after the area code (+1 416 555 0123). To act on
// one person in a migration, find the row by its id. A company's own public address or number goes in
// scripts/personal-details-allow.json; a person's never does.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { privateName } from '../web/tests/lint/private-names.mjs'; // the owners' names, held as hashes (REQ-181)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const allow = JSON.parse(readFileSync(join(ROOT, 'scripts', 'personal-details-allow.json'), 'utf8'));
const DOMAINS = new Set(allow.domains), EMAILS = new Set(allow.emails), PHONES = new Set(Object.keys(allow.phones));
// Files made by others or by a tool: long digit runs there are not phone numbers.
const SKIP = /\.(png|jpe?g|webp|avif|gif|pdf|woff2?|ttf|otf|mp4|mp3|wav|ico|icns|zip|gz|wasm|pbf|glb|svg)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|\.min\.m?js$|maplibre-gl-[\d.]+\/|^scripts\/personal-details-allow\.json$/;

const EMAIL = /[a-z0-9._%+-]+(?:@|%40)([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/gi;
// Reserved for examples (RFC 2606), so they belong to nobody.
const RESERVED = /(^|\.)(example\.(com|org|net)|test|example|invalid|localhost)$/;
// Any 10-digit number on a Canadian area code, and any North American number written as one (+1, brackets, separators).
const CANADA = new Set('204 226 236 249 250 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905'.split(' '));
const TOLL_FREE = /^8(00|33|44|55|66|77|88)$/; // a company's line, never a person's
const PHONE = /(?<=wa\.me\/|tel:|(?<![\w.#/=-]))(\+?1[ .-]?)?(\()?([2-9]\d\d)(\)?[ .-]?)([2-9]\d\d)([ .-]?)(\d{4})(?![\w-]|\.\d)/g;

/** The kinds of personal detail on one line: 'email', 'phone' (an owner's name is looked for in the whole file first). */
export function personalDetails(line) {
  const out = [];
  for (const [value, domain] of line.matchAll(EMAIL)) {
    const d = domain.toLowerCase();
    if (!RESERVED.test(d) && !DOMAINS.has(d) && !EMAILS.has(value.toLowerCase()) && !/\.(png|jpe?g|webp|svg|js|css)$/.test(d)) out.push('email');
  }
  for (const [, one, bracket, area, s1, exchange, s2, last] of line.matchAll(PHONE)) {
    if (exchange === '555' || TOLL_FREE.test(area) || PHONES.has(area + exchange + last)) continue;
    const written = one?.startsWith('+') || bracket || (s1 && s2);
    if (written || CANADA.has(area)) out.push('phone');
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const cases = [
    ['mail pat@' + 'gmail.com today', 'email'], ['mail Pat.Lee@' + 'some-company.ca', 'email'], ['pat@example.test', ''], ['rent@carmacars.ca', ''],
    ['call 647' + '-812-3344', 'phone'], ["'+1647" + "8123344'", 'phone'], ['(212) ' + '736 5000', 'phone'], ['call 416-555-0123', ''],
    ['wa.me/1647' + '8123344', 'phone'], ['at 14 647' + '-812-3344', 'phone'], ['pat%40' + 'gmail.com', 'email'],
    ['id 46123' + '420801', ''], ['0.647' + '8123344', ''], ['icon@2x.png', '']
  ];
  const bad = cases.filter(([line, want]) => personalDetails(line).join() !== want);
  const madeUp = new Set([createHash('sha256').update('quillon').digest('hex')]);
  if (!privateName('-- 1 (Quillon, Dec 1): text', madeUp) || privateName('-- 1 (owner, Dec 1): text', madeUp)) bad.push(['an owner name']);
  if (bad.length) { console.log(`PERSONAL DETAILS SELF-TEST FAILED: ${bad.map(([l]) => l).join(' | ')}`); process.exit(1); }
  console.log(`personal details self-test ok: ${cases.length} cases`);
} else {
  const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter((f) => f && !SKIP.test(f));
  const found = [];
  for (const f of files) {
    let text; try { text = readFileSync(join(ROOT, f), 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    if (privateName(`${f} ${text}`)) {
      if (privateName(f)) found.push(`${f}: owner name in the file name`);
      text.split('\n').forEach((line, i) => { if (privateName(line)) found.push(`${f}:${i + 1}: owner name`); });
    }
    text.split('\n').forEach((line, i) => { for (const kind of new Set(personalDetails(line))) found.push(`${f}:${i + 1}: ${kind}`); });
  }
  if (found.length) {
    console.log(found.join('\n'));
    console.log(`PERSONAL DETAILS CHECK FAILED: ${found.length} place(s) hold an email address or phone number that is not made up, or an owner's name. Use name@example.test and 555 numbers, an id, or a role (the owner, the co-owner).`);
    process.exit(1);
  }
  console.log(`personal details ok: ${files.length} files`);
}
