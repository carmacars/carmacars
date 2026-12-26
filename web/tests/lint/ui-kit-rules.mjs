#!/usr/bin/env node
// The style guide's guard (docs/style-guide.md; r35 UX and REQ-151), part of `npm run lint`. It was a unit test until REQ-789
// cut the unit suite; the design drifted the week it was gone (raw hex, one-off corners), so it runs with the other design
// rules now. Fails on:
//   - a stylesheet that gives .btn its own corners (one button shape: core.css and ui-kit.css define it);
//   - a .btn button with an inline look of its own (background, border, corners, shadow);
//   - a portal layout (or a renter or owner page outside one) that does not load ui-kit.css last;
//   - REQ-151 (Nov 28, "the UI across all the portals isn't the exact same"): a raw hex colour outside a token definition, a
//     corner that is not a kit token, a token name the kit does not have, an inline hex colour or corner in a page.
// Exempt on purpose: the games' art, the dark live map and tracker screens, the portable kit shared with other brands,
// the academy practice's drawing of a phone, Google's sign-in button, the colour swatch, and the crash screens (they draw
// without the site's sheets).
//   - REQ-823: two animations with one name: the sheet loaded last wins everywhere, so the check of every success moment stayed unseen.
//   - REQ-1343: `:has()` in a selector a script reads: Chrome before 105 and Firefox before 121 throw, and that part of the page is gone.
//   node tests/lint/ui-kit-rules.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const files = (dir, ext, out = []) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'node_modules') files(p, ext, out); } else if (p.endsWith(ext)) out.push(p);
  }
  return out;
};
const css = files(SRC, '.css').map((f) => ({ rel: relative(SRC, f), css: readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));
const tsx = files(SRC, '.tsx').map((f) => ({ rel: relative(SRC, f), src: readFileSync(f, 'utf8') }));
const rules = (s) => [...s.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const problems = [];
const bad = (rule, where) => problems.push(`${rule}: ${where}`);

// one button shape: the round +/- steppers of the field portal and the ripple's dot may shape themselves; inherit follows the button
const BTN_ALLOWED = [/\.fd-stepper \.btn\b/, /\.btn::after\b/];
for (const { rel, css: s } of css) {
  if (rel === 'styles/core.css' || rel === 'styles/ui-kit.css') continue;
  for (const r of rules(s)) {
    if (!/\.btn(?![\w-])|\.btn--[\w-]+/.test(r.sel) || !/border-radius\s*:/.test(r.body)) continue;
    if (/border-radius\s*:\s*(var\(--(r-pill|ui-r-pill)\)|inherit)/.test(r.body) || BTN_ALLOWED.some((a) => a.test(r.sel))) continue;
    bad('a .btn with its own corners', `${rel}: ${r.sel.slice(0, 80)}`);
  }
}
for (const { rel, src } of tsx) for (const m of src.matchAll(/<(button|a|Link)\b[^>]*className=["{`][^>]*\bbtn\b[^>]*>/g)) {
  const style = m[0].match(/style=\{\{([^}]*)\}\}/);
  if (style && /\b(background|border|borderRadius|boxShadow)\b/.test(style[1])) bad('a .btn with an inline look', `${rel}: ${m[0].slice(0, 80)}`);
}
for (const p of ['app/admin/layout.tsx', 'app/staff/layout.tsx', 'app/staff/field/layout.tsx', 'app/account/layout.tsx', 'app/owner/layout.tsx', 'app/investor/layout.tsx',
  'app/pay/[token]/page.tsx', 'app/sign/agreement/[token]/page.tsx', 'app/sign/driver/[token]/page.tsx', 'app/sign/owner/[token]/page.tsx',
  'app/list-your-car/apply/page.tsx', 'app/partners/portal/[id]/[key]/page.tsx']) {
  let s = '';
  try { s = readFileSync(join(SRC, p), 'utf8'); } catch { bad('a portal page is missing', p); continue; }
  const sheets = [...s.matchAll(/import '@\/styles\/([\w-]+)\.css'/g)].map((m) => m[1]);
  if (sheets.at(-1) !== 'ui-kit') bad('ui-kit.css is not the last sheet', p);
}

// REQ-151: the kit's colours, corners and token names
const KIT_EXEMPT = /^(features\/games\/|features\/live-map\/|features\/tracking\/|features\/academy\/practice\/|portable\/|styles\/tokens\.css$)/;
const KEEP_SEL = /\.btn-oauth|\.glogo|\.vin-swatch__dot--other/;
const NOT_KIT = ['--c-ink', '--c-red', '--green-700', '--muted', '--r-md', '--radius', '--fs-small', '--fs-md', '--text-1', '--text-muted', '--font-sans', '--font-body'];
for (const { rel, css: s } of css) {
  if (KIT_EXEMPT.test(rel)) continue;
  for (const r of rules(s)) {
    if (KEEP_SEL.test(r.sel)) continue;
    for (const d of r.body.split(';')) if (!/^\s*--[\w-]+\s*:/.test(d) && /#[0-9a-fA-F]{3,8}\b/.test(d)) bad('a raw colour (use a token)', `${rel}: ${r.sel.slice(0, 50)} { ${d.trim().slice(0, 60)} }`);
  }
  for (const m of s.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;}]+)/g)) {
    if (m[1].trim().split(/\s+/).some((t) => /^[\d.]+(px|rem|em)$/.test(t) && parseFloat(t) !== 0)) bad('a corner of its own (use --ui-r-pill, --ui-r-card, --ui-r-tile, --r-1/2/3)', `${rel}: ${m[0].trim()}`);
  }
  for (const n of NOT_KIT) if (new RegExp(`var\\(${n}\\b`).test(s)) bad('a token the kit does not have', `${rel}: ${n}`);
}
const INLINE_EXEMPT = /^(lib\/client-error\/ErrorPanel\.tsx|app\/global-error\.tsx|features\/games\/)/;
for (const { rel, src } of tsx) {
  if (INLINE_EXEMPT.test(rel)) continue;
  for (const m of src.matchAll(/style=\{\{([^}]*)\}\}/g)) {
    if (/#[0-9a-fA-F]{3,8}\b/.test(m[1]) || /borderRadius:\s*(\d|'[\d.]+(px|rem))/.test(m[1])) bad('an inline colour or corner', `${rel}: ${m[1].trim().slice(0, 70)}`);
  }
}

// REQ-1298: a stylesheet pop-up that keeps its opening transform ("both"/"forwards") holds its fixed children, so the Report a bug
// copy inside it (features/bug-report) sat on top of Save. On a phone (motion-kit's sheet) that copy is in the flow, not fixed.
for (const { rel, css: s } of css) if (rel !== 'styles/motion-kit.css') for (const r of rules(s)) {
  if (/dialog/.test(r.sel) && /\[open\]/.test(r.sel) && /animation\s*:[^;]*\b(both|forwards)\b/.test(r.body)) bad('a pop-up that keeps its opening animation (use backwards)', `${rel}: ${r.sel.slice(0, 80)}`);
}

// REQ-823 (Dec 25): @keyframes names are shared by every sheet of a page
const frames = new Map();
for (const { rel, css: s } of css) for (const m of s.matchAll(/@keyframes\s+([\w-]+)/g)) {
  if (frames.has(m[1])) bad('an animation name used twice (rename one)', `${m[1]}: ${frames.get(m[1])} and ${rel}`); else frames.set(m[1], rel);
}

// REQ-1343 (Dec 25): a stylesheet rule an older browser does not know is skipped; a script's selector throws
for (const f of [...files(SRC, '.ts'), ...files(SRC, '.tsx')]) {
  if (/\.test\.tsx?$/.test(f)) continue;
  for (const line of readFileSync(f, 'utf8').split('\n')) if (/:has\(/.test(line) && !/^\s*(\/\/|\*)|\/\/.*:has\(/.test(line)) bad('`:has()` in a script (older browsers throw)', `${relative(SRC, f)}: ${line.trim().slice(0, 80)}`);
}

// REQ-1444 (the owner, Dec 26: make the drop-down lists "very searchable"): one searchable drop-down each for the website and the app.
//   - website: the root layout mounts SearchableSelects, which takes over every <select>; a multiple or sized select is not
//     taken over, so there is none, and no page draws its own role="listbox" list from fixed choices with <datalist>.
//   - app: rows of choices in a sheet, or in a Select or Pick, are drawn by SearchList (ui/search-list.tsx). A list that
//     is not a drop-down says so on the line above: // list: why
if (!tsx.find((f) => f.rel === 'app/layout.tsx')?.src.includes('<SearchableSelects />')) bad('drop-downs not searchable', 'app/layout.tsx does not mount SearchableSelects');
for (const { rel, src } of tsx) for (const m of src.matchAll(/<select\b(?:[^>]|=>)*?\s(multiple|size=)/g)) bad('a select the searchable drop-down cannot take over', `${rel}: ${m[1]}`);
const APP = join(SRC, '..', '..', 'apps', 'carmacars-native', 'src');
for (const file of files(APP, '.tsx')) {
  const src = readFileSync(file, 'utf8');
  const blocks = [...src.matchAll(/<(Sheet|Modal)(?![\w])[^\n]*[^/\n]>[\s\S]*?<\/\1>/g), ...src.matchAll(/\nexport function \w*(Select|Pick|Picker)\b[\s\S]*?\n\}/g)];
  // a chip Pick that hands a long list to LongPick (which has the search) keeps chips only for a short one
  for (const b of blocks.filter((x) => !x[0].includes('.length > MANY'))) for (const m of b[0].matchAll(/[\w\])?!]\.map\(\([^\n]*?=>[\s\S]{0,200}?(<Choice\b|<Radio\b|<Chip\b|accessibilityRole="radio")/g)) {
    const at = src.slice(0, b.index + m.index).split('\n').length;
    if (!/\/\/ list:|\{\/\* list:/.test(src.split('\n').slice(at - 2, at).join('\n'))) bad('an app drop-down without SearchList', `${relative(APP, file)}:${at}`);
  }
}

if (problems.length) { console.error(problems.join('\n')); console.error(`ui-kit rules: ${problems.length} breaches (docs/style-guide.md, REQ-151)`); process.exit(1); }
console.log(`ui-kit rules: ${css.length} sheets and ${tsx.length} pages follow the kit`);
