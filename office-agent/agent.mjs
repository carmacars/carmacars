#!/usr/bin/env node
// REQ-781, REQ-681: the role agents' runner for the office PC. Zero dependencies (Node 20+). It runs Claude Code on the
// owner's Claude subscription (`claude -p`): no API key, no pay per use. For each role it has a key for it:
//   1. asks the site for the next escalation of that role (POST /api/agent, op next),
//   2. starts Claude Code with the role's brief, the Admin connector (that agent's own key) and only the tools the role may use,
//   3. reports the result (done, hand_back or failed) to the site, which logs the run and opens a To do when a person is needed.
//   Training: `--academy` makes each agent take the quiz of the academy path of its role (the same sections and questions a person in
//   that role takes) through its own account. An agent can be switched on only after it passed. Every run also gets the lessons of its
//   path as its handbook. Setup: office-agent/README.md. Settings come from the environment (office-agent/agent.env.example).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = (process.env.CARMA_SITE ?? 'https://carmacars.ca').replace(/\/$/, '');
const CLAUDE = process.env.CARMA_CLAUDE_BIN ?? 'claude';
const MODEL = process.env.CARMA_AGENT_MODEL ?? '';
const POLL_MS = Number(process.env.CARMA_POLL_SECONDS ?? 60) * 1000;
const RUN_LIMIT_MS = Number(process.env.CARMA_RUN_MINUTES ?? 20) * 60_000;
const BROWSER_MCP = process.env.CARMA_BROWSER_MCP ?? ''; // e.g. "npx @playwright/mcp@latest --user-data-dir C:\\agent-profile"
const ROLES = JSON.parse(readFileSync(join(HERE, 'roles.json'), 'utf8'));
const KEYS = Object.fromEntries(Object.keys(ROLES).map((r) => [r, process.env[`CARMA_KEY_${r.toUpperCase()}`]]).filter(([, k]) => k));
const ONCE = process.argv.includes('--once');
const ACADEMY = process.argv.includes('--academy');
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function site(role, op, args = {}) {
  const r = await fetch(`${SITE}/api/agent`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEYS[role]}`, 'user-agent': `office-agent/${role}` }, body: JSON.stringify({ op, args })
  });
  const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!j.ok) throw new Error(`${op}: ${j.error ?? r.status}`);
  return j;
}

/** The connector's read-only tools (its own annotations say which), asked with this agent's key, so a new read tool needs no change here. */
async function readTools(role) {
  const r = await fetch(`${SITE}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEYS[role]}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  const j = await r.json();
  return (j.result?.tools ?? []).filter((t) => t.annotations?.readOnlyHint).map((t) => t.name);
}

const brief = (role) => ['common.md', `${role}.md`].map((f) => join(HERE, 'briefs', f)).filter(existsSync).map((f) => readFileSync(f, 'utf8')).join('\n\n');

/** The system text: the brief, the Admin's note for this agent, and the lessons of its academy path (its handbook). */
function system(role, label, note, handbook) {
  return [brief(role), note ? `Extra instructions from the Admin for the ${label} agent:\n${note}` : '',
    handbook ? `YOUR TRAINING. These are the lessons of the CarmaCars academy for your role, the same ones a person in this role studies. Follow them; where they disagree with the rules above, the rules above win.\n\n${handbook}` : ''
  ].filter(Boolean).join('\n\n');
}
function prompt(item) {
  return [`ESCALATION ${item.number} (${item.source}, attempt ${item.attempt})\nTitle: ${item.title}\n${item.detail ?? ''}`,
    'When you are finished, end your answer with exactly one last line: RESULT {"result":"done|hand_back|failed","summary":"what you did and found, or what a person must do, in plain words"}'].join('\n\n');
}

/** One Claude Code call on the subscription login. The text goes in on stdin (a long text does not fit a Windows command line). */
function claude(args, input, dir, limitMs = RUN_LIMIT_MS) {
  return new Promise((resolve) => {
    const p = spawn(CLAUDE, [...args, ...(MODEL ? ['--model', MODEL] : [])], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ANTHROPIC_API_KEY: '' } }); // no API key: the subscription login only
    let out = '', err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), limitMs);
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: '', err: String(e) }); });
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}

async function runClaude(role, sys, text, dir) {
  const cfg = { mcpServers: { carmacars: { type: 'http', url: `${SITE}/api/mcp`, headers: { Authorization: `Bearer ${KEYS[role]}` } } } };
  let reads;
  try { reads = await readTools(role); } catch (e) { return { code: -1, out: '', err: `tools/list: ${e}` }; }
  const allowed = [...reads, ...(ROLES[role].write ?? [])].map((t) => `mcp__carmacars__${t}`);
  if (ROLES[role].browser && BROWSER_MCP) {
    const [command, ...args] = BROWSER_MCP.split(' ');
    cfg.mcpServers.browser = { command, args };
    allowed.push('mcp__browser');
  }
  const cfgPath = join(dir, 'mcp.json'), sysPath = join(dir, 'system.md');
  writeFileSync(cfgPath, JSON.stringify(cfg)); writeFileSync(sysPath, sys);
  return claude(['-p', '--mcp-config', cfgPath, '--strict-mcp-config', '--tools', '', '--restricted', '--permission-prompts', 'none', '--no-session-persistence', '--output-format', 'json',
    '--append-system-prompt-file', sysPath, '--allowedTools', allowed.join(',')], text, dir);
}

/** The agent's last line: RESULT {...}. Anything else is a failure, never a silent success. */
export function parseResult(out) {
  let text = out;
  try { const j = JSON.parse(out); text = typeof j.result === 'string' ? j.result : out; } catch { /* plain text */ }
  const m = [...String(text).matchAll(/RESULT\s*(\{.*\})\s*$/gm)].pop();
  if (!m) return { result: 'failed', summary: `The agent did not end with a RESULT line. Its last words: ${String(text).slice(-600)}` };
  try {
    const r = JSON.parse(m[1]);
    if (!['done', 'hand_back', 'failed'].includes(r.result)) throw new Error('bad result');
    return { result: r.result, summary: String(r.summary ?? '').slice(0, 3900) || 'No summary given.' };
  } catch { return { result: 'failed', summary: `The agent's RESULT line could not be read: ${m[1].slice(0, 400)}` }; }
}

async function work(role) {
  const n = await site(role, 'next');
  if (!n.item) return false;
  log(role, 'takes', n.item.number, n.item.title);
  const dir = mkdtempSync(join(tmpdir(), `agent-${role}-`));
  try {
    const hb = await site(role, 'handbook').catch(() => ({ text: '' }));
    const run = await runClaude(role, system(role, n.label, n.note, hb.text), prompt(n.item), dir);
    const res = run.code === 0 ? parseResult(run.out) : { result: 'failed', summary: `Claude Code stopped (code ${run.code}). ${String(run.err || run.out).slice(-500)}` };
    await site(role, 'finish', { id: n.item.id, ...res });
    log(role, 'finished', n.item.number, res.result);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return true;
}

/** The academy: the quiz of each section of the role's path, answered by Claude Code from the lessons, up to three tries a section as a person has. */
async function academy(role) {
  for (let guard = 0; guard < 80; guard++) {
    const a = await site(role, 'academy');
    if (!a.section) { log(role, `academy passed: ${a.academy.passed} of ${a.academy.sections} sections`); return true; }
    const sec = a.section;
    const lessons = sec.lessons.map((l) => `### ${l.title}\n${l.text}`).join('\n\n');
    const qs = sec.questions.map((q, i) => `${i + 1}. [id ${q.id}] ${q.prompt}\n${q.options.map((o, k) => `   ${k}: ${o}`).join('\n')}`).join('\n');
    let feedback = '';
    for (let tryNo = 1; tryNo <= 3; tryNo++) {
      const dir = mkdtempSync(join(tmpdir(), `academy-${role}-`));
      try {
        const text = `You are taking the CarmaCars academy quiz for the ${ROLES[role].title ?? role} role. Study the lessons, then answer every question from them.\n\nSECTION: ${sec.title}\n\n${lessons}\n\nQUESTIONS (answer with the number of the option, counted from 0):\n${qs}\n${feedback}\nEnd your answer with exactly one last line: ANSWERS {"<question id>": <option number>, ...} with every question id.`;
        const run = await claude(['-p', '--tools', '', '--restricted', '--permission-prompts', 'none', '--no-session-persistence', '--strict-mcp-config', '--output-format', 'json'], text, dir, 10 * 60_000);
        if (run.code !== 0) { log(role, 'academy: Claude Code stopped:', String(run.err || run.out).slice(-300)); return false; }
        const answers = parseAnswers(run.out);
        if (!answers) { feedback = '\nYour last answer had no ANSWERS line. Give it.\n'; continue; }
        const r = (await site(role, 'academy_submit', { section: sec.slug, answers })).result;
        log(role, `section "${sec.title}" try ${tryNo}: ${r.correct}/${r.total}${r.passed ? ' passed' : ''}`);
        if (r.passed) break;
        feedback = `\nYour last try scored ${r.correct} of ${r.total}; the pass mark is ${a.pass_bps / 100}%. Read each lesson again. What was wrong:\n${(r.results ?? []).filter((x) => !x.right).map((x) => `- question ${x.id}: ${x.explain}`).join('\n')}\n`;
        if (tryNo === 3) { log(role, 'academy: not passed after three tries, stopping here'); return false; }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  }
  return false;
}

export function parseAnswers(out) {
  let text = out;
  try { const j = JSON.parse(out); text = typeof j.result === 'string' ? j.result : out; } catch { /* plain text */ }
  const m = [...String(text).matchAll(/ANSWERS\s*(\{.*\})\s*$/gm)].pop();
  if (!m) return null;
  try { const o = JSON.parse(m[1]); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; }
}

async function main() {
  const roles = Object.keys(KEYS);
  if (!roles.length) { console.error('No key set: set CARMA_KEY_CS, CARMA_KEY_SALES, ... (office-agent/agent.env.example).'); process.exit(2); }
  for (const r of roles) { try { const a = await site(r, 'alive'); log(r, 'signed in as the', a.label, 'agent;', a.enabled ? 'switched on' : 'switched off', `; academy ${a.academy.passed} of ${a.academy.sections}`); } catch (e) { log(r, 'cannot sign in:', e.message); } }
  if (ACADEMY) { for (const r of roles) { try { await academy(r); } catch (e) { log(r, 'academy error:', e.message); } } return; }
  for (;;) {
    let busy = false;
    for (const r of roles) { try { busy = (await work(r)) || busy; } catch (e) { log(r, 'error:', e.message); } }
    if (ONCE) return;
    if (!busy) await new Promise((ok) => setTimeout(ok, POLL_MS));
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
