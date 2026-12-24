// REQ-1302: the clock-in-render rule of component-rules.mjs. The server draws a page in UTC at one second, the browser draws it
// again in its own zone some seconds (or, on a slow phone, a minute) later. A client component that reads the clock, a random
// value or the browser's zone while it renders can say something else the second time, and React then draws the page again
// (#418: the lead pages, the calendar for staff abroad). This finds those reads, also through helper functions
// (age(iso, now = Date.now()) called without now). The way out: the server passes its clock down and useNow(now)
// (src/lib/use-toronto-now.ts) takes over after hydration; a date format names its timeZone.
// Not counted: effects, handlers, callbacks, and a line with suppressHydrationWarning.
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const LATER = /^(React\.)?(useEffect|useLayoutEffect|useCallback|setTimeout|setInterval|requestAnimationFrame)$/;
const INLINE = /(\.(map|filter|some|every|find|findIndex|sort|reduce|flatMap|forEach)|^(React\.)?(useState|useMemo|useReducer))$/;
const isClient = (src) => /^\s*(\/\/.*\n\s*|\/\*[\s\S]*?\*\/\s*)*['"]use client/.test(src);

/** files: Map of absolute path to source text. root: the folder '@/' stands for. Returns [{ file, line, component, text }]. */
export function clockReads(files, root) {
  const sfs = new Map([...files].map(([f, s]) => [f, ts.createSourceFile(f, s, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)]));
  const target = (from, spec) => {
    const b = spec.startsWith('@/') ? join(root, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
    return b && ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((e) => b + e).find((p) => sfs.has(p));
  };
  // the client modules: 'use client' files and all they import
  const client = new Set([...files].filter(([, s]) => isClient(s)).map(([f]) => f));
  const queue = [...client];
  while (queue.length) {
    const f = queue.pop();
    for (const st of sfs.get(f).statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || st.importClause?.isTypeOnly) continue;
      const r = target(f, st.moduleSpecifier.text);
      if (r && !client.has(r) && !/^\s*['"]use server/.test(files.get(r))) { client.add(r); queue.push(r); }
    }
  }
  const clocks = new Map(); // "file#function" -> { needs: how many arguments make it safe, or Infinity }
  const keyOf = (f, id) => {
    for (const st of sfs.get(f).statements) {
      const b = ts.isImportDeclaration(st) && st.importClause?.namedBindings;
      if (b && ts.isNamedImports(b)) for (const e of b.elements) if (e.name.text === id) { const r = target(f, st.moduleSpecifier.text); return r && `${r}#${(e.propertyName ?? e.name).text}`; }
    }
    return `${f}#${id}`;
  };
  const reads = (fn, f) => {
    const sf = sfs.get(f), out = [];
    const visit = (n) => {
      if (n !== fn && ts.isFunctionLike(n) && !(ts.isCallExpression(n.parent) && INLINE.test(n.parent.expression.getText(sf)))) return;
      if (ts.isCallExpression(n) && LATER.test(n.expression.getText(sf))) return;
      if (ts.isJsxAttribute(n) && /^on[A-Z]/.test(n.name.getText(sf))) return;
      let hit = ts.isNewExpression(n) && n.expression.getText(sf) === 'Date' && !n.arguments?.length;
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const t = n.expression.getText(sf);
        if (/^(Date\.now|Math\.random|crypto\.randomUUID|performance\.now)$/.test(t)) hit = true;
        if (/(\.toLocale(Date|Time)String|^Intl\.DateTimeFormat)$/.test(t) && !/timeZone/.test(n.getText(sf))) hit = true;
        if (ts.isIdentifier(n.expression)) { const c = clocks.get(keyOf(f, t)); if (c && !(n.arguments?.length >= c.needs)) hit = true; }
      }
      if (hit) { const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line; out.push({ line: line + 1, text: n.getText(sf).replace(/\s+/g, ' ').slice(0, 80), row: sf.text.split('\n')[line] }); }
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(fn, visit);
    return out;
  };
  const fns = [];
  for (const [f, sf] of sfs) {
    const visit = (n) => {
      const name = ts.isFunctionLike(n) && n.body ? n.name?.getText(sf) ?? (ts.isVariableDeclaration(n.parent) ? n.parent.name.getText(sf) : null) : null;
      if (name) fns.push({ f, name, n });
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  // helpers that read the clock when called, and helpers of helpers (four deep is more than the code has)
  for (let i = 0; i < 4; i++) for (const { f, name, n } of fns) {
    if (/^([A-Z]|use[A-Z])/.test(name) || clocks.has(`${f}#${name}`) || !reads(n, f).length) continue;
    const at = n.parameters.findLastIndex((p) => p.initializer && /new Date\(\)|Date\.now\(\)/.test(p.initializer.getText(sfs.get(f))));
    clocks.set(`${f}#${name}`, { needs: at >= 0 && !reads(n.body, f).length ? at + 1 : Infinity });
  }
  return fns.filter(({ f, name }) => client.has(f) && /^([A-Z]|use[A-Z])/.test(name))
    .flatMap(({ f, name, n }) => reads(n, f).filter((r) => !/suppressHydrationWarning/.test(r.row)).map((r) => ({ file: f, line: r.line, component: name, text: r.text })));
}
