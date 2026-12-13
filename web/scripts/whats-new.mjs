#!/usr/bin/env node
// The "What's new" pop-up's text (release 43; migration 2730): web/src/generated/whats-new.json, built from the release notes in
// ../docs/releases/rNN.md. A note may carry one section per portal, each a list of "- " lines in plain words:
//   ## For staff   ## For owners   ## For renters   ## For investors   ## For partners   ## For admins
// Only releases with a real date (YYYY-MM-DD, not "pending") are written, and only the sections that have items. Pure file
// work: no database is touched at build or deploy. Run by `npm run build` and `npm run dev`; committed so a checkout type-checks.
//   node scripts/whats-new.mjs           writes the JSON
//   node scripts/whats-new.mjs --check   exits 1 when the committed JSON is out of date
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
export const NOTES_DIR = join(WEB, '..', 'docs', 'releases');
export const CHANGES_DIR = join(WEB, '..', 'docs', 'changes');
/** Per-update notes (REQ-1042): change notes dated after r50 whose "## For <portal>" sections make one release per day, u<YYYYMMDD> */
export const UPDATES_FROM = '2026-11-25';
export const OUT = join(WEB, 'src', 'generated', 'whats-new.json');
export const SECTIONS = { 'For staff': 'staff', 'For owners': 'owners', 'For renters': 'renters', 'For investors': 'investors', 'For partners': 'partners', 'For admins': 'admins' };
const DASH = /[–—―]/;
/** A "## For <portal>" heading to its pop-up section, or null. Case does not matter; the staff roles all show as staff. */
const ALIASES = { staff: 'staff', sales: 'staff', 'customer service': 'staff', finance: 'staff', fleet: 'staff', field: 'staff', va: 'staff', admin: 'admins', admins: 'admins', owner: 'owners', owners: 'owners', renter: 'renters', renters: 'renters', investor: 'investors', investors: 'investors', partner: 'partners', partners: 'partners' };
export const sectionOf = (heading) => { const m = /^for\s+(.+)$/i.exec(heading.trim()); return m ? ALIASES[m[1].trim().toLowerCase()] ?? null : null; };
/** "No change for staff" is a note's way of saying nothing changed: it is not shown in the pop-up. */
const NO_CHANGE = /^no\s+(?:visible\s+)?change/i;

/** Plain words: the markdown marks a note may carry (bold, code, links) are dropped. */
export const plain = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();

/** One note as a release for the pop-up, or null when it is not dated yet or has no portal section. Throws when malformed. */
export function parseRelease(text, file = 'note') {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`${file}: no front matter between --- lines`);
  const head = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line);
    if (kv) head[kv[1]] = kv[2].trim();
  }
  for (const k of ['release', 'date', 'summary']) if (!head[k]) throw new Error(`${file}: "${k}" is missing`);
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(head.release)) throw new Error(`${file}: "release: ${head.release}" is not a short plain id`);
  if (head.date !== 'pending' && !/^\d{4}-\d{2}-\d{2}$/.test(head.date)) throw new Error(`${file}: the date is YYYY-MM-DD or "pending"`);
  const sections = {};
  let cur = null;
  for (const line of m[2].split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { cur = sectionOf(h[1]); if (cur) sections[cur] ??= []; continue; }
    if (!cur || !line.trim()) continue;
    const it = /^[-*]\s+(.+)$/.exec(line);
    const item = plain(it ? it[1] : line);
    if (DASH.test(item)) throw new Error(`${file}: no long dashes in the copy ("${item.slice(0, 60)}")`);
    if (item && !NO_CHANGE.test(item)) sections[cur].push(item);
  }
  for (const k of Object.keys(sections)) if (!sections[k].length) delete sections[k];
  if (head.date === 'pending' || !Object.keys(sections).length) return null;
  const summary = plain(head.summary);
  if (DASH.test(summary)) throw new Error(`${file}: no long dashes in the summary`);
  return { release: head.release, date: head.date, seq: Number(head.seq ?? 0) || 0, summary, sections };
}

/** The data for a folder of notes: { releases: { rNN: {...} } }, keys in release order. */
export function buildData(dir = NOTES_DIR) {
  const out = [];
  for (const f of readdirSync(dir).filter((n) => /^r\d+[a-z]?\.md$/.test(n)).sort()) {
    const r = parseRelease(readFileSync(join(dir, f), 'utf8'), `docs/releases/${f}`);
    if (!r) continue;
    if (`${r.release}.md` !== f) throw new Error(`docs/releases/${f}: "release: ${r.release}" must match the file name`);
    out.push(r);
  }
  out.sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date < b.date ? -1 : 1));
  return { releases: Object.fromEntries(out.map(({ release, ...rest }) => [release, rest])) };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The change notes of one folder as per-day releases: the "## For <portal>" lines of every docs/changes/YYYY-MM-DD-*.md
 *  dated UPDATES_FROM or later, merged by day (files in name order). A note with no such section adds nothing. */
export function updatesData(dir = CHANGES_DIR) {
  const byDay = {};
  for (const f of readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}-.+\.md$/.test(n)).sort()) {
    const day = f.slice(0, 10);
    if (day < UPDATES_FROM) continue;
    const text = readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    let cur = null;
    for (const line of text.split('\n')) {
      const h = /^##\s+(.+?)\s*$/.exec(line);
      if (h) { cur = sectionOf(h[1]); continue; }
      const it = cur && /^[-*]\s+(.+)$/.exec(line);
      if (!it) continue;
      const item = plain(it[1]);
      if (DASH.test(item)) throw new Error(`docs/changes/${f}: no long dashes in the copy ("${item.slice(0, 60)}")`);
      if (item && !NO_CHANGE.test(item)) ((byDay[day] ??= {})[cur] ??= []).push(item);
    }
  }
  const out = {};
  for (const day of Object.keys(byDay).sort()) {
    const [y, m, d] = day.split('-').map(Number);
    out[`u${day.replaceAll('-', '')}`] = { date: day, seq: 0, summary: `What went live on ${MONTHS[m - 1]} ${d}, ${y}.`, sections: byDay[day] };
  }
  return out;
}
export const build = (dir, changes) => {
  const data = buildData(dir);
  Object.assign(data.releases, updatesData(changes));
  return JSON.stringify(data, null, 1) + '\n';
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // The server image is built from web/ alone (no docs/ folder): it keeps the committed whats-new.json.
  if ((!existsSync(NOTES_DIR) || !existsSync(CHANGES_DIR)) && existsSync(OUT)) { console.log('whats-new: no docs/releases here, the committed whats-new.json is used'); process.exit(0); }
  const data = build();
  if (process.argv.includes('--check')) {
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== data) { console.error('whats-new.json is out of date: run node scripts/whats-new.mjs'); process.exit(1); }
    console.log('whats-new: up to date');
  } else {
    mkdirSync(dirname(OUT), { recursive: true });
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== data) writeFileSync(OUT, data);
    console.log(`whats-new: ${Object.keys(JSON.parse(data).releases).length} release(s) with portal sections`);
  }
}
