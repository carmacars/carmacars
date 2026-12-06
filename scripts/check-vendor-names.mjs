#!/usr/bin/env node
// REQ-198 (owner: "The emails still say we're with supabase. Fix that"): nothing a customer or staff member reads names a
// software vendor (Supabase, Resend, Cloudflare) unless the page is about that service's own usage or settings.
// Checks, and fails with file:line on a hit:
//   1. every email template as sent (emails/templates/*.html and *.txt) and its subject and preheader (catalogue.json)
//   2. the sentences in the app: string literals with a space in them, and JSX text, in web/src/**/*.ts(x) outside tests
//   3. the Admin progress board's data (web/src/generated/requirements-board.json): its title, area, reason, done when and asked
//      name none of the services the business pays for (BOARD_VENDOR; web/scripts/requirements-board.mjs writes neutral words)
// "Resend" alone is also a verb ("Resend email"), so it counts only as the company: after via, through, with, by, from,
// using, on, at, in or to, or before emails (plural), email service, API, account, dashboard, key, webhook, domain, plan,
// quota or limit. Allowed: the usage and settings screens about those services, and developer-only startup errors
// (ALLOW below, each with its reason). Add a file there only for that reason.
//   node scripts/check-vendor-names.mjs
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR = /supabase|cloudflare|(?:\b(?:via|through|with|by|from|using|on|at|in|to)\s+Resend\b|\bResend(?:'s|’s)?\s+(?:emails\b|email service|API\b|account\b|dashboard\b|key\b|webhook\b|domain\b|plan\b|quota\b|limit\b))/i;

// The retired card processors are not listed here: scripts/check-services.mjs already fails when any scanned file,
// this board file included, names a retired service.
export const BOARD_VENDOR = /\b(?:supabase|cloudflare|resend|gemini|twilio|airwallex|quo|google|sona|SES)\b/i;

// path prefix or file, with the reason it may name a vendor
const ALLOW = [
  ['web/src/features/usage/', 'the Usage screen is about those services'],
  ['web/src/app/admin/settings/usage/', 'the Usage screen is about those services'],
  ['web/src/app/admin/logs/Emails.tsx', 'the email log says which service sent each email'],
  ['web/src/features/admin/fields.ts', 'the Program settings labels for the email and AI services settings'],
  ['web/src/app/api/jobs/usage/', 'a job answer for the Usage workflow, never shown to a customer'],
  ['web/src/lib/env.ts', 'startup configuration errors for the person deploying the site'],
  ['web/src/lib/platform/runtime.ts', 'startup configuration errors for the person deploying the site'],
  ['web/src/integrations/', 'adapter error text for the logs'],
  ['web/src/app/app-check/route.ts', 'the check page loads the vendor script'],
  ['emails/templates/staff_usage_alert', 'the usage alert is about that service'],
];
const allowed = (rel) => ALLOW.some(([p]) => rel === p || rel.startsWith(p));

function walk(d, test, out = []) {
  if (!existsSync(d)) return out;
  for (const n of readdirSync(d)) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(d, n); const s = statSync(p);
    if (s.isDirectory()) walk(p, test, out); else if (test(n)) out.push(p);
  }
  return out;
}

export function sentences(src) {
  const text = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const LIT = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]+)</g;
  const out = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(LIT)) {
      const s = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').replace(/\$\{[^{}]*\}/g, ' ');   // code inside ${} is not a sentence
      if (/\s/.test(s.trim()) && !/^https?:/.test(s)) out.push([i + 1, s]);
    }
  });
  return out;
}

export function check(root = ROOT) {
  const hits = [];
  const note = (rel, line, s) => hits.push(`${rel}:${line}: ${s.replace(/\s+/g, ' ').trim().slice(0, 140)}`);
  // 1. the emails as sent
  if (root === ROOT && !existsSync(join(root, 'emails/catalogue.json'))) note('emails', 0, 'the emails are not built: run node emails/build.mjs first');
  for (const f of walk(join(root, 'emails/templates'), (n) => /\.(html|txt)$/.test(n))) {
    const rel = relative(root, f);
    if (allowed(rel)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => { const t = l.replace(/https?:\/\/\S+/g, ' '); if (VENDOR.test(t)) note(rel, i + 1, t); });
  }
  const cat = join(root, 'emails/catalogue.json');
  if (existsSync(cat)) {
    const list = Object.values(JSON.parse(readFileSync(cat, 'utf8'))).find((v) => Array.isArray(v) && v[0]?.code) ?? [];
    for (const e of list) {
      if (e.code === 'staff_usage_alert') continue;
      for (const k of ['subject', 'preheader', 'sample_subject']) if (typeof e[k] === 'string' && VENDOR.test(e[k])) note('emails/catalogue.json', 0, `${e.code}.${k}: ${e[k]}`);
    }
  }
  // 3. the progress board's data
  const board = join(root, 'web/src/generated/requirements-board.json');
  if (existsSync(board)) {
    for (const r of JSON.parse(readFileSync(board, 'utf8'))) {
      for (const k of ['title', 'area', 'reason', 'done_when', 'asked']) if (BOARD_VENDOR.test(String(r[k] ?? ''))) note('web/src/generated/requirements-board.json', 0, `${r.id}.${k}: ${r[k]}`);
    }
  }
  // 2. the sentences in the app
  for (const f of walk(join(root, 'web/src'), (n) => /\.tsx?$/.test(n) && !/\.test\./.test(n))) {
    const rel = relative(root, f);
    if (allowed(rel)) continue;
    for (const [line, s] of sentences(readFileSync(f, 'utf8'))) if (VENDOR.test(s)) note(rel, line, s);
  }
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hits = check();
  if (hits.length) { console.error(hits.join('\n')); console.error(`VENDOR NAME CHECK FAILED: ${hits.length} place(s) name Supabase, Resend or Cloudflare to customers or staff`); process.exit(1); }
  console.log('vendor names: none in customer or staff text');
}
