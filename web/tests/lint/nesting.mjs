// REQ-1302: the html-nesting rule of component-rules.mjs. A browser closes a <p> at the first block element inside it, and
// drops a <form> in a <form>, an <a> in an <a> and a <button> in a <button>: the page then differs from the one React wrote,
// and React draws it again (#418: My pay had Sign out, a form, in a paragraph). It also sends an inner form's submit to the
// outer one. The breach is often in two files (a component that draws a form, used inside a <p>), so this follows the
// components, and the props a component draws inside such an element. The way out: a <div> for the <p>, or the part moved out.
// Not counted: a part shown only after a tap (behind a useState that starts empty) inside a <p>; a portal.
import ts from 'typescript';
import { dirname, join, resolve } from 'node:path';

const BLOCK = new Set('address article aside blockquote details dialog div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre search section table ul'.split(' '));
const ALONE = ['a', 'form', 'button'];

/** files: Map of absolute path to source text (.tsx). root: the folder '@/' stands for. Returns [{ file, line, component, text }]. */
export function badNesting(files, root) {
  const sfs = new Map([...files].filter(([f]) => f.endsWith('.tsx')).map(([f, s]) => [f, ts.createSourceFile(f, s, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)]));
  const target = (from, spec) => {
    const b = spec.startsWith('@/') ? join(root, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
    return b && ['', '.tsx', '/index.tsx'].map((e) => b + e).find((p) => sfs.has(p));
  };
  const imports = new Map(), comps = new Map(), slots = new Map(), memo = new Map();
  const isEl = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);
  const tagOf = (n, sf) => (ts.isJsxElement(n) ? n.openingElement : n).tagName.getText(sf);
  const nameOf = (n, sf) => (ts.isFunctionLike(n) && n.body ? n.name?.getText(sf) ?? (ts.isVariableDeclaration(n.parent) ? n.parent.name.getText(sf) : null) : null);
  const portal = (n, sf) => ts.isCallExpression(n) && /createPortal$/.test(n.expression.getText(sf));
  for (const [f, sf] of sfs) {
    const m = new Map();
    for (const st of sf.statements) {
      const named = ts.isImportDeclaration(st) ? st.importClause?.namedBindings : ts.isExportDeclaration(st) && st.moduleSpecifier ? st.exportClause : null;
      const r = st.moduleSpecifier && target(f, st.moduleSpecifier.text);
      if (r && named && (ts.isNamedImports(named) || ts.isNamedExports(named))) for (const e of named.elements) m.set(e.name.text, [r, (e.propertyName ?? e.name).text]);
    }
    imports.set(f, m);
    const visit = (n) => { const name = nameOf(n, sf); if (name && /^[A-Z]/.test(name)) comps.set(`${f}#${name}`, { f, n }); ts.forEachChild(n, visit); };
    visit(sf);
  }
  const keyOf = (f, id, depth = 0) => { if (comps.has(`${f}#${id}`)) return `${f}#${id}`; const i = imports.get(f)?.get(id); return i && depth < 4 ? keyOf(i[0], i[1], depth + 1) : null; };
  // states that start empty: what they show is not in the server's page
  const emptyStates = (fn, sf) => {
    const out = new Set();
    const visit = (n) => {
      if (ts.isVariableDeclaration(n) && ts.isArrayBindingPattern(n.name) && n.initializer && ts.isCallExpression(n.initializer) && /^(React\.)?useState$/.test(n.initializer.expression.getText(sf))
        && (!n.initializer.arguments.length || /^(null|false|undefined|''|\{\}|\[\])$/.test(n.initializer.arguments[0].getText(sf)))) out.add(n.name.elements[0]?.name?.getText(sf));
      ts.forEachChild(n, visit);
    };
    visit(fn);
    return out;
  };
  const later = (n, sf, states) => { const p = ts.isParenthesizedExpression(n.parent) ? n.parent.parent : n.parent;
    return ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && [...p.left.getText(sf).matchAll(/(!?)\b([a-z]\w*)/gi)].some((x) => !x[1] && states.has(x[2])); };
  /** The elements a component draws: tag -> { at, later }. */
  const draws = (key, stack = []) => {
    if (memo.has(key)) return memo.get(key);
    if (stack.includes(key)) return new Map();
    const { f, n } = comps.get(key), sf = sfs.get(f), out = new Map(), states = emptyStates(n, sf);
    const put = (t, v) => { if (!out.has(t) || (out.get(t).later && !v.later)) out.set(t, v); };
    const visit = (x, hid) => {
      if (portal(x, sf) || (x !== n && comps.get(`${f}#${nameOf(x, sf)}`)?.n === x)) return;
      let h = hid;
      if (isEl(x)) {
        h = hid || later(x, sf, states);
        const t = tagOf(x, sf), k = /^[A-Z]/.test(t) && keyOf(f, t);
        if (/^[a-z]/.test(t) || t === 'Link') put(t === 'Link' ? 'a' : t, { later: h });
        else if (k) for (const [a, b] of draws(k, [...stack, key])) put(a, { later: h || b.later });
      }
      ts.forEachChild(x, (y) => visit(y, h));
    };
    ts.forEachChild(n, (x) => visit(x, false));
    if (!stack.length) memo.set(key, out);
    return out;
  };
  // the props a component draws inside a <p>, <a>, <form> or <button>
  for (const [key, { f, n }] of comps) {
    const sf = sfs.get(f), first = n.parameters?.[0];
    if (!first) continue;
    const local = new Map(ts.isObjectBindingPattern(first.name) ? first.name.elements.map((e) => [e.name.getText(sf), (e.propertyName ?? e.name).getText(sf)]) : []);
    const s = new Map();
    const leaves = (y, inside) => {
      if (ts.isConditionalExpression(y)) { leaves(y.whenTrue, inside); leaves(y.whenFalse, inside); }
      else if (ts.isBinaryExpression(y)) leaves(y.right, inside);
      else if (ts.isParenthesizedExpression(y)) leaves(y.expression, inside);
      else if (ts.isIdentifier(y) && local.has(y.text)) { const p = local.get(y.text); s.set(p, new Set([...(s.get(p) ?? []), ...inside])); }
    };
    const visit = (x, inside) => {
      let a = inside;
      if (ts.isJsxAttribute(x)) a = [];
      if (ts.isJsxElement(x)) { const t = tagOf(x, sf) === 'Link' ? 'a' : tagOf(x, sf); if (t === 'p' || ALONE.includes(t)) a = [...a, t]; }
      if (ts.isJsxExpression(x) && x.expression && a.length && !ts.isJsxAttribute(x.parent)) leaves(x.expression, a);
      ts.forEachChild(x, (y) => visit(y, a));
    };
    visit(n.body, []);
    if (s.size) slots.set(key, s);
  }
  const found = [];
  for (const [f, sf] of sfs) {
    const visit = (x, inside, component) => {
      let a = inside;
      const name = nameOf(x, sf); const c = name && /^[A-Z]/.test(name) ? name : component;
      if (portal(x, sf)) a = new Set();
      const slot = (el, prop) => { const t = el.tagName.getText(sf), k = /^[A-Z]/.test(t) && keyOf(f, t); return (k && slots.get(k)?.get(prop)) || []; };
      if (ts.isJsxAttribute(x)) a = new Set(slot(x.parent.parent, x.name.getText(sf)));
      else if (x.parent && ts.isJsxElement(x.parent) && x !== x.parent.openingElement) a = new Set([...a, ...slot(x.parent.openingElement, 'children')]);
      if (isEl(x)) {
        const t = tagOf(x, sf), k = /^[A-Z]/.test(t) && keyOf(f, t);
        const tags = /^[a-z]/.test(t) ? [[t, { later: false }]] : t === 'Link' ? [['a', { later: false }]] : k ? [...draws(k)] : [];
        for (const [g, how] of tags) {
          const out = a.has('p') && BLOCK.has(g) && !how.later ? 'p' : ALONE.includes(g) && a.has(g) ? g : null;
          if (out) { found.push({ file: f, line: sf.getLineAndCharacterOfPosition(x.getStart(sf)).line + 1, component: c ?? 'default', text: `<${t}>${t === g ? '' : ` draws a <${g}>`} inside a <${out}>` }); break; }
        }
        if (/^[a-z]/.test(t) || t === 'Link') a = new Set([...a, t === 'Link' ? 'a' : t]);
      }
      ts.forEachChild(x, (y) => visit(y, a, c));
    };
    visit(sf, new Set(), null);
  }
  return found;
}
