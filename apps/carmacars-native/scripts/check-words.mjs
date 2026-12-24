#!/usr/bin/env node
// REQ-1281: words outside a <Text> close the app on a phone ("Text strings must be rendered within a <Text> component"), and
// a browser or a type check never says so. This reads every screen with the types: a string or a number that is a direct
// child of a View, a card or another box fails. A count in front of && counts too ({n && <X/>} draws 0).
// Boxes that put their own words in a Text themselves (TEXTY, and any component whose first element is one) are fine.
import ts from 'typescript';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.check.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(String(d.messageText)); } });
const program = ts.createProgram(cfg.fileNames, cfg.options);
const check = program.getTypeChecker();
const TEXTY = /^(Text|Animated\.Text|SvgText|TSpan|Small|Words)$/;
/** the first element a component draws, following it to its definition: a Text, or a box */
const seen = new Map();
function texty(tag, sf) {
  const name = tag.getText(sf);
  if (TEXTY.test(name)) return true;
  if (/^[a-z]/.test(name)) return false;
  let sym = check.getSymbolAtLocation(tag); if (!sym) return false;
  if (sym.flags & ts.SymbolFlags.Alias) sym = check.getAliasedSymbol(sym);
  if (seen.has(sym)) return seen.get(sym);
  seen.set(sym, false);
  const d = sym.valueDeclaration;
  if (!d || d.getSourceFile().isDeclarationFile) return false;
  // where the component puts its children: inside a Text, or not
  let ok = null;
  const visit = (n) => {
    if (ts.isJsxExpression(n) && n.expression && /^(props\.)?children$|\bchildren\b/.test(n.expression.getText()) && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      let p = n.parent; while (p && ts.isJsxFragment(p)) p = p.parent;
      if (p && ts.isJsxElement(p)) { const t = texty(p.openingElement.tagName, p.getSourceFile()); ok = ok === null ? t : ok && t; }
    }
    ts.forEachChild(n, visit);
  };
  visit(d);
  seen.set(sym, ok === true);
  return ok === true;
}
// a ReactNode (it can be a bigint) is a box's own children or slot: the words are judged where they are written, at the caller
const node = (t) => t.isUnion() && t.types.some((x) => x.flags & ts.TypeFlags.BigIntLike);
const wordType = (t) => !node(t) && (t.isUnion() ? t.types.some(wordType) : !!(t.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike)) && !(t.isStringLiteral() && t.value === ''));
const isFragment = (n) => ts.isJsxFragment(n) || (ts.isJsxElement(n) && n.openingElement.tagName.getText() === 'Fragment');
/** the element a fragment's words land in, or null when the fragment is handed on (a prop, a returned value) */
function holder(n) {
  let p = n.parent;
  while (p && !(ts.isJsxElement(p) && !isFragment(p))) { if (ts.isJsxAttribute(p) || ts.isReturnStatement(p) || ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p)) return null; p = p.parent; }
  return p ?? null;
}
const bad = [];
for (const sf of program.getSourceFiles()) {
  const rel = path.relative(root, sf.fileName);
  if (sf.isDeclarationFile || rel.startsWith('..') || rel.includes('node_modules') || !rel.endsWith('.tsx')) continue;
  const visit = (n) => {
    const holds = ts.isJsxElement(n) && !isFragment(n) ? n : ts.isJsxFragment(n) || ts.isJsxElement(n) ? holder(n) : null;
    if (holds && !texty(holds.openingElement.tagName, sf)) {
      for (const c of n.children) {
        const words = ts.isJsxText(c) ? c.text.trim() !== '' : ts.isJsxExpression(c) && c.expression ? wordType(check.getTypeAtLocation(c.expression)) : false;
        if (words) bad.push(`${rel}:${sf.getLineAndCharacterOfPosition(c.getStart()).line + 1} <${holds.openingElement.tagName.getText()}> ${c.getText().replace(/\s+/g, ' ').slice(0, 110)}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
if (bad.length) { console.error(`check-words: ${bad.length} place(s) draw words outside a Text, which closes the app on a phone:\n${bad.join('\n')}`); process.exit(1); }
console.log('check-words: every word in the app is inside a Text');
