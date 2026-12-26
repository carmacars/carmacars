// REQ-856 (Almash REQ-099): the one shared runner for the role agents. It calls the Claude Agent SDK on an API key (Haiku by default, the model is a
// setting) and keeps a monthly spend ledger so the agents pause before the plan's API credits run out. CarmaCars and the Almash hub
// use this same file (the Almash copy is agents/sdk-runner.mjs, kept identical): change one, change both.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export const DEFAULT_MODEL = 'claude-haiku-5-5';

/** The first day of the credit period that holds `now`. Credits reset on `resetDay` of each month (default 1) and do not roll over. */
export function periodStart(now, resetDay = 1) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(resetDay, 28)));
  if (now < d) d.setUTCMonth(d.getUTCMonth() - 1);
  return d;
}
export function nextPeriodStart(now, resetDay = 1) {
  const d = periodStart(now, resetDay);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

/** What this month's agent runs cost, kept in a small file next to the runner. The Console shows the real bill; this is the guard. */
/** The Toronto day of `now` (YYYY-MM-DD): the daily cap starts again at midnight Toronto time. */
export function torontoDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export class Ledger {
  /** REQ-1276: dailyUsd caps one Toronto day (0 = no daily cap); near (nearPercent of it) only urgent customer work runs. */
  constructor(file, { creditUsd = 200, warnPercent = 75, pausePercent = 90, resetDay = 1, dailyUsd = 0, dayUsd = {}, nearPercent = 75, minRunUsd = 0.1 } = {}) {
    Object.assign(this, { file, creditUsd, warnPercent, pausePercent, resetDay, dailyUsd, dayUsd, nearPercent, minRunUsd });
  }
  load(now = new Date()) {
    const start = periodStart(now, this.resetDay).toISOString().slice(0, 10);
    let j = { period: start, usd: 0, runs: 0, days: {} };
    try { if (existsSync(this.file)) j = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* a damaged file starts the period again, on the safe side below */ }
    // a new period starts the month at zero, but keeps the recent days: the period turns at 00:00 UTC, mid-evening in Toronto
    if (j.period !== start) j = { period: start, usd: 0, runs: 0, days: Object.fromEntries(Object.entries(j.days ?? {}).sort().slice(-7)) };
    j.days ??= {};
    return j;
  }
  /** One run's cost, counted in the month and in its Toronto day (per role, so the status shows where it goes). */
  add(usd, now = new Date(), role = '') {
    const j = this.load(now);
    const c = Math.max(0, Number(usd) || 0);
    const r6 = (x) => Math.round(x * 1e6) / 1e6;
    j.usd = r6(j.usd + c); j.runs += 1;
    const d = (j.days[torontoDay(now)] ??= { usd: 0, runs: 0, roles: {} });
    d.usd = r6(d.usd + c); d.runs += 1;
    if (role) { const x = (d.roles[role] ??= { usd: 0, runs: 0 }); x.usd = r6(x.usd + c); x.runs += 1; }
    writeFileSync(this.file, JSON.stringify(j));
    return j;
  }
  /** warn: from the warn percent of the credit on. paused: from the pause percent on. left: dollars to the full credit, which no single run may pass.
   *  today: this Toronto day's spend. dayNear: only urgent customer work. dayOver: nothing runs until midnight Toronto. */
  status(now = new Date()) {
    const j = this.load(now);
    const limit = (this.creditUsd * this.pausePercent) / 100;
    const today = j.days[torontoDay(now)]?.usd ?? 0;
    const daily = this.dayUsd[torontoDay(now)] ?? this.dailyUsd;   // dayUsd: another cap for one Toronto day, { '2026-12-25': 6.5 }
    const cap = daily > 0 ? daily : Infinity;
    return { spent: j.usd, runs: j.runs, period: j.period, limit, credit: this.creditUsd, left: Math.max(0, Math.min(this.creditUsd - j.usd, cap - today)), warn: j.usd >= (this.creditUsd * this.warnPercent) / 100, paused: j.usd >= limit, resumes: nextPeriodStart(now, this.resetDay),
      today, roles: j.days[torontoDay(now)]?.roles ?? {}, dailyCap: daily, dayNear: today >= (cap * this.nearPercent) / 100,
      // no run starts with less than minRunUsd left today: it would be cut off and fail
      dayOver: today >= cap - this.minRunUsd };
  }
}

/**
 * One Agent SDK call on the API key. Returns { code, out, err, cost }: code 0 with the answer text in `out`, as the runner expects.
 * `cost` is the SDK's own estimate (total_cost_usd); a call that was cut off without a result is charged its full budget cap.
 */
export async function ask({ apiKey, model = DEFAULT_MODEL, system, prompt, mcpServers = {}, allowedTools = [], tools = [], addDirs = [], guard, cwd, timeoutMs, budgetUsd, maxTurns = 40, onInit }) {
  if (!apiKey) return { code: -1, out: '', err: 'No API key: set CARMA_ANTHROPIC_KEY.', cost: 0 };
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  // The API key only: never a subscription login. Every CLAUDE_* and ANTHROPIC_* setting is dropped, so a run started from inside another
  // Claude Code session cannot inherit its login or routing (Dec 12: that made the plan credit look empty, "Credit balance is too low").
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)_/.test(k)));
  env.ANTHROPIC_API_KEY = apiKey;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let result = null, err = '';
  try {
    const q = query({
      prompt,
      options: {
        model, cwd, env, abortController: abort, maxTurns, maxBudgetUsd: budgetUsd,
        systemPrompt: system || undefined,
        tools, additionalDirectories: addDirs, // none by default: no shell, no file tools; the Almash agents pass Read, Grep, Glob on their knowledge folder
        mcpServers, strictMcpConfig: true, allowedTools, permissionMode: 'dontAsk', // anything not listed is refused
        hooks: guard ? { PreToolUse: [{ hooks: [async (input) => { const why = guard(input.tool_name, input.tool_input); return why ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } } : {}; }] }] } : undefined,
        settingSources: [], persistSession: false
      }
    });
    for await (const m of q) {
      if (m.type === 'result') result = m;
      else if (m.type === 'system' && m.subtype === 'init' && onInit) onInit(m.mcp_servers); // which tool servers connected (REQ-1217)
    }
  } catch (e) { err = String(e?.message ?? e); } finally { clearTimeout(timer); }
  if (!result) return { code: -1, out: '', err: err || 'The run was cut off before it finished.', cost: budgetUsd ?? 0 };
  const cost = Number(result.total_cost_usd) || 0;
  const u = result.usage ?? {};
  // REQ-1276: what the run used, so the log shows where the credit goes
  const usage = { turns: Number(result.num_turns) || 0, input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, written: u.cache_creation_input_tokens ?? 0 };
  if (result.subtype !== 'success' || result.is_error) return { code: 1, out: '', err: `${result.subtype}: ${(result.errors ?? []).join('; ') || String(result.result ?? '').slice(0, 300)}`, cost, usage };
  return { code: 0, out: String(result.result ?? ''), err: '', cost, usage };
}
