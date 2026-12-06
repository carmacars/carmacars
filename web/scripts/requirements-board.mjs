#!/usr/bin/env node
// REQ-530: the Admin progress board's data, web/src/generated/requirements-board.json, built from docs/owner/requirements.json
// (which scripts/check-requirements.mjs builds from docs/owner/requirements.md). Pure file work, run by `npm run build` and
// `npm run dev`; committed so a checkout type-checks. A requirement that is not done carries its reason: the proof line when
// it says something, else empty (the board flags it).
//   node scripts/requirements-board.mjs           writes the JSON
//   node scripts/requirements-board.mjs --check   exits 1 when the committed JSON is out of date
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = join(WEB, '..', 'docs', 'owner', 'requirements.json');
export const OUT = join(WEB, 'src', 'generated', 'requirements-board.json');

// REQ-198: staff never read a vendor's name. The board says what the service is instead (scripts/check-vendor-names.mjs
// checks the JSON). Longer phrases first; a bare name after a preposition gets "the".
const PHRASES = [
  [/\bQuo['’]s Sona\b/gi, "the phone service's AI receptionist"], [/\bSona\b/g, "the phone service's AI receptionist"],
  [/\bGoogle Business Profile\b/gi, 'business listing'], [/\bGoogle Maps API\b/gi, 'map service'], [/\bGoogle Workspace\b/gi, 'company mail'],
  [/\bApple Wallet and Google Wallet\b/gi, 'the phone wallets'], [/\bGoogle Wallet\b/gi, 'phone wallet'],
  [/\bGoogle (reviews?)\b/gi, 'public $1'], [/\bGoogle (result|clicks|search)\b/gi, 'search $1'], [/\bGoogle key\b/gi, 'map key'],
  [/\bGoogle sign-in\b/gi, 'social sign-in'], [/\b(signing you in|signs in) with Google\b/gi, '$1 with a social account'],
  [/\bWorkers[ _-]?AI\b/gi, 'hosted AI'], [/\bCloudflare Workers?\b/gi, 'hosting worker'], [/\bsupabase\//gi, ''],
];
const NAMES = [
  ['Amazon SES', 'email service'], ['Supabase', 'database'], ['Cloudflare', 'hosting'], ['Resend', 'email service'], ['SES', 'email service'], ['Stripe', 'card processor'],
  ['Helcim', 'second card processor'], ['Airwallex', 'payment account provider'], ['Gemini', 'AI model'], ['Twilio', 'phone carrier'],
  ['Quo', 'phone service'], ['Google', 'search engine'],
];
const PREP = /\b(?:through|via|from|with|by|on|in|at|for|of|to|than|why|name|into|off|behind|under|over)\s+$/i;
/** A text with each vendor's name replaced by a neutral word: "through Quo" reads "through the phone service". */
export function neutral(text) {
  let s = String(text ?? '');
  for (const [re, w] of PHRASES) s = s.replace(re, w);
  for (const [name, w] of NAMES) {
    s = s.replace(new RegExp(`\\b${name}(['’]s)?\\b`, name === 'SES' || name === 'Quo' ? 'g' : 'gi'), (m, poss, at, all) => {
      // in a file path (photos/gemini.ts) the word is written as a file name: photos/ai-model.ts
      if (all[at - 1] === '/' || /^[./][a-z]/i.test(all.slice(at + m.length))) return w.replace(/ /g, '-').toLowerCase();
      return (PREP.test(all.slice(0, at)) ? 'the ' : '') + w + (poss ?? '');
    });
  }
  // a text that began with a capital still does ("Quo credit" reads "Phone service credit")
  return /^[A-Z]/.test(String(text ?? '')) ? s.replace(/^[a-z]/, (c) => c.toUpperCase()) : s;
}

/** The reason a requirement is not done: its proof line when it says something (not "none yet"), cut to one short paragraph. */
export function reasonOf(r) {
  if (r.status === 'done') return '';
  const p = String(r.proof ?? '').replace(/\s+/g, ' ').trim();
  if (!p || /^none\b/i.test(p)) return '';
  return p.length > 280 ? `${p.slice(0, 277)}...` : p;
}

export function build(items) {
  return items.map((r) => ({ id: r.id, title: neutral(r.title), area: neutral(r.area), status: r.status, asked: neutral(r.asked ?? ''), done_when: neutral(r.done_when ?? ''), reason: neutral(reasonOf(r)), test: r.test && !/^GAP/i.test(r.test) ? r.test : '' }));
}

export function render() {
  return JSON.stringify(build(JSON.parse(readFileSync(SRC, 'utf8'))), null, 1) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // the server image builds from web/ alone (deploy-vps: docker build ... web), where docs/ is not in the context: the
  // committed board is used as it is (Dec 6: the image build failed with ENOENT on docs/owner/requirements.json)
  if (!existsSync(SRC) && existsSync(OUT) && !process.argv.includes('--check')) { console.log('requirements board: docs/ not here, the committed board is used'); process.exit(0); }
  const json = render();
  if (process.argv.includes('--check')) {
    if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== json) { console.error('REQUIREMENTS BOARD OUT OF DATE: run node web/scripts/requirements-board.mjs'); process.exit(1); }
    console.log('requirements board: up to date');
  } else {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, json);
    console.log(`requirements board: ${JSON.parse(json).length} requirements`);
  }
}
