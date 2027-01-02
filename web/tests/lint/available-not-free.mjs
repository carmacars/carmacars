// REQ-1550 (the owner, Jan 1 2027: "Stop referring to available cars as free. ... just refer to them as available."): no words anybody
// reads call a car, a date or a time "free". "Free delivery" and other no-charge uses stay. Reads string literals and page text only:
// code names and comments are not checked.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { freeSaid } from '../../src/features/api-access/free-words.mjs';
export { freeSaid, freeSpots } from '../../src/features/api-access/free-words.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const DIRS = ['web/src', 'apps/carmacars-native/src', 'apps/carmacars-native/app', 'office-agent'];
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (n === 'node_modules' || n === 'generated' || n.startsWith('.')) return [];
  return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mjs|json|md)$/.test(n) && !/\.test\.|\.spec\./.test(n) ? [p] : [];
});
// words a customer typed that the site reads, and saved history: not ours to reword
const SKIP = /free-words\.mjs|investor\/updates-data\.json|\.generated\.|requirements-board\.json|available-not-free\.mjs|package(-lock)?\.json|phone\/samples\.ts/;

export function check(dirs = DIRS, root = ROOT) {
  const found = [];
  for (const file of dirs.flatMap((d) => files(join(root, d)))) {
    const name = relative(root, file);
    if (SKIP.test(name)) continue;
    const text = readFileSync(file, 'utf8');
    const add = (words, line) => { const f = freeSaid(words); if (f) found.push({ file: name, line, words: f }); };
    if (/\.(md|json)$/.test(name)) { text.split('\n').forEach((l, i) => add(l, i + 1)); continue; }
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const walk = (n) => {
      const at = () => src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)) add(n.text, at());
      else if (ts.isTemplateExpression(n)) add(n.head.text + n.templateSpans.map((s) => '${x}' + s.literal.text).join(''), at());
      ts.forEachChild(n, walk);
    };
    walk(src);
  }
  return found;
}

// New database text (release thread, Jan 1): migrations after this one are read too. Old text quoted to be replaced sits in
// $o$...$o$ and comments are not read; everything in single quotes is.
const MIGRATIONS_AFTER = 8001;
export function checkMigrations(root = ROOT, after = MIGRATIONS_AFTER) {
  const dir = join(root, 'supabase/migrations');
  return readdirSync(dir).filter((n) => n.endsWith('.sql') && Number.parseInt(n, 10) > after).flatMap((n) => {
    const text = readFileSync(join(dir, n), 'utf8').replace(/\$o\$[\s\S]*?\$o\$/g, '').replace(/^\s*--.*$/gm, '');
    return [...text.matchAll(/'(?:[^']|'')*'/g)].flatMap((m) => {
      const f = freeSaid(m[0].slice(1, -1).replace(/''/g, "'"));
      return f ? [{ file: `supabase/migrations/${n}`, line: text.slice(0, m.index).split('\n').length, words: f }] : [];
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = [...check(), ...checkMigrations()];
  for (const f of found) console.log(`${f.file}:${f.line}: ${f.words}`);
  if (found.length) { console.error(`${found.length} place(s) call a car or a date "free". Say "available" (REQ-1550).`); process.exit(1); }
  console.log('available-not-free: ok');
}
