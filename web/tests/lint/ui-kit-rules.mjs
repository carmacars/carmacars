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
// REQ-1298: a server component cannot call a function or read a list exported by a 'use client' file (it gets a reference: Our claims
// crashed on the first claim). Plain values live in a plain file beside it.
const CLIENT = /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/;
const KNOWN = new Set(['app/owner/partner/page.tsx availabilityWords']); // to move with the partner pages
for (const { rel, src } of tsx) {
  if (CLIENT.test(src) || !/async function [A-Z]/.test(src)) continue;
  for (const m of src.matchAll(/import\s+(?!type)(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*'(@\/|\.\.?\/)([^']+)'/g)) {
    const at = m[2] === '@/' ? join(SRC, m[3]) : join(SRC, dirname(rel), m[2], m[3]);
    const t = tsx.find((x) => join(SRC, x.rel) === `${at}.tsx`);
    if (!t || !CLIENT.test(t.src)) continue;
    for (const n of m[1].split(',').map((x) => x.trim().split(' as ')[0]).filter((x) => x && !x.startsWith('type '))) {
      if ((/^[a-z]/.test(n) || new RegExp(`export const ${n}\\s*(:[^=]*)?=\\s*[\\[{'"\\d]`).test(t.src)) && !KNOWN.has(`${rel} ${n}`)) bad("a value from a 'use client' file used on the server", `${rel}: ${n} from ${t.rel}`);
    }
  }
}

if (problems.length) { console.error(problems.join('\n')); console.error(`ui-kit rules: ${problems.length} breaches (docs/style-guide.md, REQ-151)`); process.exit(1); }
console.log(`ui-kit rules: ${css.length} sheets and ${tsx.length} pages follow the kit`);
