#!/usr/bin/env node
// REQ-1234 (Abbas, Dec 16 2026: "simplify architecture of all my ui components to use single owner architecture and to use
// adaptive layouts. also use lint rules to prevent any ai agents from breaking this infrastructure"). Part of `npm run lint`.
// Rules:
//   owner        a component name defined at the top level of two or more files. One concern has one owner: import the shared
//                component (src/components, src/components/ui, src/components/portal-ui, src/features/admin/ui.tsx), or give a
//                part that is really different its own specific name. Next route files (page, layout, loading, error ...) and tests are not counted.
//   fixed-width  a width or min-width of 320px or more, in CSS (a rule without a max-width) or in an inline style, that
//                breaks a 320px phone. Use max-width, min(), clamp(), %, rem in a grid, or let the layout flow.
//   dialog-in-p  a paragraph holding a <dialog>, or an <Act> with fields or a confirmation (it brings its own dialog). HTML does not
//                allow it: the browser moves the dialog out and React draws the whole page again (error 418, REQ-913). Use a <div>.
//                No baseline: never allowed.
//   clock-in-render  a client component that reads the clock, a random value or the browser's time zone while it renders
//                (React #418, REQ-1302; clock-render.mjs says why and what to do: useNow(now), or a timeZone).
//   client-value a page or part without 'use client' that imports a list, a string or a helper function from a 'use client' file.
//                On the server it is a reference, not the value: the page breaks (Dec 24: Our claims broke on every claim, and the
//                build and the types were fine). Keep the value in a plain .ts file. No baseline: never allowed.
// A line (or the line above it) with "adaptive-allow" and a reason is let through (a table that scrolls inside its own
// box, an art asset). component-rules.baseline.json holds what existed on Dec 21 2026; it may only shrink:
//   html-nesting  an element the browser does not allow where it is drawn, also through components (React #418, REQ-1302;
//                nesting.mjs says which). No baseline: none is allowed.
//   node tests/lint/component-rules.mjs            fails on any breach not in the baseline
//   node tests/lint/component-rules.mjs --update   rewrites the baseline (only ever to remove fixed entries; --init writes the first)
//   node tests/lint/component-rules.mjs --list     prints every breach
import ts from 'typescript';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { clockReads } from './clock-render.mjs';
import { badNesting } from './nesting.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, '..', '..');
const BASELINE = join(HERE, 'component-rules.baseline.json');
export const MIN_FIXED_PX = 320;
const ROUTE = /^(page|layout|loading|error|global-error|not-found|template|default|route|opengraph-image|twitter-image|icon|apple-icon)\.tsx?$/;
// a game's art and the portable kit are drawn at their own size
const WIDTH_EXEMPT = /^src\/(features\/games\/|portable\/)/;

function* walk(dir, ext) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'node_modules' && f !== 'generated') yield* walk(p, ext); }
    else if (f.endsWith(ext) && !f.endsWith(`.test${ext}`)) yield p;
  }
}

/** The names of the components defined at the top level of a file (exported or not). Exported for the unit test. */
export function componentNames(src, name = 'x.tsx') {
  const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name && /^[A-Z]/.test(st.name.text)) out.push(st.name.text);
    else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
      const i = d.initializer;
      if (ts.isIdentifier(d.name) && /^[A-Z][a-z]/.test(d.name.text) && i && (ts.isArrowFunction(i) || ts.isFunctionExpression(i)
        || (ts.isCallExpression(i) && /^(memo|forwardRef|React\.memo|React\.forwardRef)$/.test(i.expression.getText(sf))))) out.push(d.name.text);
    }
  }
  return out;
}

/** The lines where a <p> holds a dialog. */
export function dialogsInP(src, name = 'x.tsx') {
  const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = (n, inP) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText(sf);
      const has = (a) => n.attributes.properties.some((x) => ts.isJsxAttribute(x) && x.name.getText(sf) === a);
      if (inP && (tag === 'dialog' || (tag === 'Act' && !has('inline') && (has('fields') || has('confirm'))))) out.push(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
    }
    const p = inP || (ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === 'p');
    ts.forEachChild(n, (c) => visit(c, p));
  };
  visit(sf, false);
  return out;
}

/** Fixed widths in an inline style (tsx) or a stylesheet (css): [{ line, text }]. Exported for the unit test. */
export function fixedWidths(src, kind) {
  const lines = src.split('\n');
  const out = [];
  const allowed = (n) => /adaptive-allow/.test(lines[n] ?? '') || /adaptive-allow/.test(lines[n - 1] ?? '');
  if (kind === 'css') {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of plain.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/max-width\s*:/.test(m[2])) continue;
      for (const w of m[2].matchAll(/(?:^|[;\s])(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px/g)) {
        if (parseFloat(w[1]) < MIN_FIXED_PX) continue;
        const at = m.index + m[0].indexOf(w[0]);
        const n = plain.slice(0, at).split('\n').length - 1;
        if (!allowed(n)) out.push({ line: n + 1, text: `${m[1].trim().slice(0, 60)} { ${w[0].replace(/^[;\s]+/, '')} }` });
      }
    }
    return out;
  }
  const sf = ts.createSourceFile('x.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (n) => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'style' && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression && ts.isObjectLiteralExpression(n.initializer.expression)) {
      const props = n.initializer.expression.properties;
      if (!props.some((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'maxWidth')) for (const p of props) {
        if (!ts.isPropertyAssignment(p) || !/^(width|minWidth)$/.test(p.name.getText(sf))) continue;
        const v = p.initializer;
        const px = ts.isNumericLiteral(v) ? parseFloat(v.text) : ts.isStringLiteral(v) && /^\d+(\.\d+)?(px)?$/.test(v.text) ? parseFloat(v.text) : 0;
        const line = sf.getLineAndCharacterOfPosition(p.getStart(sf)).line;
        if (px >= MIN_FIXED_PX && !allowed(line)) out.push({ line: line + 1, text: p.getText(sf) });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const IS_CLIENT = /^\s*(?:\/\/.*\n\s*|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/;
/** The values (not components, not types) a server file imports from 'use client' files. read(path) gives a file's text or null. */
export function clientValues(rel, src, read) {
  if (IS_CLIENT.test(src)) return [];
  const out = [];
  for (const m of src.matchAll(/import\s+\{([^}]+)\}\s+from\s+'((?:@\/|\.)[^']+)'/g)) {
    const at = m[2].startsWith('@/') ? `src/${m[2].slice(2)}` : join(dirname(rel), m[2]);
    const from = ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((e) => read(at + e)).find((x) => x != null);
    if (!from || !IS_CLIENT.test(from)) continue;
    for (const raw of m[1].split(',')) {
      const n = raw.trim().split(/\s+as\s+/)[0];
      if (!n || n.startsWith('type ') || /^[A-Z]\w*[a-z]/.test(n) || new RegExp(`export (type|interface) ${n}\\b`).test(from)) continue;
      out.push(n);
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const byName = new Map(); // component name -> files
  const found = new Map(); // key -> [{ where, text }]
  const nested = [];
  const refs = [];
  const read = (p) => { const f = join(WEB, p); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
  const add = (k, w) => found.set(k, [...(found.get(k) ?? []), w]);
  for (const f of walk(join(WEB, 'src'), '.tsx')) {
    const rel = relative(WEB, f);
    const src = readFileSync(f, 'utf8');
    for (const l of dialogsInP(src, rel)) nested.push(`${rel}:${l}`);
    for (const n of clientValues(rel, src, read)) refs.push(`${rel}: ${n}`);
    if (!ROUTE.test(basename(f))) for (const n of new Set(componentNames(src, rel))) byName.set(n, [...(byName.get(n) ?? []), rel]);
    if (!WIDTH_EXEMPT.test(rel)) for (const b of fixedWidths(src, 'tsx')) add(`${rel}|fixed-width|${createHash('sha1').update(b.text).digest('hex').slice(0, 12)}`, { where: `${rel}:${b.line}`, text: b.text });
  }
  for (const f of walk(join(WEB, 'src'), '.css')) {
    const rel = relative(WEB, f);
    if (WIDTH_EXEMPT.test(rel)) continue;
    for (const b of fixedWidths(readFileSync(f, 'utf8'), 'css')) add(`${rel}|fixed-width|${createHash('sha1').update(b.text).digest('hex').slice(0, 12)}`, { where: `${rel}:${b.line}`, text: b.text });
  }
  const code = new Map();
  for (const ext of ['.ts', '.tsx']) for (const f of walk(join(WEB, 'src'), ext)) code.set(f, readFileSync(f, 'utf8'));
  for (const c of clockReads(code, join(WEB, 'src'))) add(`${relative(WEB, c.file)}|clock-in-render|${c.component}`, { where: `${relative(WEB, c.file)}:${c.line}`, text: `${c.component} reads ${c.text}` });
  for (const [n, files] of byName) if (files.length > 1) add(`owner|${n}`, { where: files.join(', '), text: `${n} is defined in ${files.length} files` });
  // the baseline counts: an owner entry by files, a width entry by occurrences
  const count = (k, v) => (k.startsWith('owner|') ? v[0].text.match(/in (\d+) files/)[1] * 1 : v.length);
  const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
  if (process.argv.includes('--update')) {
    const keep = [...found.entries()].filter(([k]) => process.argv.includes('--init') || k in base);
    writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(keep.sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, Math.min(count(k, v), process.argv.includes('--init') ? Infinity : base[k])])), null, 1) + '\n');
    console.log(`component-rules: baseline written, ${keep.length} entries`);
    process.exit(0);
  }
  if (process.argv.includes('--list')) for (const [k, v] of found) for (const b of v) console.log(`${b.where}  ${k.split('|')[k.startsWith('owner|') ? 0 : 1]}  ${b.text}`);
  if (nested.length) { console.error(`${nested.join('\n')}\n\ncomponent-rules: a dialog inside a paragraph (dialog-in-p). Make the <p> a <div>.`); process.exit(1); }
  const wrong = badNesting(code, join(WEB, 'src'));
  if (wrong.length) { console.error(`${wrong.map((w) => `${relative(WEB, w.file)}:${w.line}  ${w.component}: ${w.text}`).join('\n')}\n\ncomponent-rules: an element where the browser does not allow it (html-nesting): React draws the page again (#418). Make the <p> a <div>, or move the inner part out.`); process.exit(1); }
  if (refs.length) { console.error(`${refs.join('\n')}\n\ncomponent-rules: a server file imports a value from a 'use client' file (client-value). Move the value to a plain .ts file.`); process.exit(1); }
  const fresh = [...found].filter(([k, v]) => count(k, v) > (base[k] ?? 0));
  if (fresh.length) {
    for (const [k, v] of fresh) console.error(`${v.map((b) => b.where).join(' | ')}  ${k.startsWith('owner|') ? 'owner' : k.split('|')[1]}  ${v[0].text}`);
    console.error(`\ncomponent-rules: ${fresh.length} new breach(es) (REQ-1234). One owner per component: import the shared one (src/components, src/components/ui,`
      + ` src/features/admin/ui.tsx) or give a really different part its own specific name. Layouts adapt from 320px: no fixed width of ${MIN_FIXED_PX}px or more (use max-width, min(), %, grid), or mark a scroll box "adaptive-allow: reason".`
      + ' A clock-in-render: take the server\'s clock and useNow(now) (src/lib/use-toronto-now.ts), or name the timeZone.');
    process.exit(1);
  }
  const owners = [...found.keys()].filter((k) => k.startsWith('owner|')).length;
  const clocks = [...found.keys()].filter((k) => k.includes('|clock-in-render|')).length;
  const stale = Object.keys(base).filter((k) => !found.has(k)).length;
  console.log(`component-rules: ok (${owners} components still defined twice ${clocks} components that read the clock while rendering and ${found.size - owners - clocks} fixed widths in the baseline${stale ? `, ${stale} fixed: run with --update to shrink it` : ''})`);
}
