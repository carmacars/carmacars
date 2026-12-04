#!/usr/bin/env node
// REQ-530: the Admin progress board's data, web/src/generated/requirements-board.json, built from docs/owner/requirements.json
// (which scripts/check-requirements.mjs builds from docs/owner/requirements.md). Pure file work, run by `npm run build` and
// `npm run dev`; committed so a checkout type-checks. A requirement that is not done carries its reason: the proof line when
// it says something, else empty (the board flags it).
//   node scripts/requirements-board.mjs           writes the JSON
//   node scripts/requirements-board.mjs --check   exits 1 when the committed JSON is out of date
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = join(WEB, '..', 'docs', 'owner', 'requirements.json');
export const OUT = join(WEB, 'src', 'generated', 'requirements-board.json');

/** The reason a requirement is not done: its proof line when it says something (not "none yet"), cut to one short paragraph. */
export function reasonOf(r) {
  if (r.status === 'done') return '';
  const p = String(r.proof ?? '').replace(/\s+/g, ' ').trim();
  if (!p || /^none\b/i.test(p)) return '';
  return p.length > 280 ? `${p.slice(0, 277)}...` : p;
}

export function build(items) {
  return items.map((r) => ({ id: r.id, title: r.title, area: r.area, status: r.status, asked: r.asked ?? '', done_when: r.done_when ?? '', reason: reasonOf(r), test: r.test && !/^GAP/i.test(r.test) ? r.test : '' }));
}

export function render() {
  return JSON.stringify(build(JSON.parse(readFileSync(SRC, 'utf8'))), null, 1) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const json = render();
  if (process.argv.includes('--check')) {
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== json) { console.error('REQUIREMENTS BOARD OUT OF DATE: run node web/scripts/requirements-board.mjs'); process.exit(1); }
    console.log('requirements board: up to date');
  } else {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, json);
    console.log(`requirements board: ${JSON.parse(json).length} requirements`);
  }
}
