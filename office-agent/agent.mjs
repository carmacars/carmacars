#!/usr/bin/env node
// REQ-781, REQ-681: the role agents' runner for the office PC. Zero dependencies (Node 20+). It runs Claude Code on the
// owner's Claude subscription (`claude -p`): no API key, no pay per use. For each role it has a key for it:
//   1. asks the site for the next escalation of that role (POST /api/agent, op next),
//   2. starts Claude Code with the role's brief, the Admin connector (that agent's own key) and only the tools the role may use,
//   3. reports the result (done, hand_back or failed) to the site, which logs the run and opens a To do when a person is needed.
// Setup: office-agent/README.md. Settings come from the environment (office-agent/agent.env.example).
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

function prompt(role, label, note, item) {
  return [brief(role), note ? `Extra instructions from the Admin for the ${label} agent:\n${note}` : '',
    `ESCALATION ${item.number} (${item.source}, attempt ${item.attempt})\nTitle: ${item.title}\n${item.detail ?? ''}`,
    'When you are finished, end your answer with exactly one last line: RESULT {"result":"done|hand_back|failed","summary":"what you did and found, or what a person must do, in plain words"}'
  ].filter(Boolean).join('\n\n');
}

function runClaude(role, text, dir) {
  return new Promise((resolve) => {
    const cfg = { mcpServers: { carmacars: { type: 'http', url: `${SITE}/api/mcp`, headers: { Authorization: `Bearer ${KEYS[role]}` } } } };
    const allowed = [];
    const cfgPath = join(dir, 'mcp.json');
    resolve.cfgPath = cfgPath;
    readTools(role).then((reads) => {
      for (const t of [...reads, ...(ROLES[role].write ?? [])]) allowed.push(`mcp__carmacars__${t}`);
      if (ROLES[role].browser && BROWSER_MCP) {
        const [command, ...args] = BROWSER_MCP.split(' ');
        cfg.mcpServers.browser = { command, args };
        allowed.push('mcp__browser');
      }
      writeFileSync(cfgPath, JSON.stringify(cfg));
      const args = ['-p', text, '--mcp-config', cfgPath, '--strict-mcp-config', '--tools', '', '--restricted', '--permission-prompts', 'none', '--no-session-persistence', '--output-format', 'json', '--allowedTools', allowed.join(','), ...(MODEL ? ['--model', MODEL] : [])];
      const p = spawn(CLAUDE, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ANTHROPIC_API_KEY: '' } }); // no API key: the subscription login only
      let out = '', err = '';
      const timer = setTimeout(() => p.kill('SIGKILL'), RUN_LIMIT_MS);
      p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
      p.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
      p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: '', err: String(e) }); });
    }).catch((e) => resolve({ code: -1, out: '', err: `tools/list: ${e}` }));
  });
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
    const run = await runClaude(role, prompt(role, n.label, n.note, n.item), dir);
    const res = run.code === 0 ? parseResult(run.out) : { result: 'failed', summary: `Claude Code stopped (code ${run.code}). ${String(run.err || run.out).slice(-500)}` };
    await site(role, 'finish', { id: n.item.id, ...res });
    log(role, 'finished', n.item.number, res.result);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return true;
}

async function main() {
  const roles = Object.keys(KEYS);
  if (!roles.length) { console.error('No key set: set CARMA_KEY_CS, CARMA_KEY_SALES, ... (office-agent/agent.env.example).'); process.exit(2); }
  for (const r of roles) { try { const a = await site(r, 'alive'); log(r, 'signed in as the', a.label, 'agent'); } catch (e) { log(r, 'cannot sign in:', e.message); } }
  for (;;) {
    let busy = false;
    for (const r of roles) { try { busy = (await work(r)) || busy; } catch (e) { log(r, 'error:', e.message); } }
    if (ONCE) return;
    if (!busy) await new Promise((ok) => setTimeout(ok, POLL_MS));
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
