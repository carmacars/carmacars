#!/usr/bin/env node
// REQ-1071 standing step: the owner rules of the last days go into the role agents' brief (office-agent/briefs/recent.md), so a rule
// stated today is in the agents' hands with the next train. Reads docs/owner/requirements.md (every "### REQ-n" block with an "Asked:" date
// and a "Rule:" line). Only rules the agents need: one that names agents, or that says "- Agents: yes", and that common.md and rules.md (read by every agent) do not hold already (by its
// REQ id; a copy beside the brief's own line is where the two start to disagree). "- Agents: no" keeps a rule out. Run it in each train (docs/release-process.md) and commit the file. `--days N` (default 2). `--check` fails when stale.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
const OUT = new URL('../office-agent/briefs/recent.md', import.meta.url);
const SRC = new URL('../docs/owner/requirements.md', import.meta.url);
const days = Number(process.argv[process.argv.indexOf('--days') + 1]) || 2;
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
/** known: the briefs every agent reads, as one text. left: gets the ids of recent rules that name no agent, so a person can look at them once. */
export function digest(text, now = new Date(), span = 2, known = '', left = []) {
  const out = [];
  for (const block of text.split(/^### /m).slice(1)) {
    const head = block.split('\n', 1)[0];
    const asked = block.match(/^- Asked: ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?/m);
    const rule = block.match(/^- Rule: (.+)$/m);
    if (!asked || !rule) continue;
    const d = new Date(Date.UTC(Number(asked[3] ?? now.getUTCFullYear()), MONTHS[asked[1]], Number(asked[2])));
    if (!(now - d <= span * 86_400_000 + 86_400_000) || d > now) continue;
    const id = head.split(' ')[0], says = block.match(/^- Agents: (yes|no)\b/mi)?.[1].toLowerCase();
    if (new RegExp(`\\b${id}\\b`).test(known) || says === 'no') continue;
    if (!says && !/\bagents?\b/i.test(`${head} ${rule[1]}`)) { left.push(id); continue; }
    out.push(`- ${head.split(' ')[0]} ${head.split(' ').slice(1).join(' ')}: ${rule[1].replace(/\s+/g, ' ').slice(0, 600)}`);
  }
  return `Recent owner rules (made in the last ${span} days; they win over older notes). Generated from docs/owner/requirements.md by scripts/agent-rules-digest.mjs.\n\n${out.join('\n') || '- none'}\n`;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const DIR = new URL('../office-agent/briefs/', import.meta.url), left = [];
  const known = readdirSync(DIR).filter((f) => ['common.md', 'rules.md'].includes(f)).map((f) => readFileSync(new URL(f, DIR), 'utf8')).join('\n');
  const body = digest(readFileSync(SRC, 'utf8'), new Date(), days, known, left);
  if (process.argv.includes('--check')) { if (!existsSync(OUT) || readFileSync(OUT, 'utf8').split('\n').slice(1).join('\n') !== body.split('\n').slice(1).join('\n')) { console.error('office-agent/briefs/recent.md is out of date: run node scripts/agent-rules-digest.mjs'); process.exit(1); } }
  else { writeFileSync(OUT, body); console.log(`recent.md: ${body.split('\n').filter((l) => l.startsWith('- REQ')).length} rules`); if (left.length) console.log(`Left out, they name no agent (add "- Agents: yes" to the REQ when the agents need it): ${left.join(', ')}`); }
}
