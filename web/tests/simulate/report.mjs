// Puts the results of a simulation together, compares them with the faults that are known already (known/<name>.json) and
// says what is new. Never fails: it reports.
//   node report.mjs <folder with results> [--known <folder>] [--md file] [--json file] [--accept "why"]
// --accept writes every new fault into the known list with the reason given (a false alarm, or the change that fixes it).
// A known fault: { "key": "why" }. A * in a key stands for anything.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { typeOf } from './routes.mjs'; import { keyOf } from './tool.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const dir = process.argv[2]; const knownDir = arg('known', join(dirname(fileURLToPath(import.meta.url)), 'known'));
const files = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.json$/.test(f) ? [p] : []; });
const read = files(dir).map((f) => JSON.parse(readFileSync(f, 'utf8'))); const routesOf = new Map(read.filter((r) => r.routes).map((r) => [r.name, r.routes])); const runs = read.filter((r) => r.faults && r.size); const names = [...new Set(runs.map((r) => r.name))].sort(); const sum = []; let md = ''; let fresh = 0;
const esc = (s) => String(s).replace(/\|/g, '/').replace(/[<>`]/g, '').replace(/@/g, '(at)').slice(0, 110);
for (const name of names) {
  const mine = runs.filter((r) => r.name === name); const file = join(knownDir, `${name}.json`); const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; const every = existsSync(join(knownDir, 'all.json')) ? JSON.parse(readFileSync(join(knownDir, 'all.json'), 'utf8')) : {}; // what a test copy does in every build
  const tests = [...Object.keys(known), ...Object.keys(every)].map((k) => [k, new RegExp(`^${k.split('*').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)]); const hit = new Set(); const all = new Map();
  for (const f of mine.flatMap((r) => r.faults)) { const k = keyOf(f); const x = all.get(k) ?? { ...f, key: k, on: new Set(), n: 0 }; x.on.add(`${f.who} ${f.size}`); x.n++; all.set(k, x); }
  const isNew = [...all.values()].filter((x) => { const t = tests.find(([, r]) => r.test(x.key)); if (t) hit.add(t[0]); return !t; }); fresh += isNew.length;
  if (arg('accept') && isNew.length) { for (const x of isNew) known[x.key] = arg('accept'); mkdirSync(knownDir, { recursive: true }); writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(known).sort()), null, 1)}\n`); }
  // every page type in the code: how many were opened, and by name the ones that nobody reached
  const has = routesOf.get(name) ?? []; const got = new Set(mine.flatMap((r) => Object.keys(r.types ?? {}))); const not = has.filter((r) => !got.has(r)); const no = new Map(mine.flatMap((r) => (r.refused ?? []).map((x) => [typeOf(x.p, has), `${x.s} ${x.p}`])));
  // the same fault on many pages is one line
  const lines = new Map(); for (const x of isNew) { const g = /zooms in/.test(x.k) ? `zooms in ${x.t}` : x.key.split(' | ').slice(1).join(' | '); const l = lines.get(g) ?? { ...x, pages: new Set(), who: new Set() }; l.pages.add(x.path); for (const o of x.on) l.who.add(o); lines.set(g, l); }
  const s = { name, pages: new Set(mine.flatMap((r) => r.pages)).size, opened: mine.reduce((n, r) => n + r.pages.length, 0), presses: mine.reduce((n, r) => n + r.presses, 0), links: mine.reduce((n, r) => n + r.links, 0), people: [...new Set(mine.map((r) => r.who))], types: has.length, typesOpened: has.length - not.length, notOpened: not.map((r) => (no.has(r) ? `${r} (${no.get(r)})` : r)), refused: mine.flatMap((r) => (r.refused ?? []).map((x) => ({ ...x, who: r.who }))), faults: all.size, fresh: lines.size, gone: Object.keys(known).filter((k) => !hit.has(k)), stopped: mine.filter((r) => r.stopped).map((r) => `${r.who} ${r.size}: ${r.stopped}`) };
  s.new = [...lines.values()].map((l) => ({ k: l.k, at: l.at, t: l.t, who: [...l.who], pages: [...l.pages], shot: l.shot })); sum.push(s);
  md += `\n### ${name}\n\n${s.pages} pages (${s.opened} openings as ${s.people.join(', ')}), ${s.presses} presses, ${s.links} links. ${s.types ? `${s.typesOpened} of ${s.types} page types opened. ` : ''}${s.fresh ? `**${s.fresh} new faults.**` : 'No new faults.'}${s.faults - isNew.length ? ` ${s.faults - isNew.length} known.` : ''}${s.stopped.length ? `\n\nNot finished: ${s.stopped.map(esc).join('; ')}.` : ''}\n`;
  if (s.notOpened.length) md += `\n<details><summary>${s.notOpened.length} page types nobody opened</summary>\n\n${s.notOpened.map(esc).join('; ')}\n\n</details>\n`;
  if (s.new.length) md += `\n| What | Where on the page | Detail | Page | Seen by |\n| --- | --- | --- | --- | --- |\n${s.new.slice(0, 80).map((l) => `| ${esc(l.k)} | ${esc(l.at)} | ${esc(l.t)} | ${esc(l.pages[0])}${l.pages.length > 1 ? ` and ${l.pages.length - 1} more` : ''} | ${esc(l.who.slice(0, 3).join(', '))} |`).join('\n')}\n${s.new.length > 80 ? `\n${s.new.length - 80} more in the results file.\n` : ''}`;
}
md = `${fresh ? 'New faults were found.' : 'No new faults.'}\n${md}`; if (arg('md')) writeFileSync(arg('md'), md); if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ fresh, sum }, null, 1)); console.log(md);
