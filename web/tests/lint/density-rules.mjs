#!/usr/bin/env node
// REQ-1036: the density rule (docs/style-guide.md, "Density") as a check over every portal page and component.
// Abbas, Dec 12 2026: "never build stuff that's overly informative anymore". A work page shows the key status and the
// next action; help text lives in the guides, details behind a tap (a tab, More, a disclosure). Rules:
//   purpose  a page head's purpose or lead line over 90 characters (one short line, or none);
//   para     a paragraph (<p>) of fixed text over 200 characters: an explanation on a work page;
//   empty    an empty-state text over 80 characters (one short sentence);
//   tiles    more than 4 stat tiles in one Tiles row.
// A line (or the line above it) with "density-allow" and a reason is let through (legal text the renter must read, a
// signing page's terms). density-rules.baseline.json holds the breaches that existed when the rule came in; it may only
// shrink:
//   node tests/lint/density-rules.mjs            fails on any breach not in the baseline
//   node tests/lint/density-rules.mjs --update   rewrites the baseline (only ever to remove fixed entries)
import ts from 'typescript';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(dirname(fileURLToPath(import.meta.url)), 'density-rules.baseline.json');
export const LIMITS = { purpose: 90, para: 200, empty: 80, tiles: 4 };

// the portals (work pages): every role's pages, and the components they draw
const ROOTS = ['src/app/admin', 'src/app/staff', 'src/app/owner', 'src/app/account', 'src/app/investor', 'src/features', 'src/components/portal-ui'];
// public-site features: marketing and SEO copy is allowed to explain (its own checks: check:copy, check:seo)
const PUBLIC = new Set(['seo', 'home', 'site-pages', 'listing-page', 'vehicle-page', 'places', 'turo-pages', 'partner-pages', 'partner-site', 'rent-vs-own',
  'software', 'services', 'careers', 'events', 'brand', 'guides', 'legal', 'i18n', 'kit', 'motion', 'games', 'accident-help', 'airports', 'car-lists',
  'tracker-product', 'shared-pages', 'deck', 'walkthrough', 'renters-page', 'add-owner-car-page', 'bookings-page', 'requests-page', 'web-presence',
  'help', 'info', 'terms', 'agreement', 'owner-agreement', 'referral-agreement', 'person-agreements', 'partner-agreements', 'docs-view', 'manual']);

function* tsxFiles(dir) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* tsxFiles(p);
    else if (f.endsWith('.tsx') && !f.endsWith('.test.tsx')) yield p;
  }
}
const inScope = (rel) => !(rel.startsWith('src/features/') && PUBLIC.has(rel.split('/')[2]));

/** The fixed text a JSX node holds (its text and string literals; expressions count as nothing). */
function textOf(n) {
  if (ts.isJsxText(n)) return n.text.replace(/\s+/g, ' ');
  if (ts.isJsxExpression(n)) return n.expression && (ts.isStringLiteral(n.expression) || ts.isNoSubstitutionTemplateLiteral(n.expression)) ? n.expression.text : '';
  if (ts.isJsxElement(n)) return n.children.map(textOf).join('');
  return '';
}
const strOf = (init) => {
  if (!init) return null;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression) {
    const e = init.expression;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map((s) => s.literal.text).join('');
    if (ts.isJsxElement(e) || ts.isJsxFragment(e)) return textOf(e);
  }
  return null;
};

/** The breaches of one file: [{ rule, line, text }]. Exported for the unit test. */
export function breaches(src, name = 'x.tsx') {
  const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = src.split('\n');
  const out = [];
  const add = (rule, node, text) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (/density-allow/.test(lines[line] ?? '') || /density-allow/.test(lines[line - 1] ?? '')) return;
    out.push({ rule, line: line + 1, text: text.trim().slice(0, 160) });
  };
  const visit = (n) => {
    if (ts.isJsxAttribute(n)) {
      const k = n.name.getText(sf), v = strOf(n.initializer);
      if (v != null && (k === 'purpose' || k === 'lead') && v.length > LIMITS.purpose) add('purpose', n, v);
      if (v != null && k === 'empty' && v.length > LIMITS.empty) add('empty', n, v);
      if (k === 'items' && n.parent?.parent && ts.isJsxOpeningLikeElement(n.parent.parent) && n.parent.parent.tagName.getText(sf) === 'Tiles'
        && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression && ts.isArrayLiteralExpression(n.initializer.expression)
        && n.initializer.expression.elements.length > LIMITS.tiles) add('tiles', n, `${n.initializer.expression.elements.length} tiles`);
    }
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === 'p') {
      const t = textOf(n).replace(/\s+/g, ' ').trim();
      if (t.length > LIMITS.para) add('para', n, t);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const key = (file, b) => `${file}|${b.rule}|${createHash('sha1').update(b.text).digest('hex').slice(0, 12)}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = new Map();
  for (const root of ROOTS) for (const f of tsxFiles(join(WEB, root))) {
    const rel = relative(WEB, f);
    if (!inScope(rel)) continue;
    for (const b of breaches(readFileSync(f, 'utf8'), rel)) {
      const k = key(rel, b);
      found.set(k, [...(found.get(k) ?? []), { ...b, file: rel }]);
    }
  }
  const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
  if (process.argv.includes('--update')) {
    // only ever shrinks: an entry not in the old baseline is not added (pass --init to write the first one)
    const keep = [...found.entries()].filter(([k]) => process.argv.includes('--init') || k in base);
    writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(keep.sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.length])), null, 1) + '\n');
    console.log(`density-rules: baseline written, ${keep.length} entries`);
    process.exit(0);
  }
  const fresh = [];
  for (const [k, v] of found) if (v.length > (base[k] ?? 0)) fresh.push(...v.slice(base[k] ?? 0));
  if (process.argv.includes('--list')) for (const [, v] of found) for (const b of v) console.log(`${b.file}:${b.line}  ${b.rule}  ${b.text}`);
  if (fresh.length) {
    for (const b of fresh) console.error(`${b.file}:${b.line}  ${b.rule}  ${b.text}`);
    console.error(`\ndensity-rules: ${fresh.length} new breach(es). A work page shows the status and the next action; move explanations to the guides,`
      + ` details behind a tab or More (docs/style-guide.md, Density). Limits: ${JSON.stringify(LIMITS)}.`);
    process.exit(1);
  }
  const stale = Object.keys(base).filter((k) => !found.has(k)).length;
  console.log(`density-rules: ok (${found.size} known breaches in the baseline${stale ? `, ${stale} fixed: run with --update to shrink it` : ''})`);
}
