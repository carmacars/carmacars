#!/usr/bin/env node
// REQ-328: the phone app's design rules (docs/style-guide.md, "The phone app") as a check over every screen (app/, src/):
//   colour  a colour written in a screen (hex, rgb, hsl, or a name in a colour property); colours come from src/theme.ts
//   font    a font family by name, or a fontWeight (Inter's weights are font files: font.semi, never a weight)
//   size    a font size as a number; sizes come from type or textSize in src/theme.ts
//   touch   a Pressable, Touchable or Button whose own height or width, plus its hitSlop, is under 44 points
//   corner  a corner that is not the kit's (0, 4, 6, 12, 16, a pill) nor a circle (half its own box)
//   slow    a movement over 300 ms, outside a loop
// It reads the code, not the drawn screen: a control that states no size, or takes it from another file, is not judged.
// A line (or the line above it) with "style-allow: reason" is let through.
// style-rules.baseline.json holds the breaches from before the rule, counted by file, rule and value. It only shrinks:
//   node scripts/style-rules.mjs            fails on a breach that is not in the baseline
//   node scripts/style-rules.mjs --list     prints every breach, the known ones too
//   node scripts/style-rules.mjs --update   takes the fixed ones out of the baseline (it never adds one)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(APP, 'scripts/style-rules.baseline.json');
// only the parser is needed: the app's own TypeScript, or the website's when the app's packages are not installed
const need = (dir) => { try { return createRequire(path.join(dir, 'package.json'))('typescript'); } catch { return null; } };
const ts = need(APP) ?? need(path.resolve(APP, '../../web'));
if (!ts) { console.error('style-rules: needs typescript, run npm ci here or in web'); process.exit(1); }

/** Where values are defined: the tokens, the generated copy of the site's CSS and the app's look over it. Home Screen
 *  widgets run on their own, outside the app, and cannot read the theme. */
const TOKENS = /^src\/(theme\.ts|ui\/screen\/(css\.gen|app-skin)\.ts|widgets\/)/;
/** Colours that are a picture or data, not the kit: as the website's exemptions (docs/style-guide.md, REQ-151). */
const COLOUR_EXEMPT = new Map(Object.entries({
  'src/ui/book/games/kinds.tsx': 'game art', 'src/ui/book/games/GameSheet.tsx': 'game art', 'src/ui/clients/smisc/games.tsx': 'game art',
  'src/ui/clients/ops/MapView.tsx': 'the dark live map', 'src/ui/clients/smisc/VisitorPulse.tsx': 'the dark live map', 'src/ui/clients/smisc/rules.ts': 'live map pins',
  'src/ui/clients/cars/tracking.tsx': 'the dark tracker screen', 'src/ui/clients/cars/tracking-model.ts': 'the dark tracker screen',
  'src/ui/clients/cars/supply.tsx': 'car paint swatches', 'src/ui/clients/owners/vin-entry.tsx': 'car paint swatches',
  'src/ui/clients/people/PartnerFields.tsx': 'field kinds on a PDF', 'src/ui/clients/people/PdfLayoutEditor.tsx': 'field kinds on a PDF',
  'src/ui/clients/marketing/_social.ts': 'a picture to post', 'src/ui/screen/css.ts': 'reads CSS colours', 'src/ui/screen/place.ts': 'reads CSS colours'
}));
const CORNERS = new Set([0, 4, 6, 12, 16, 999]);
const MIN_TOUCH = 44, MAX_MS = 300, BUTTON_SLOP = 4; // kit.tsx Button adds hitSlop 4 by itself

const bare = (e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isJsxExpression(e))) e = e.expression; return e; };
const num = (e) => { e = bare(e); return e && ts.isNumericLiteral(e) ? Number(e.text) : undefined; };
/** the values an expression can take: both sides of a ?: and what follows && */
const values = (e) => {
  e = bare(e); if (!e) return [];
  if (ts.isConditionalExpression(e)) return [...values(e.whenTrue), ...values(e.whenFalse)];
  if (ts.isBinaryExpression(e) && ['&&', '||', '??'].includes(e.operatorToken.getText())) return e.operatorToken.getText() === '&&' ? values(e.right) : [...values(e.left), ...values(e.right)];
  return [e];
};
const nameOf = (n) => (n.name && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) ? n.name.text : '');

/** The breaches of one file: [{ rule, line, value, text }]. */
export function breaches(src, rel) {
  if (TOKENS.test(rel)) return [];
  const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = src.split('\n'), out = [];
  const add = (rule, node, value) => {
    const i = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    if (/style-allow: \S/.test(lines[i]) || /style-allow: \S/.test(lines[i - 1] ?? '')) return;
    out.push({ rule, line: i + 1, value, text: lines[i].trim() });
  };
  // the file's own style objects: StyleSheet.create({ row: {...} }) as s.row, and const row = {...} as row
  const styles = new Map();
  const collect = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const v = bare(n.initializer);
      if (ts.isObjectLiteralExpression(v)) styles.set(n.name.text, v);
      if (ts.isCallExpression(v) && /StyleSheet\.create$/.test(v.expression.getText(sf)) && v.arguments[0] && ts.isObjectLiteralExpression(v.arguments[0]))
        for (const p of v.arguments[0].properties) if (ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(bare(p.initializer))) styles.set(`${n.name.text}.${nameOf(p)}`, bare(p.initializer));
    }
    ts.forEachChild(n, collect);
  };
  collect(sf);
  /** the sizes a style always has (what comes with && or ?: is left out); a size that is not a plain number clears it */
  const box = (e, b = {}) => {
    e = bare(e); if (!e) return b;
    if (ts.isArrowFunction(e)) return ts.isBlock(e.body) ? b : box(e.body, b);
    if (ts.isArrayLiteralExpression(e)) { for (const x of e.elements) box(x, b); return b; }
    if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) { const o = styles.get(e.getText(sf)); return o ? box(o, b) : b; }
    if (ts.isObjectLiteralExpression(e)) for (const p of e.properties) {
      if (ts.isSpreadAssignment(p)) box(p.expression, b);
      else if (ts.isPropertyAssignment(p) && /^(minH|h)eight$|^(minW|w)idth$/.test(nameOf(p))) b[nameOf(p)] = num(p.initializer) || undefined; // 0 is flexbox's "may shrink", not a size
    }
    return b;
  };
  const looped = (n) => { for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && /\bloop$|withRepeat$/.test(p.expression.getText(sf))) return true; return false; };

  const property = (key, value, node, owner) => {
    if (/colou?r$|^(fill|stroke|tint)$/i.test(key) && !COLOUR_EXEMPT.has(rel))
      for (const v of values(value)) if (ts.isStringLiteralLike(v) && /^(white|black|red|green|blue|gr[ae]y|orange|yellow|pink|purple|brown)$/i.test(v.text)) add('colour', v, v.text);
    if (key === 'fontFamily') for (const v of values(value)) if (ts.isStringLiteralLike(v)) add('font', v, v.text);
    if (key === 'fontWeight') add('font', node, 'fontWeight');
    if (key === 'fontSize') for (const v of values(value)) if (num(v) !== undefined) add('size', v, String(num(v)));
    if (key === 'duration') for (const v of values(value)) if (num(v) > MAX_MS && !looped(node)) add('slow', v, `${num(v)} ms`);
    if (/^border\w*Radius$/.test(key)) for (const v of values(value)) {
      const r = num(v); if (r === undefined || CORNERS.has(r)) continue;
      const b = owner ? box(owner) : {};
      if ([b.width, b.height, b.minWidth, b.minHeight].some((x) => x !== undefined && r >= x / 2)) continue; // a circle or a full round end
      add('corner', v, String(r));
    }
  };
  const visit = (n) => {
    if (ts.isPropertyAssignment(n)) property(nameOf(n), n.initializer, n, n.parent);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left)) property(n.left.name.text, n.right, n, null);
    if (ts.isJsxAttribute(n) && n.initializer) property(n.name.getText(sf), n.initializer, n, null);
    if ((ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) && !COLOUR_EXEMPT.has(rel)) {
      const s = ts.isTemplateExpression(n) ? n.getText(sf).slice(1, -1) : n.text;
      const m = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s) ?? /\b(?:rgb|hsl)a?\([^)]*\)/i.exec(s);
      if (m) add('colour', n, m[0]);
    }
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /^(Animated\.?)?Pressable$|^Touchable\w+$|^Button$/.test(n.tagName.getText(sf))) {
      const at = (k) => n.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === k)?.initializer;
      const slopOf = bare(at('hitSlop'));
      const side = (keys) => { // hitSlop on two sides together; a slop that cannot be read is taken as enough
        if (!slopOf) return n.tagName.getText(sf) === 'Button' ? BUTTON_SLOP * 2 : 0;
        if (num(slopOf) !== undefined) return num(slopOf) * 2;
        if (!ts.isObjectLiteralExpression(slopOf)) return Infinity;
        return keys.reduce((t, k) => { const p = slopOf.properties.find((x) => ts.isPropertyAssignment(x) && nameOf(x) === k); return t + (p ? num(p.initializer) ?? Infinity : 0); }, 0);
      };
      const b = box(at('style'));
      const tall = Math.max(b.height ?? -1, b.minHeight ?? -1), wide = Math.max(b.width ?? -1, b.minWidth ?? -1);
      const h = tall < 0 ? Infinity : tall + side(['top', 'bottom']), w = wide < 0 ? Infinity : wide + side(['left', 'right']);
      if (Math.min(h, w) < MIN_TOUCH) add('touch', n, h < MIN_TOUCH ? `${h} high` : `${w} wide`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.tsx?$/.test(e.name) && !/\.(test|deps-test|d)\.tsx?$/.test(e.name)) yield p;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = new Map(); // file|rule|value -> breaches
  for (const top of ['app', 'src']) for (const f of files(path.join(APP, top))) {
    const rel = path.relative(APP, f).split(path.sep).join('/');
    for (const b of breaches(readFileSync(f, 'utf8'), rel)) { const k = `${rel}|${b.rule}|${b.value}`; found.set(k, [...(found.get(k) ?? []), { ...b, file: rel }]); }
  }
  const first = !existsSync(BASELINE);
  const base = first ? {} : JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (process.argv.includes('--update')) {
    const keep = [...found].filter(([k]) => first || k in base).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, first ? v.length : Math.min(v.length, base[k])]);
    writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(keep), null, 1) + '\n');
    console.log(`style-rules: baseline written, ${keep.reduce((t, [, n]) => t + n, 0)} known breaches`);
    process.exit(0);
  }
  if (process.argv.includes('--list')) for (const v of found.values()) for (const b of v) console.log(`${b.file}:${b.line}  ${b.rule}  ${b.value}`);
  const fresh = [...found].filter(([k, v]) => v.length > (base[k] ?? 0));
  if (fresh.length) {
    for (const [k, v] of fresh) console.error(`${v[0].file}:${v.map((b) => b.line).join(',')}  ${v[0].rule}  ${v[0].value}${base[k] ? ` (${v.length}, ${base[k]} known)` : ''}  ${v[0].text.slice(0, 120)}`);
    console.error(`style-rules: ${fresh.length} new breach(es). docs/style-guide.md, "The phone app": colours, fonts and sizes from src/theme.ts (color, font, type, textSize); 44 points to touch; the kit's corners (radius); 300 ms or less (motion).`);
    process.exit(1);
  }
  const by = {}; for (const v of found.values()) by[v[0].rule] = (by[v[0].rule] ?? 0) + v.length;
  const stale = Object.entries(base).filter(([k, n]) => (found.get(k)?.length ?? 0) < n).length;
  console.log(`style-rules: no new breach (known, to fix: ${Object.entries(by).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'})${stale ? `; ${stale} fixed, run --update to take them out of the baseline` : ''}`);
}
