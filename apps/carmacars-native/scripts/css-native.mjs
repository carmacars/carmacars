#!/usr/bin/env node
// REQ-844: the website's own styles for the app's drawn portal pages. Reads every web/src/**/*.css and writes
// src/ui/screen/css.gen.ts: every rule whose selector is a chain of class or tag compounds (".adm .adm-tile",
// ".pt-card.is-warn", ".adm-hero h1"), as it applies at each screen width in WIDTHS: a 375 px phone, a large phone or one
// screen of a dual-screen phone (640), an iPad upright (768), an iPad on its side or a dual screen spanned (1024) and a
// large iPad (1280) (REQ-853: iPads and dual screens get the website's wider layouts). Per width, media rules are kept
// when they match it; hover, print, dark scheme and motion rules are left out; tokens, calc() and clamp() are worked out
// to numbers. Declarations become React Native style keys: a box part (v) and a text part (t, inherited by the text
// inside, as CSS inherits it). The renderer (render.tsx) matches rules by the element's tag, classes and ancestors.
//   node scripts/css-native.mjs          write the file
//   node scripts/css-native.mjs --check  fail when the file is not what the styles give (scripts/check-app.mjs runs it)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
const STYLES = join(APP, '../../web/src/styles');
const OUT = join(APP, 'src/ui/screen/css.gen.ts');
const csstree = createRequire(join(APP, 'package.json'))('css-tree');
// the widths the app styles for (one rule set each; the app takes the widest that fits its window, src/ui/screen/css.ts)
const WIDTHS = [375, 640, 768, 1024, 1280];
const VW = Number(process.argv.find((a) => a.startsWith('--vw='))?.slice(5) ?? 375), VH = VW < 700 ? 812 : 1024, REM = 16;

// ---------------------------------------------------------------- tokens (custom properties on :root and html)
// the kit's sheets first (tokens, then styles/), then the sheets kept beside their components (features/*/x.css)
const SRC = join(STYLES, '..');
const walkCss = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkCss(join(d, e.name)) : e.name.endsWith('.css') ? [join(d, e.name)] : []));
const rank = (f) => (f === join(STYLES, 'tokens.css') ? 0 : f.startsWith(STYLES) ? 1 : 2);
const files = walkCss(SRC).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
const sheets = files.map((f) => ({ f, ast: csstree.parse(readFileSync(f, 'utf8'), { parseValue: false, parseCustomProperty: false }) }));
const vars = {};
const mediaOk = (prelude) => {
  const q = prelude.toLowerCase();
  if (/print|hover|pointer|prefers-color-scheme|prefers-reduced|prefers-contrast|orientation|forced-colors/.test(q)) return false;
  for (const m of q.matchAll(/min-width:\s*([\d.]+)(px|rem|em)/g)) if (+m[1] * (m[2] === 'px' ? 1 : REM) > VW) return false;
  for (const m of q.matchAll(/max-width:\s*([\d.]+)(px|rem|em)/g)) if (+m[1] * (m[2] === 'px' ? 1 : REM) < VW) return false;
  return true;
};
const walkRules = (ast, fn) => {
  const go = (list, ok) => list.forEach((n) => {
    if (n.type === 'Rule') { if (ok) fn(n); }
    else if (n.type === 'Atrule' && n.block) {
      const name = n.name.toLowerCase();
      if (name === 'media') go(n.block.children.toArray(), ok && mediaOk(csstree.generate(n.prelude)));
      else if (name === 'supports' || name === 'layer') go(n.block.children.toArray(), ok);
      // a container is never wider than the window: a query wider than the phone does not hold
      else if (name === 'container') go(n.block.children.toArray(), ok && mediaOk(csstree.generate(n.prelude ?? { type: 'Raw', value: '' })));
    }
  });
  go(ast.children.toArray(), true);
};
for (const { ast } of sheets) walkRules(ast, (r) => {
  const sel = csstree.generate(r.prelude).trim();
  if (!/^(:root|html)$/.test(sel) && !/^:root\s*,/.test(sel)) return;
  r.block.children.forEach((d) => { if (d.type === 'Declaration' && d.property.startsWith('--')) vars[d.property] = csstree.generate(d.value).trim(); });
});

// custom properties some rule sets on an element (not :root): their value depends on where the element is, so a
// declaration that reads one is kept as written ($raw) and worked out in the app against what the ancestors set ($set)
const scoped = new Set();
const firstSet = {}; // a scoped property's first value: a drawing's fill or stroke is worked out here, not in the app
for (const { ast } of sheets) walkRules(ast, (r) => {
  const sel = csstree.generate(r.prelude).trim();
  if (/^(:root|html)$/.test(sel)) return;
  r.block.children.forEach((d) => { if (d.type === 'Declaration' && d.property.startsWith('--')) { scoped.add(d.property); firstSet[d.property] ??= csstree.generate(d.value).trim(); } });
});
/** Root tokens worked out, custom properties set in place left as they are (the app resolves them where it draws). */
const partial = (v, depth = 0) => (depth > 12 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))*[^()]*))?\)/g, (all, k, fb) => (scoped.has(k) ? all : partial(vars[k] ?? fb ?? '', depth + 1))));
const RAW_OK = new Set(['color', 'background', 'background-color', 'border-color', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right']);
const readsScoped = (val) => [...val.matchAll(/var\(\s*(--[\w-]+)/g)].some((m) => scoped.has(m[1]));

// ---------------------------------------------------------------- values
const subst = (v, depth = 0) => (depth > 12 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))*[^()]*))?\)/g, (_, k, fb) => subst(vars[k] ?? fb ?? '', depth + 1)));
/** A length to px at 375 px wide (rem 16, em ~ 16, vw, vh), with calc/clamp/min/max; null when it is not a plain length. */
/** Grid tracks at the phone's width: a length in px, 'fr' (shares what is left) or 'auto' (its content's width). */
function tracks(val) {
  const out = [];
  for (const t of split(val)) {
    const mm = t.match(/^minmax\(\s*([^,]+),\s*(.+)\)$/);
    const top = (mm ? mm[2] : t).trim();
    if (/fr$/.test(top)) out.push('fr');
    else if (/^(auto|max-content|min-content|fit-content.*)$/.test(top)) out.push('auto');
    else { const w = len(top); if (typeof w !== 'number') return null; out.push(w); }
  }
  return out;
}
function len(raw) {
  const v = subst(String(raw)).trim();
  if (v === '0') return 0;
  if (/^-?[\d.]+%$/.test(v)) return v;
  let s = v.replace(/\bcalc\(/g, '(');
  const unit = (t) => t.replace(/(-?[\d.]+)(px|rem|em|vw|vh|dvh|svh|ch|ex|in|pt)?\b/g, (m, n, u) => String(+n * ({ px: 1, rem: REM, em: REM, vw: VW / 100, vh: VH / 100, dvh: VH / 100, svh: VH / 100, ch: 8, ex: 8, in: 96, pt: 4 / 3 }[u] ?? 1)));
  if (/[a-z%](?<!\d)/i.test(s.replace(/\b(clamp|min|max)\(/g, '').replace(/(-?[\d.]+)(px|rem|em|vw|vh|dvh|svh|ch|ex|in|pt)\b/g, '0'))) return null;
  s = unit(s).replace(/\bclamp\(/g, 'Math_clamp(').replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(');
  if (!/^[\d\s.+\-*/(),Mathclmpinax_]+$/.test(s)) return null;
  try { const n = Function('Math_clamp', `return (${s});`)((a, b, c) => Math.min(Math.max(a, b), c)); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; } catch { return null; }
}
const NAMED = { white: '#FFFFFF', black: '#000000', transparent: 'transparent', red: '#FF0000', inherit: null, currentcolor: null, initial: null, unset: null };
function col(raw) {
  const v = subst(String(raw)).trim();
  const low = v.toLowerCase();
  if (low in NAMED) return NAMED[low];
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v.toUpperCase();
  const m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (m) { const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? +m[4].slice(0, -1) / 100 : +m[4]; return `rgba(${+m[1]},${+m[2]},${+m[3]},${a})`; }
  // a grey of the design kit (oklch with no chroma: --k-border and its kin): lightness cubed, then the sRGB curve
  const grey = v.match(/^oklch\(\s*([\d.]+)(%?)\s+0\s+[\d.]+(?:\s*\/\s*([\d.]+%?))?\s*\)$/i);
  if (grey) {
    const y = (+grey[1] / (grey[2] ? 100 : 1)) ** 3; const n = Math.round(255 * Math.min(1, y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055));
    const a = grey[3] === undefined ? 1 : grey[3].endsWith('%') ? +grey[3].slice(0, -1) / 100 : +grey[3];
    return `rgba(${n},${n},${n},${a})`;
  }
  const mix = v.match(/^color-mix\(in \w+,\s*(#[0-9a-f]{3,8}|[a-z]+)\s+([\d.]+)%,\s*(#[0-9a-f]{3,8}|transparent|white|black)\s*\)$/i);
  if (mix) return blend(col(mix[1]), col(mix[3]), +mix[2] / 100);
  return null;
}
function rgb(c) { if (!c) return null; if (c === 'transparent') return [0, 0, 0, 0]; if (c.startsWith('rgba')) return c.slice(5, -1).split(',').map(Number); let h = c.slice(1); if (h.length <= 4) h = [...h].map((x) => x + x).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]; }
function blend(a, b, p) { const x = rgb(a), y = rgb(b); if (!x || !y) return null; const m = (i) => Math.round(x[i] * p + y[i] * (1 - p)); return `rgba(${m(0)},${m(1)},${m(2)},${Math.round((x[3] * p + y[3] * (1 - p)) * 100) / 100})`; }
const split = (v) => { const out = []; let d = 0, cur = ''; for (const ch of subst(v).trim()) { if (ch === '(') d++; if (ch === ')') d--; if (/\s/.test(ch) && !d) { if (cur) out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; };
const firstColor = (v) => { for (const p of subst(v).split(/,(?![^(]*\))|\s+(?![^(]*\))/)) { const c = col(p); if (c) return c; } return null; };
const WEIGHT = (w) => { const n = w === 'bold' ? 700 : w === 'normal' ? 400 : +w; return n >= 800 ? 'inter-display-800' : n >= 700 ? 'inter-display-700' : n >= 600 ? 'inter-600' : n >= 500 ? 'inter-500' : 'inter-400'; };

// ---------------------------------------------------------------- declarations to React Native keys
function decl(p, raw, v, t) {
  const val = subst(raw).replace(/\s*!important$/, '').trim();
  const L = (k, x = val) => { const n = len(x); if (n !== null) v[k] = n; };
  const box4 = (base, x) => { const parts = split(x).map(len); if (parts.some((n) => n === null)) return; const [a, b = a, c = a, d = b] = parts; Object.assign(v, { [`${base}Top`]: a, [`${base}Right`]: b, [`${base}Bottom`]: c, [`${base}Left`]: d }); };
  const border = (side, x) => {
    if (/^none$|^0$/.test(x)) { v[`border${side}Width`] = 0; return; }
    for (const part of split(x)) { const n = len(part); const c = col(part); if (c) v[`border${side}Color`] = c; else if (n !== null && typeof n === 'number') v[`border${side}Width`] = n; else if (/^(solid|dashed|dotted)$/.test(part) && !side) v.borderStyle = part; }
  };
  switch (p) {
    case 'color': { const c = col(val); if (c) t.color = c; break; }
    case 'background-color': { const c = col(val); if (c) v.backgroundColor = c; break; }
    case 'background': case 'background-image': {
      if (/gradient\(/.test(val)) { const c = firstColor(val.replace(/^[^(]*gradient\(\s*(to [\w ]+|[\d.]+deg|circle[^,]*|ellipse[^,]*),/, '(')); if (c) v.backgroundColor = c; v.$gradient = val.slice(0, 300); break; }
      if (/^none$/.test(val)) { if (p === 'background') v.backgroundColor = 'transparent'; break; }
      const c = firstColor(val); if (c) v.backgroundColor = c; break;
    }
    case 'padding': box4('padding', val); break;
    case 'margin': if (!/auto/.test(val)) box4('margin', val); break;
    case 'padding-top': case 'padding-right': case 'padding-bottom': case 'padding-left':
    case 'margin-top': case 'margin-right': case 'margin-bottom': case 'margin-left':
      L(p.replace(/-(\w)/g, (_, c) => c.toUpperCase())); break;
    case 'padding-inline': { const [a, b = a] = split(val).map(len); if (a !== null && b !== null) Object.assign(v, { paddingLeft: a, paddingRight: b }); break; }
    case 'padding-block': { const [a, b = a] = split(val).map(len); if (a !== null && b !== null) Object.assign(v, { paddingTop: a, paddingBottom: b }); break; }
    case 'margin-inline': { if (/auto/.test(val)) break; const [a, b = a] = split(val).map(len); if (a !== null && b !== null) Object.assign(v, { marginLeft: a, marginRight: b }); break; }
    case 'margin-block': { const [a, b = a] = split(val).map(len); if (a !== null && b !== null) Object.assign(v, { marginTop: a, marginBottom: b }); break; }
    case 'margin-block-start': L('marginTop'); break; case 'margin-block-end': L('marginBottom'); break;
    case 'padding-block-start': L('paddingTop'); break; case 'padding-block-end': L('paddingBottom'); break;
    case 'gap': { const [a, b = a] = split(val).map(len); if (typeof a === 'number') v.rowGap = a; if (typeof b === 'number') v.columnGap = b; break; }
    case 'row-gap': L('rowGap'); break; case 'column-gap': L('columnGap'); break;
    case 'border': border('', val); break;
    case 'border-top': border('Top', val); break; case 'border-bottom': border('Bottom', val); break;
    case 'border-left': case 'border-inline-start': border('Left', val); break; case 'border-right': case 'border-inline-end': border('Right', val); break;
    case 'border-color': { const c = col(val); if (c) v.borderColor = c; break; }
    case 'border-width': L('borderWidth'); break;
    case 'border-style': if (/^(solid|dashed|dotted)$/.test(val)) v.borderStyle = val; break;
    case 'border-radius': { const r = split(val)[0]; const n = r === '50%' ? 999 : len(r); if (typeof n === 'number') v.borderRadius = Math.min(n, 999); break; }
    case 'display':
      if (val === 'none') v.display = 'none';
      else if (/flex/.test(val)) { v.$flex = true; }
      else if (/grid/.test(val)) { v.$grid = true; }
      else if (val === 'block') { v.$block = true; }
      else { v.$shown = true; }
      break;
    case 'flex-direction': v.flexDirection = val.startsWith('column') ? 'column' : 'row'; break;
    case 'flex-wrap': v.flexWrap = val === 'wrap' ? 'wrap' : 'nowrap'; break;
    case 'flex-flow': for (const x of split(val)) { if (/^(row|column)/.test(x)) v.flexDirection = x.startsWith('column') ? 'column' : 'row'; if (x === 'wrap') v.flexWrap = 'wrap'; } break;
    case 'align-items': { const m = { center: 'center', 'flex-start': 'flex-start', start: 'flex-start', 'flex-end': 'flex-end', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' }[val]; if (m) v.alignItems = m; break; }
    // a grid cell's own alignment across its column: the app draws one-column grids as a column, where that is alignSelf
    case 'justify-self': { const m = { center: 'center', start: 'flex-start', end: 'flex-end', stretch: 'stretch' }[val]; if (m) v.alignSelf = m; break; }
    case 'align-self': { const m = { center: 'center', start: 'flex-start', 'flex-start': 'flex-start', end: 'flex-end', 'flex-end': 'flex-end', stretch: 'stretch' }[val]; if (m) v.alignSelf = m; break; }
    case 'justify-content': { const m = { center: 'center', 'flex-start': 'flex-start', start: 'flex-start', 'flex-end': 'flex-end', end: 'flex-end', 'space-between': 'space-between', 'space-around': 'space-around', 'space-evenly': 'space-evenly' }[val]; if (m) v.justifyContent = m; break; }
    case 'flex': { const parts = split(val); if (val === 'none') { v.flexGrow = 0; v.flexShrink = 0; } else if (val === 'auto') { v.flexGrow = 1; v.flexShrink = 1; } else if (/^[\d.]+$/.test(parts[0])) { v.flexGrow = +parts[0]; if (parts[1] && /^[\d.]+$/.test(parts[1])) v.flexShrink = +parts[1]; const b = parts[2] ?? (parts.length === 1 ? '0' : null); const n = b === null ? null : len(b); if (n !== null) v.flexBasis = n; } break; }
    case 'flex-grow': if (/^[\d.]+$/.test(val)) v.flexGrow = +val; break;
    case 'flex-shrink': if (/^[\d.]+$/.test(val)) v.flexShrink = +val; break;
    case 'flex-basis': L('flexBasis'); break;
    case 'grid-template-columns': { const m = val.match(/^repeat\(\s*(\d+)\s*,/); const n = m ? +m[1] : val.startsWith('repeat(auto') ? 0 : split(val).length; v.$tracks = null; /* a later rule's columns replace an earlier rule's tracks */ if (n > 0) { v.$cols = n; const tr = m ? null : tracks(val); if (tr && tr.length === n && tr.some((x) => x !== 'fr')) v.$tracks = tr; } else if (n === 0) { const mm = val.match(/minmax\(\s*([^,]+),/); const w = mm ? len(mm[1].replace(/min\(([^,]+),.*$/, '$1')) : null; v.$cols = typeof w === 'number' && w > 0 ? Math.max(1, Math.floor((VW - 32) / w)) : 1; } break; }
    case 'grid-auto-flow': if (/column/.test(val)) v.$autocol = true; break;
    // columns of a set width in one row (a strip swiped sideways: the week of shifts, 86% a day); equal shares (1fr) stay a plain row
    case 'grid-auto-columns': { const n = len(val) ?? len(/^max\(([\d.]+rem),/.exec(val)?.[1] ?? ''); v.$swipe = n === null || /fr|minmax/.test(val) ? null : n; break; }
    // a cell the sheet puts in a named column (a row's button under its words); one also given a row is left in order
    case 'grid-row': v.$row = true; break;
    case 'grid-column': if (/^[1-9]$/.test(val)) v.$start = +val;
      if (/1\s*\/\s*-1|span\s+(\d+)/.test(val)) v.$span = /1\s*\/\s*-1/.test(val) ? 99 : +val.match(/span\s+(\d+)/)[1]; break;
    case 'width': case 'height': case 'min-width': case 'min-height': case 'max-width': case 'max-height': {
      const n = len(val); if (n === null) break; const k = p.replace(/-(\w)/g, (_, c) => c.toUpperCase());
      if (typeof n === 'string' || (n >= 0 && n <= 2000)) v[k] = n; break;
    }
    case 'aspect-ratio': { const m = val.match(/^([\d.]+)\s*\/\s*([\d.]+)$/); if (m) v.aspectRatio = +m[1] / +m[2]; else if (/^[\d.]+$/.test(val)) v.aspectRatio = +val; break; }
    // REQ-1322: the site's charts are SVG shapes coloured by CSS; a gradient fill (the area under a line) is a light red
    case 'fill': case 'stroke': {
      const x = /^var\(/.test(raw) && !val ? subst(firstSet[raw.match(/--[\w-]+/)[0]] ?? '') : val;
      const c = x === 'none' ? 'none' : /^currentcolor$/i.test(x) ? 'currentColor' : /^url\(/.test(x) ? 'rgba(208,17,27,0.12)' : col(x);
      if (c) v['$' + p] = c; break;
    }
    case 'stroke-width': { const n = len(val); if (typeof n === 'number') v.$strokeWidth = n; break; }
    case 'stroke-dasharray': if (/^[\d.\s,]+$/.test(val)) v.$dash = val; break;
    case 'opacity': if (/^[\d.]+$/.test(val)) v.opacity = +val; break;
    case 'overflow': case 'overflow-y': if (val === 'auto' || val === 'scroll') v.$scrolls = true; else if (p === 'overflow' && (val === 'hidden' || val === 'clip')) v.overflow = 'hidden'; break;
    case 'position': if (val === 'relative') v.position = 'relative'; break;
    case 'text-align': if (/^(left|right|center|start|end|justify)$/.test(val)) t.textAlign = val === 'start' ? 'left' : val === 'end' ? 'right' : val; break;
    case 'text-transform': if (/^(uppercase|lowercase|capitalize|none)$/.test(val)) t.textTransform = val; break;
    case 'font-size': { const n = len(val.replace(/(\d)em\b/, '$1rem')); if (typeof n === 'number') t.fontSize = n; break; }
    case 'font-weight': t.fontFamily = WEIGHT(val); break;
    case 'font': { // the shorthand: [style] [weight] size[/line-height] family
      const m = subst(val).match(/^(?:(italic|normal)\s+)?(?:(\d{3}|bold|normal)\s+)?([^\s/]+)(?:\s*\/\s*([^\s]+))?\s+.+$/);
      if (!m) break;
      if (m[1] === 'italic') t.fontStyle = 'italic';
      if (m[2]) t.fontFamily = WEIGHT(m[2]);
      decl('font-size', m[3], v, t);
      if (m[4]) decl('line-height', m[4], v, t);
      break;
    }
    case 'font-style': if (val === 'italic') t.fontStyle = 'italic'; break;
    case 'line-height': { if (/^[\d.]+$/.test(val)) t.$lh = +val; else { const n = len(val); if (typeof n === 'number') t.lineHeight = n; } break; }
    case 'letter-spacing': { if (val === 'normal' || val === '0') { t.letterSpacing = 0; break; } const n = len(val.replace(/em$/, 'rem')); if (typeof n === 'number') t.letterSpacing = Math.round(n * (val.endsWith('em') ? 1 : 1) * 100) / 100; break; }
    case 'text-decoration': case 'text-decoration-line': if (/underline/.test(val)) t.textDecorationLine = 'underline'; else if (/line-through/.test(val)) t.textDecorationLine = 'line-through'; else if (val === 'none') t.textDecorationLine = 'none'; break;
    case 'font-variant-numeric': if (/tabular/.test(val)) t.fontVariant = ['tabular-nums']; break;
    case 'white-space': if (val === 'nowrap') t.$nowrap = true; break;
    case 'list-style': case 'list-style-type': if (/none/.test(val)) v.$nolist = true; break;
    default: break;
  }
}

// ---------------------------------------------------------------- selectors
/** ".adm .adm-tile.is-warn" -> [{tag:null, cls:['ad']}, {tag:null, cls:['adm-tile','is-warn']}]; null when it has pseudo or attribute parts. */
// the attributes the screen route keeps that the site's CSS reads as a state (src/ui/screen/registry.ts classes())
const STATE_ATTRS = new Set(['aria-current', 'aria-pressed', 'aria-selected', 'aria-expanded', 'data-state', 'data-tone', 'open', 'checked', 'disabled']);
function chain(sel) {
  const parts = [];
  let ok = true;
  const ast = csstree.parse(sel, { context: 'selector' });
  let cur = { tag: null, cls: [] };
  ast.children.forEach((n) => {
    if (n.type === 'ClassSelector') cur.cls.push(n.name);
    else if (n.type === 'TypeSelector') { if (n.name === '*') return; cur.tag = n.name.toLowerCase(); }
    else if (n.type === 'WhiteSpace') { if (cur.tag || cur.cls.length) { parts.push(cur); cur = { tag: null, cls: [] }; } }
    else if (n.type === 'Combinator') { if (n.name === '+' || n.name === '~') ok = false; if (cur.tag || cur.cls.length) parts.push(cur); cur = { tag: null, cls: [] }; }
    else if (n.type === 'AttributeSelector' && STATE_ATTRS.has(n.name.name)) {
      // a state the screen route keeps ([aria-current="page"], [aria-pressed="true"]): the app adds the same tokens to the classes
      if (!n.matcher) cur.cls.push(`[${n.name.name}]`);
      else if (n.matcher === '=' && n.value) cur.cls.push(`[${n.name.name}=${n.value.type === 'String' ? n.value.value.replace(/^(['"])(.*)\1$/, '$2') : n.value.name}]`);
      else ok = false;
    }
    else if (n.type === 'PseudoElementSelector') ok = false;
    else if (n.type === 'PseudoClassSelector') { if (!/^(where|is)$/.test(n.name)) ok = false; else ok = false; }
    else ok = false;
  });
  parts.push(cur);
  if (!ok || parts.some((p) => !p.tag && !p.cls.length)) return null;
  const last = parts[parts.length - 1];
  if (!last.cls.length && !(last.tag && parts.length > 1)) return null; // a bare tag rule is the base kit's, not a page's
  if (['html', 'body'].includes(parts[0].tag)) parts.shift();
  return parts.length ? parts : null;
}

const rules = [];
let order = 0;
for (const { f, ast } of sheets) walkRules(ast, (r) => {
  const v = {}, t = {};
  r.block.children.forEach((d) => {
    if (d.type !== 'Declaration') return;
    const raw = csstree.generate(d.value);
    if (d.property.startsWith('--')) { if (scoped.has(d.property)) (v.$set ??= {})[d.property] = partial(raw.trim()); return; }
    if (RAW_OK.has(d.property) && readsScoped(raw)) { (v.$raw ??= {})[d.property] = partial(raw.trim()); return; }
    decl(d.property, raw + (d.important ? ' !important' : ''), v, t);
  });
  // REQ-1435: the app scrolls the page, not a box inside it. A box the site caps and scrolls (the agreement, 70vh) kept the cap
  // and not the scroll, so its words ran under what came after. It takes its full height here.
  if (v.$scrolls) { delete v.maxHeight; delete v.$scrolls; }
  if (!Object.keys(v).length && !Object.keys(t).length) return;
  for (const sel of csstree.generate(r.prelude).split(/,(?![^(]*\))/)) {
    let c; try { c = chain(sel.trim()); } catch { c = null; }
    if (!c) continue;
    const spec = c.reduce((a, p) => a + p.cls.length * 10 + (p.tag ? 1 : 0), 0);
    rules.push({ s: c.map((p) => (p.tag ?? '') + p.cls.map((x) => '.' + x).join('')), z: spec, o: order++, v, t, f });
  }
});
rules.sort((a, b) => a.z - b.z || a.o - b.o);
const lines = rules.map((r) => JSON.stringify([r.s, r.v, r.t]));
if (process.argv.some((a) => a.startsWith('--vw='))) {
  // a child run for one width: its rules, in order, for the parent to merge
  writeFileSync(1, JSON.stringify({ lines }));
  process.exit(0);
}
const { execFileSync } = await import('node:child_process');
const runs = WIDTHS.map((w) => (w === VW ? { lines } : JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), `--vw=${w}`], { maxBuffer: 1 << 28 }).toString())));
// one copy of each distinct rule; each width lists the rules it uses, in order
const uniq = new Map();
for (const r of runs) for (const l of r.lines) if (!uniq.has(l)) uniq.set(l, uniq.size);
const esc = (l) => `'${l.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const body = [...uniq.keys()].map(esc).join(',\n');
const sets = runs.map((r) => JSON.stringify(r.lines.map((l) => uniq.get(l))));
const text = `// Generated by scripts/css-native.mjs from web/src/styles/*.css at ${WIDTHS.join(', ')} px. Do not edit: change the website's CSS and run it again.
// Each rule: [selector chain (ancestors first, last is the element), box style, text style]. Keys starting with $ are hints
// for the renderer ($flex, $grid, $cols, $tracks, $span, $start, $row, $block, $shown, $nolist, $autocol, $set custom properties set here, $raw declarations that read them, $gradient, $fill $stroke $strokeWidth $dash of an SVG shape, $lh line height factor, $nowrap).
export type CssRule = [string[], Record<string, unknown>, Record<string, unknown>];
// :root values of the custom properties that rules also set in place (the fallback when no ancestor sets one)
export const ROOT_VARS: Record<string, string> = ${JSON.stringify(Object.fromEntries([...scoped].filter((k) => k in vars).map((k) => [k, subst(vars[k])])))};
/** The screen widths with a rule set of their own (REQ-853). */
export const CSS_WIDTHS = ${JSON.stringify(WIDTHS)} as const;
const RAW: string[] = [
${body}
];
// each width's rules, as positions in RAW, in the order they apply
const SETS: number[][] = [
${sets.join(',\n')}
];
const parsed = new Map<number, CssRule>();
const rule = (i: number) => { let r = parsed.get(i); if (!r) { r = JSON.parse(RAW[i]!) as CssRule; parsed.set(i, r); } return r; };
/** The rules at one of CSS_WIDTHS. */
export const cssRulesAt = (w: (typeof CSS_WIDTHS)[number]): CssRule[] => SETS[CSS_WIDTHS.indexOf(w)]!.map(rule);
/** The phone's rules (375 px). */
export const CSS_RULES: CssRule[] = cssRulesAt(375);
`;
if (process.argv.includes('--check')) {
  const now = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (now !== text) { console.error('css-native: src/ui/screen/css.gen.ts is out of date with web/src/styles. Run node scripts/css-native.mjs'); process.exit(1); }
  console.log(`css-native: ok (${uniq.size} rules over ${WIDTHS.length} widths)`);
} else { writeFileSync(OUT, text); console.log(`css-native: wrote ${uniq.size} rules over ${WIDTHS.length} widths from ${files.length} files`); }
