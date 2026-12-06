// r35 UX: the style guide's guard (docs/style-guide.md). One button shape everywhere: no stylesheet gives .btn its own
// corners outside the two that define it (core.css, ui-kit.css), no page gives a .btn button an inline look (background,
// border or corners), and every portal layout loads the style guide's sheet last.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));
function files(dir: string, ext: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'node_modules') files(p, ext, out); } else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

// the rules allowed to shape a button by themselves: the round +/- steppers of the field portal and the ripple's dot
const ALLOWED = [/\.fd-stepper \.btn\b/, /\.btn::after\b/, /\.btn:not\(\.btn--quiet\)::before\b/];

test('no stylesheet gives .btn its own corners (one button shape: styles/ui-kit.css)', () => {
  const bad: string[] = [];
  for (const f of files(SRC, '.css')) {
    const rel = relative(SRC, f);
    if (rel === 'styles/core.css' || rel === 'styles/ui-kit.css') continue;
    const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1]!.trim(); const body = m[2]!;
      if (!/\.btn(?![\w-])|\.btn--[\w-]+/.test(sel) || !/border-radius\s*:/.test(body)) continue;
      if (/border-radius\s*:\s*var\(--(r-pill|ui-r-pill)\)/.test(body)) continue;
      if (ALLOWED.some((a) => a.test(sel))) continue;
      bad.push(`${rel}: ${sel}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('no .btn button has an inline look of its own (background, border or corners)', () => {
  const bad: string[] = [];
  for (const f of files(SRC, '.tsx')) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<(button|a|Link)\b[^>]*className=["{`][^>]*\bbtn\b[^>]*>/g)) {
      const style = m[0].match(/style=\{\{([^}]*)\}\}/);
      if (style && /\b(background|border|borderRadius|boxShadow)\b/.test(style[1]!)) bad.push(`${relative(SRC, f)}: ${m[0].slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every portal layout loads the style guide last', () => {
  for (const p of ['app/admin/layout.tsx', 'app/staff/layout.tsx', 'app/staff/field/layout.tsx', 'app/account/layout.tsx', 'app/owner/layout.tsx', 'app/investor/layout.tsx',
    // the renter's and owner's pages outside the portal layouts: pay, sign, the owner application
    'app/pay/[token]/page.tsx', 'app/sign/agreement/[token]/page.tsx', 'app/sign/driver/[token]/page.tsx', 'app/sign/owner/[token]/page.tsx',
    'app/list-your-car/apply/page.tsx', 'app/partners/portal/[id]/[key]/page.tsx']) {
    const css = [...readFileSync(join(SRC, p), 'utf8').matchAll(/import '@\/styles\/([\w-]+)\.css'/g)].map((m) => m[1]);
    assert.equal(css[css.length - 1], 'ui-kit', p);
  }
});

// REQ-151 (Nov 28): "the UI across all the portals isn't the exact same". Every portal sheet takes its colours, corners and
// type from the kit's tokens (styles/tokens.css): a raw colour, a corner of its own or a made-up token name fails here.
// Exempt on purpose: the games' art, the dark live map and tracker screens, and the portable kit shared with other brands.
const KIT_EXEMPT = /^(features\/games\/|features\/live-map\/|features\/tracking\/|portable\/|styles\/tokens\.css$)/;
// brand colours a page must keep: Google's sign-in button and logo, the "other colour" swatch
const KEEP_SEL = /\.btn-oauth|\.glogo|\.vin-swatch__dot--other/;
const NOT_KIT = ['--c-ink', '--c-red', '--green-700', '--muted', '--r-md', '--radius', '--fs-small', '--fs-md', '--text-1', '--text-muted', '--font-sans', '--font-body'];
function kitSheets() {
  return files(SRC, '.css').map((f) => ({ rel: relative(SRC, f), css: readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }))
    .filter((x) => !KIT_EXEMPT.test(x.rel));
}
function rules(css: string) { return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), decls: m[2]!.split(';') })); }

test('REQ-151: portal sheets use the kit colours (no raw hex outside a token definition)', () => {
  const bad: string[] = [];
  for (const { rel, css } of kitSheets()) for (const r of rules(css)) {
    if (KEEP_SEL.test(r.sel)) continue;
    for (const d of r.decls) if (!/^\s*--[\w-]+\s*:/.test(d) && /#[0-9a-fA-F]{3,8}\b/.test(d)) bad.push(`${rel}: ${r.sel.slice(0, 50)} { ${d.trim().slice(0, 60)} }`);
  }
  assert.deepEqual(bad, []);
});

test('REQ-151: portal sheets use the kit corners (pill, card, tile, --r-1/2/3)', () => {
  const bad: string[] = [];
  for (const { rel, css } of kitSheets()) for (const m of css.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;}]+)/g)) {
    const off = m[1]!.trim().split(/\s+/).filter((t) => /^[\d.]+(px|rem|em)$/.test(t) && parseFloat(t) !== 0);
    if (off.length) bad.push(`${rel}: ${m[0].trim()}`);
  }
  assert.deepEqual(bad, []);
});

test('REQ-151: no sheet reads a token name the kit does not have', () => {
  const bad: string[] = [];
  for (const { rel, css } of kitSheets()) for (const n of NOT_KIT) if (new RegExp(`var\\(${n}\\b`).test(css)) bad.push(`${rel}: ${n}`);
  assert.deepEqual(bad, []);
});

test('REQ-151: no page draws its own colours or corners inline', () => {
  // the crash screens render without the site's sheets, so they carry their own
  const exempt = /^(lib\/client-error\/ErrorPanel\.tsx|app\/global-error\.tsx|features\/games\/)/;
  const bad: string[] = [];
  for (const f of files(SRC, '.tsx')) {
    const rel = relative(SRC, f);
    if (exempt.test(rel)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/style=\{\{([^}]*)\}\}/g)) {
      const s = m[1]!;
      if (/#[0-9a-fA-F]{3,8}\b/.test(s) || /borderRadius:\s*(\d|'[\d.]+(px|rem))/.test(s)) bad.push(`${rel}: ${s.trim().slice(0, 70)}`);
    }
  }
  assert.deepEqual(bad, []);
});
