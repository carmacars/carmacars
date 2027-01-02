import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AiBotWatch, CrawlWatch, Rewarm, SLOW_MS, aiBot, answerBot, crawlEngine, safePath } from './crawl-watch.ts';

const T = Date.parse('2026-12-06T01:00:10Z');
const ok = { engine: 'google' as const, status: 200, ms: 300, path: '/cars', aborted: false, cause: null, copy: false };

test('crawlEngine names Google and Bing crawlers only', () => {
  assert.equal(crawlEngine('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), 'google');
  assert.equal(crawlEngine('Mozilla/5.0 (compatible; Google-InspectionTool/1.0)'), 'google');
  assert.equal(crawlEngine('Mozilla/5.0 (compatible; bingbot/2.0)'), 'bing');
  assert.equal(crawlEngine('Mozilla/5.0 Chrome/120'), null);
  assert.equal(crawlEngine(null), null);
});

test('a minute counts hits, each failure by cause, slow answers, hang-ups and copies', () => {
  const w = new CrawlWatch();
  w.record(ok, T);
  w.record({ ...ok, status: 503, cause: 'busy', path: '/rent/a' }, T);
  w.record({ ...ok, status: 503, cause: 'busy', path: '/rent/a' }, T);
  w.record({ ...ok, status: 502, cause: 'down' }, T);
  w.record({ ...ok, status: 500, cause: 'app', path: '/rent/b' }, T);
  w.record({ ...ok, ms: SLOW_MS + 1 }, T);
  w.record({ ...ok, ms: 30_000, aborted: true, path: '/rent/c' }, T);
  w.record({ ...ok, copy: true }, T);
  w.record({ ...ok, engine: 'bing' }, T);
  assert.deepEqual(w.flush(T), [], 'the current minute is not flushed yet');
  const rows = w.flush(T + 60_000);
  assert.equal(rows.length, 2);
  const g = rows.find((r) => r.e === 'google')!;
  assert.equal(g.m, '2026-12-06T01:00:00.000Z');
  assert.deepEqual([g.hits, g.e5xx, g.busy, g.down, g.app, g.slow, g.aborted, g.copies], [8, 4, 2, 1, 1, 1, 1, 1]);
  assert.equal(g.ms_max, 30_000);
  assert.deepEqual(g.paths[0], ['/rent/a', 503, 2]);
  assert.ok(g.paths.some(([p, s]) => p === '/rent/c' && s === 0), 'a hang-up is listed with status 0');
  assert.deepEqual(w.flush(T + 120_000), [], 'flushed minutes are gone');
});

test('a minute lists at most 10 failed paths', () => {
  const w = new CrawlWatch();
  for (let i = 0; i < 25; i++) w.record({ ...ok, status: 500, cause: 'app', path: `/p/${i}` }, T);
  assert.equal(w.flush(T, true)[0]?.paths.length, 10);
});

test('Rewarm gives a path out once, after its delay, a few at a time, and keeps a bound', () => {
  const r = new Rewarm(3, 1000);
  r.add('carmacars.ca/a', T); r.add('carmacars.ca/a', T); r.add('carmacars.ca/b', T); r.add('carmacars.ca/c', T); r.add('carmacars.ca/d', T);
  assert.equal(r.size, 3);
  assert.deepEqual(r.take(5, T), []);
  assert.deepEqual(r.take(2, T + 1000), ['carmacars.ca/a', 'carmacars.ca/b']);
  assert.deepEqual(r.take(2, T + 1000), ['carmacars.ca/c']);
});

test('safePath keeps URL-safe characters only, so a logged path can never close the agent\'s dollar quote', () => {
  assert.equal(safePath('/rent/toronto/honda-civic'), '/rent/toronto/honda-civic');
  assert.equal(safePath("/x$heal$'; drop table users;--"), '/x_heal____drop_table_users_--');
  assert.equal(safePath('/a'.repeat(300)).length, 200);
});

test('Rewarm does not queue a path again within its cool-down', () => {
  const r = new Rewarm(10, 1000, 60_000);
  r.add('carmacars.ca/a', T);
  assert.deepEqual(r.take(1, T + 1000), ['carmacars.ca/a']);
  r.add('carmacars.ca/a', T + 2000);
  assert.equal(r.size, 0, 'still cooling down');
  r.add('carmacars.ca/a', T + 61_001);
  assert.equal(r.size, 1, 'queued again after the cool-down');
});

test('REQ-1182: the AI bot is named by its token, the longer token first, and counted per minute with its failures', () => {
  assert.equal(aiBot('Mozilla/5.0; compatible; Claude-SearchBot/1.0; +claudebot@anthropic.com'), 'Claude-SearchBot');
  assert.equal(aiBot('Mozilla/5.0 AppleWebKit/537.36; compatible; ClaudeBot/1.0'), 'ClaudeBot');
  assert.equal(aiBot('Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)'), 'OAI-SearchBot');
  assert.equal(aiBot('Mozilla/5.0 (KHTML, like Gecko; compatible; BraveSearchBot/1.0) Chrome/153'), 'BraveSearchBot');
  assert.equal(aiBot('Mozilla/5.0 Chrome/120'), null);
  // REQ-1422: the engines that answer a person have their own lane; the bulk readers and visitors do not
  assert.deepEqual(['PerplexityBot/1.0', 'GPTBot/1.2', 'BraveSearchBot/1.0', 'Applebot/0.1', 'YandexBot/3.0', 'Chrome/120'].map(answerBot), [true, true, true, false, false, false]);
  const w = new AiBotWatch();
  w.record('GPTBot', 200, T); w.record('GPTBot', 503, T); w.record('GPTBot', 404, T);
  assert.deepEqual(w.flush(T), []);
  assert.deepEqual(w.flush(T + 60_000), [{ m: '2026-12-06T01:00:00.000Z', b: 'GPTBot', hits: 3, e5xx: 1, e4xx: 1 }]);
});
