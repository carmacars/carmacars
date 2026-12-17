#!/usr/bin/env node
// A server component cannot pass a plain function to a client component: only a server action ('use server') crosses. An
// inline arrow given to an action or on* prop in a server file renders fine in dev with some setups and fails in production
// with "Functions cannot be passed directly to Client Components" (Dec 11: /owner/sign/forms/[vehicle] passed
// action={(specs, input) => signGovernmentForms(vehicle, specs, input)}, so owners could not open the page). Bind the action
// instead: action={signGovernmentForms.bind(null, vehicle)}.
// Fails with file:line for every .tsx under web/src/app (pages and layouts: server unless marked) without 'use client' that
// gives an inline function to such a prop. Shared components elsewhere may be rendered from a client parent, so they are not read.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'web', 'src', 'app');
const BAD = /\b(action|formAction|on[A-Z]\w*)=\{\s*(?:async\s+)?(?:\([^)]*\)|\w+)\s*=>/;
const problems = [];
function walk(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!p.endsWith('.tsx') || p.endsWith('.test.tsx')) continue;
    const text = readFileSync(p, 'utf8');
    if (/^\s*['"]use client['"]/m.test(text.split('\n').slice(0, 5).join('\n'))) continue;
    text.split('\n').forEach((line, i) => { const m = line.match(BAD); if (m) problems.push(`${relative(ROOT, p)}:${i + 1}: ${m[1]}= gets an inline function in a server file: bind a server action instead`); });
  }
}
walk(SRC);
if (problems.length) { console.error(problems.join('\n')); console.error(`SERVER PROPS CHECK FAILED: ${problems.length}`); process.exit(1); }
console.log('server props: ok');
