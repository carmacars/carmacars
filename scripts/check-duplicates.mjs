#!/usr/bin/env node
// REQ-791 (Abbas, Dec 6: "Don't rebuild a feature everywhere it has to be used"): build a feature once and reuse it in every
// portal and role. This check compares every top-level function, component and constant of web/src (15 lines or more) by
// shape (names, strings and numbers blanked) and fails on a pair at least 80% alike that is not in
// scripts/duplicates-allow.json. The allow list holds the pairs that existed on Dec 6 2026 and only shrinks: merge a pair,
// then run `node scripts/check-duplicates.mjs --update`. Needs web/node_modules (TypeScript).
//   node scripts/check-duplicates.mjs            fails on a new near-duplicate
//   node scripts/check-duplicates.mjs --update   rewrites the allow list to the pairs that exist now (only ever shrinks it)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'web', 'src');
const ALLOW = path.join(ROOT, 'scripts', 'duplicates-allow.json');
const ts = createRequire(path.join(ROOT, 'web', 'package.json'))('typescript');
const MIN_LINES = 15, MIN_SIMILAR = 0.8;

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'generated') walk(p); }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !p.endsWith(path.join('lib', 'db', 'types.ts'))) files.push(p);
  }
})(SRC);

const units = [];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const tsx = f.endsWith('x');
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  for (const st of sf.statements) {
    const body = text.slice(st.getStart(), st.getEnd());
    if (body.split('\n').length < MIN_LINES) continue;
    // a table of data (an array or object of literals) or a block of text (CSS, Markdown) is content, not a rebuilt feature
    if (ts.isVariableStatement(st) && st.declarationList.declarations.every((d) => d.initializer && (ts.isArrayLiteralExpression(d.initializer) || ts.isObjectLiteralExpression(d.initializer) || ts.isTemplateExpression(d.initializer) || ts.isNoSubstitutionTemplateLiteral(d.initializer) || ts.isStringLiteral(d.initializer)))) continue;
    const name = st.name?.text ?? (ts.isVariableStatement(st) ? st.declarationList.declarations[0].name.getText() : null);
    if (!name) continue;
    const toks = [];
    const sc = ts.createScanner(ts.ScriptTarget.Latest, true, tsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, body);
    for (let k = sc.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = sc.scan()) {
      if (k === ts.SyntaxKind.Identifier) toks.push('I');
      else if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral || k === ts.SyntaxKind.JsxText || k === ts.SyntaxKind.TemplateHead || k === ts.SyntaxKind.TemplateMiddle || k === ts.SyntaxKind.TemplateTail) toks.push('S');
      else if (k === ts.SyntaxKind.NumericLiteral) toks.push('N');
      else toks.push(String(k));
    }
    const sh = new Set();
    for (let i = 0; i + 6 <= toks.length; i++) sh.add(toks.slice(i, i + 6).join(','));
    units.push({ id: `${path.relative(SRC, f).split(path.sep).join('/')}#${name}`, sh });
  }
}

// candidate pairs share a rare shingle; then exact Jaccard
const byShingle = new Map();
units.forEach((u, i) => { for (const s of u.sh) { const a = byShingle.get(s); if (a) { if (a.length < 40) a.push(i); } else byShingle.set(s, [i]); } });
const seen = new Set(), pairs = [];
for (const ids of byShingle.values()) {
  if (ids.length < 2 || ids.length >= 40) continue;
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = units[ids[i]], b = units[ids[j]];
    if (a.id.split('#')[0] === b.id.split('#')[0]) continue;
    const key = [a.id, b.id].sort().join(' = ');
    if (seen.has(key)) continue;
    seen.add(key);
    let n = 0; for (const s of a.sh) if (b.sh.has(s)) n++;
    if (n / (a.sh.size + b.sh.size - n) >= MIN_SIMILAR) pairs.push(key);
  }
}
pairs.sort();
const allowed = fs.existsSync(ALLOW) ? JSON.parse(fs.readFileSync(ALLOW, 'utf8')).pairs : [];
if (process.argv.includes('--update')) {
  const keep = fs.existsSync(ALLOW) ? pairs.filter((p) => allowed.includes(p)) : pairs;
  fs.writeFileSync(ALLOW, JSON.stringify({ _note: 'REQ-791: near-duplicate pairs that existed on Dec 6 2026. Only shrinks: merge a pair into one shared module, then run node scripts/check-duplicates.mjs --update.', pairs: keep }, null, 2) + '\n');
  console.log(`duplicates: allow list has ${keep.length} pair(s)`);
  process.exit(0);
}
const fresh = pairs.filter((p) => !allowed.includes(p));
if (fresh.length) {
  console.error(`duplicates: ${fresh.length} new near-duplicate pair(s) (REQ-791: build a feature once and reuse it; move the shared part into one module):`);
  for (const p of fresh) console.error('  ' + p);
  process.exit(1);
}
console.log(`duplicates: no new near-duplicates (${units.length} blocks checked, ${allowed.length} older pair(s) still to merge)`);
