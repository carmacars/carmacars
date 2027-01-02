// REQ-785 (Googlebot never meets a server error): what the website answered verified Google and Bing crawlers, counted per
// minute in the server process (web/scripts/vps-server.mjs). Each minute with crawler traffic is logged as one line
// "[web] crawl {json}"; the heal agent (infra/vps/bin/heal-agent) reads the last minutes from the container log and hands
// them to the database (app.heal_agent_crawl), which keeps 35 days, raises the incidents and feeds Admin > Self-healing.
// Search Console's own crawl stats have no API and its BigQuery export holds only clicks and impressions, so this is the
// only same-minute view of what Googlebot met. Pure, so the unit test (crawl-watch.test.ts) covers it.

export type CrawlEngine = 'google' | 'bing';
/** Why an answer failed: busy = the crawler lane was full (503); down = the app did not answer (502); app = the page's own
 *  5xx with no kept copy to send instead; aborted = the crawler hung up before the answer ended (its timeout). */
export type CrawlCause = 'busy' | 'down' | 'app' | null;

export interface CrawlMinute {
  m: string;            // the minute, ISO (UTC)
  e: CrawlEngine;
  hits: number;
  e5xx: number;         // answers 500 to 599
  busy: number;
  down: number;
  app: number;
  aborted: number;
  slow: number;         // answered, but in SLOW_MS or more
  copies: number;       // a kept copy answered because the app failed or was slow (busy, slow, error): counted to see the strain
  ms_sum: number;
  ms_max: number;
  paths: Array<[string, number, number]>; // [path, status, count] of the failed answers, the most first, at most MAX_PATHS
}

export const SLOW_MS = 5_000;
export const MAX_PATHS = 10;

export function crawlEngine(ua: string | null | undefined): CrawlEngine | null {
  if (!ua) return null;
  if (/Googlebot|Google-InspectionTool/i.test(ua)) return 'google';
  if (/bingbot/i.test(ua)) return 'bing';
  return null;
}

export interface CrawlAnswer { engine: CrawlEngine; status: number; ms: number; path: string; aborted: boolean; cause: CrawlCause; copy: boolean }

/** A path as logged: only URL-safe characters (anything else, such as $ or a quote, becomes _), at most 200. The heal agent
 *  passes the line to the database inside a dollar-quoted string, so a crafted link a crawler follows can never end it. */
export function safePath(p: string): string {
  return (p.replace(/[^A-Za-z0-9/._~%-]/g, '_') || '/').slice(0, 200);
}

export class CrawlWatch {
  private rows = new Map<string, CrawlMinute & { failed: Map<string, number> }>();

  record(a: CrawlAnswer, now = Date.now()): void {
    const m = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
    const k = `${m}|${a.engine}`;
    let r = this.rows.get(k);
    if (!r) { r = { m, e: a.engine, hits: 0, e5xx: 0, busy: 0, down: 0, app: 0, aborted: 0, slow: 0, copies: 0, ms_sum: 0, ms_max: 0, paths: [], failed: new Map() }; this.rows.set(k, r); }
    r.hits += 1;
    r.ms_sum += Math.max(0, Math.round(a.ms));
    r.ms_max = Math.max(r.ms_max, Math.round(a.ms));
    if (a.copy) r.copies += 1;
    const failed = a.aborted || a.status >= 500;
    if (a.status >= 500) {
      r.e5xx += 1;
      if (a.cause === 'busy') r.busy += 1; else if (a.cause === 'down') r.down += 1; else r.app += 1;
    }
    if (a.aborted) r.aborted += 1;
    else if (a.ms >= SLOW_MS) r.slow += 1;
    if (failed) {
      const fk = `${a.aborted ? 0 : a.status} ${safePath(a.path)}`;
      r.failed.set(fk, (r.failed.get(fk) ?? 0) + 1);
    }
  }

  /** The minutes that have ended (all of them with `all`), taken out of the counter. */
  flush(now = Date.now(), all = false): CrawlMinute[] {
    const cur = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
    const out: CrawlMinute[] = [];
    for (const [k, r] of this.rows) {
      if (!all && r.m >= cur) continue;
      this.rows.delete(k);
      const { failed, ...row } = r;
      row.paths = [...failed].sort((a, b) => b[1] - a[1]).slice(0, MAX_PATHS).map(([fk, n]) => {
        const i = fk.indexOf(' ');
        return [fk.slice(i + 1), Number(fk.slice(0, i)), n] as [string, number, number];
      });
      out.push(row);
    }
    return out.sort((a, b) => a.m.localeCompare(b.m) || a.e.localeCompare(b.e));
  }
}

/** Paths a crawler met a failure on, kept to render again shortly so the crawler's retry gets a kept copy (the self-heal
 *  the server does on its own). At most `max` waiting, each path once, given out a few at a time. */
export class Rewarm {
  private q = new Map<string, number>();
  private done = new Map<string, number>();
  private max: number;
  private delayMs: number;
  private coolMs: number;
  constructor(max = 50, delayMs = 120_000, coolMs = 1_800_000) { this.max = max; this.delayMs = delayMs; this.coolMs = coolMs; }
  /** A path rendered again in the last coolMs is not queued again (a page that keeps failing is not hit every 2 minutes). */
  add(key: string, now = Date.now()): void {
    const last = this.done.get(key);
    if (last !== undefined && now - last < this.coolMs) return;
    if (this.q.has(key) || this.q.size >= this.max) return;
    this.q.set(key, now + this.delayMs);
  }
  take(n: number, now = Date.now()): string[] {
    const out: string[] = [];
    for (const [k, at] of this.q) { if (out.length >= n) break; if (at <= now) { out.push(k); this.q.delete(k); this.done.set(k, now); } }
    for (const [k, at] of this.done) { if (now - at >= this.coolMs) this.done.delete(k); else break; }
    return out;
  }
  get size(): number { return this.q.size; }
}

/** REQ-1182: the AI and search bots the owner wants to see in the log, by the name of the user agent token. Counted by user
 *  agent only (no reverse-DNS check: these companies publish address lists, not host names), so a count can include a
 *  look-alike; it shows that a bot comes and what it is answered, never a verified figure. */
export const AI_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'BraveSearchBot', 'Bravebot',
  'Applebot', 'DuckDuckBot', 'DuckAssistBot', 'YandexBot', 'Amazonbot', 'Meta-ExternalAgent', 'Meta-ExternalFetcher', 'MistralAI-User', 'Google-Extended', 'CCBot', 'Bytespider'] as const;
/** The token of the AI bot a user agent names, in the list's own spelling; the longer token first (Claude-SearchBot before ClaudeBot). */
export function aiBot(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const low = ua.toLowerCase();
  return [...AI_BOTS].sort((a, b) => b.length - a.length).find((b) => low.includes(b.toLowerCase())) ?? null;
}

/** The bots that answer a person (search and answer engines), out of all the ones we count: they read few pages and each one matters. */
const ANSWER_BOTS = new Set<string>(['OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'BraveSearchBot', 'Bravebot',
  'DuckDuckBot', 'DuckAssistBot', 'MistralAI-User', 'Google-Extended']);
export const answerBot = (ua: string | null | undefined): boolean => ANSWER_BOTS.has(aiBot(ua) ?? '');

export interface AiBotMinute { m: string; b: string; hits: number; e5xx: number; e4xx: number }
export class AiBotWatch {
  private rows = new Map<string, AiBotMinute>();
  record(bot: string, status: number, now = Date.now()): void {
    const m = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
    const k = `${m}|${bot}`;
    const r = this.rows.get(k) ?? { m, b: bot, hits: 0, e5xx: 0, e4xx: 0 };
    r.hits += 1;
    if (status >= 500) r.e5xx += 1; else if (status >= 400) r.e4xx += 1;
    this.rows.set(k, r);
  }
  /** The minutes that have ended (all with `all`), taken out of the counter. */
  flush(now = Date.now(), all = false): AiBotMinute[] {
    const cur = new Date(Math.floor(now / 60_000) * 60_000).toISOString();
    const out: AiBotMinute[] = [];
    for (const [k, r] of this.rows) { if (all || r.m < cur) { out.push(r); this.rows.delete(k); } }
    return out;
  }
}
