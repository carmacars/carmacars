#!/usr/bin/env node
// Ad blockers (EasyList and uBlock cosmetic filters) hide any element whose class or id is a known ad name:
// ".ad-card", ".ad", ".banner", "#ad-1". Admin pages once used the prefix "ad-" and looked blank in a browser
// with an ad blocker although the data loaded (REQ-1126). This check fails on a class or id in the web app or the
// native app that starts with an ad word (ad, ads, advert, advertisement, advertising, sponsor, sponsored, banner,
// promo), alone or before "-" or "_": "ad-card", "ads-chart", "promo". A name with its own prefix ("ph-banner",
// "sk-promo") is not on the lists. The admin prefix is "adm-".
//   node tests/lint/filter-safe.mjs                              the name rule over web/src and apps/carmacars-native
//   EASYLIST_FILE=easylist_general_hide.txt node tests/lint/filter-safe.mjs   also exact generic names of that list
//   node tests/lint/filter-safe.mjs --fix                        renames the old admin prefix (ad- to adm-) wherever a branch
//     made before the rename still uses it: run it on the branch, commit, then merge, and the two sides agree line by line
// A name that must stay (for example a third party widget) goes in ALLOW below with the reason.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIRS = ['web/src', 'apps/carmacars-native'];
const BAD = new Set(['ad', 'ads', 'advert', 'adverts', 'advertisement', 'advertisements', 'advertising', 'sponsor', 'sponsors', 'sponsored', 'banner', 'banners', 'promo', 'promos']);
const ALLOW = new Set([]);

/** True when a class or id name is ad-filter bait. Exported for the unit test. */
export function isBait(name) {
  if (ALLOW.has(name)) return false;
  const parts = name.toLowerCase().split(/[-_]+/);
  return BAD.has(parts[0]);
}

/** The class and id names a source file defines or uses: [{ name, line }]. Exported for the unit test. */
export function names(text, file) {
  const out = [];
  const add = (name, at) => out.push({ name, line: text.slice(0, at).split('\n').length });
  if (file.endsWith('.css')) {
    const css = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/url\([^)]*\)/g, (c) => ' '.repeat(c.length));
    for (const m of css.matchAll(/[.#]([A-Za-z_][\w-]*)/g)) add(m[1], m.index);
    return out;
  }
  for (const m of text.matchAll(/\bclass(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*(?:\{[^}]*\}[^}]*)*)\})/g)) {
    const body = m[1] ?? m[2] ?? [...(m[3] ?? '').matchAll(/(?<!\()(["'`])((?:(?!\1)[^\\\n])*)\1/g)].map((x) => x[2]).join(' ');
    for (const t of body.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (/^[A-Za-z_][\w-]*$/.test(t)) add(t, m.index);
  }
  // Names built in a template ("ad-${tone}") or in a helper are caught by the prefix itself.
  for (const m of text.matchAll(/(?<![\w.-])(ad(?:-|__)[\w-]*)/g)) add(m[1], m.index);
  for (const m of text.matchAll(/\bid\s*=\s*(?:"([\w-]+)"|\{`([\w-]+)[`$])/g)) add(m[1] ?? m[2], m.index);
  return out;
}

/** The admin prefix renamed in a source file: ad-card to adm-card, ad__main to adm__main, the bare ad root. Not in a file path. */
export function fixed(text) {
  return text.replace(/(?<![\w/-])ad(?=(?:-|__)[a-z$])/g, 'adm')
    .replace(/(?<=^|[\s'"`,>(}])\.ad(?![\w-])/gm, '.adm')
    .replace(/(className="|querySelector\('\.)ad(?=[ "'])/g, '$1adm');
}

function* files(dir, ext = /\.(css|tsx|jsx)$/, tests = false) {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f === '.next' || f.startsWith('.')) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p, ext, tests);
    else if (ext.test(f) && (tests || !/\.test\./.test(f))) yield p;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--fix')) {
    let n = 0;
    for (const d of ['web/src', 'web/tests', 'web/scripts', 'apps/carmacars-native/src', 'apps/carmacars-native/app', 'apps/carmacars-native/scripts']) {
      if (!existsSync(join(ROOT, d))) continue;
      for (const f of files(join(ROOT, d), /\.(css|tsx?|jsx?|mjs)$/, true)) {
        if (/filter-safe\.|css\.gen\.ts$|[\\/]generated[\\/]/.test(f)) continue;
        const a = readFileSync(f, 'utf8'), b = fixed(a);
        if (a !== b) { writeFileSync(f, b); n++; }
      }
    }
    console.log(`filter-safe: ${n} files renamed. Next: css-native.mjs in apps/carmacars-native (css.gen.ts), then this check again`);
  }
  const list = process.env.EASYLIST_FILE && existsSync(process.env.EASYLIST_FILE) ? new Set(readFileSync(process.env.EASYLIST_FILE, 'utf8').split('\n').map((l) => /^###?\.?([\w-]+)$/.exec(l.replace(/^##\./, '###'))?.[1]).filter(Boolean)) : null;
  const fails = [];
  for (const d of DIRS) {
    if (!existsSync(join(ROOT, d))) continue;
    for (const f of files(join(ROOT, d))) {
      for (const n of names(readFileSync(f, 'utf8'), f)) {
        if (isBait(n.name) || (list && list.has(n.name) && !ALLOW.has(n.name))) fails.push(`${relative(ROOT, f)}:${n.line}  ${n.name}`);
      }
    }
  }
  const uniq = [...new Set(fails)];
  if (uniq.length) {
    console.error(`filter-safe: ${uniq.length} class or id name(s) an ad blocker hides. Use another name (admin pages use "adm-"):\n${uniq.slice(0, 60).join('\n')}`);
    process.exit(1);
  }
  console.log('filter-safe: no class or id name an ad blocker hides');
}
