import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { db, noOverflow } from './helpers';

// Migration 0100 end to end, at 375 and 1440. The discount game: the prize never shows before a game is played (a
// prize already won comes back as the small "Your 10% off is saved" badge and, 0171, as the card "Your 10% off is still
// waiting" on the usual rules, never as "You won"; 0171 also: another go and Play again); each of the five new
// games (coin flip, dice roll, slot machine, prize drop, mystery box) plays to the drawn prize and gives the code; the
// owner's timings as set live (the 2nd page view; after a close the 3rd page view; 4 a visit; never the same game twice
// in a row; none once a booking request is in progress); 0172: a winner plays again a day later and wins a 2nd code; 0176: a
// saved prize pops up once a visit as the small slide-in (never the full card, never on every car page) with Get my code
// and Play again (a new game; the better prize is kept; once a day). The chat greeting: once a visit, for the page (the car's
// name on a car page), never over a game, and a reply opens the chat with it as the first message. axe and overflow on
// every new surface.
type Sql = ReturnType<typeof db>;
const isPhone = () => test.info().project.name.includes('phone');
const tag = () => randomBytes(3).toString('hex');
const PRIZE10 = { key: 'pct10', percent_bps: 1000, weight: 25 };

async function axe(page: Page, where: string, include = '[data-testid="game"]') {
  await noOverflow(page);
  const r = await new AxeBuilder({ page: page as never }).include(include).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
}

/** A browser with a known id. games: let the games play in this automated browser (cfg: its own timings, else the
 *  live settings); greet: let the chat greeting open (after: its own wait in seconds, else the live setting). */
async function visitor(browser: Browser, sql: Sql, o: { game?: string; prize?: object; revealed?: boolean; games?: boolean; cfg?: object; greet?: boolean; after?: number; storage?: Record<string, string> } = {}) {
  const vid = randomUUID();
  await sql`delete from app.rate_limit_hits where key like 'game-%' or key like 'chat-%'`;
  const c = await browser.newContext({ viewport: isPhone() ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: isPhone(),
    baseURL: test.info().project.use.baseURL, reducedMotion: 'no-preference' });
  await c.addCookies([{ name: 'cc_vid', value: vid, url: test.info().project.use.baseURL! }]);
  const items: Record<string, string> = { ...(o.storage ?? {}) };
  if (o.games !== false) items.cc_games_e2e = '1';
  // 0353: the live cap is one game a visit; the tests of a re-show within a visit keep 0100's 4 unless they say otherwise
  if (o.cfg) items.cc_games_e2e_cfg = JSON.stringify({ per_visit: 4, ...o.cfg });
  if (o.greet) { items.cc_chat_greet_e2e = '1'; if (o.after) items.cc_chat_greet_e2e_after = String(o.after); }
  // once per browser (not on every page load): what a test sets is the browser's starting point
  await c.addInitScript((it) => { try { if (!sessionStorage.getItem('cc_e2e_seeded')) { for (const [k, v] of Object.entries(it)) localStorage.setItem(k, v); sessionStorage.setItem('cc_e2e_seeded', '1'); } } catch { /* none */ } }, items);
  if (o.game) await sql`insert into game_plays (visitor_id, game, prize, path, trigger, revealed_at) values (${vid}, ${o.game}, ${sql.json((o.prize ?? PRIZE10) as never)}, '/cars/toyota-corolla', 'pages', ${o.revealed ? new Date() : null})`;
  const page = await c.newPage();
  return { page, vid };
}

async function answerCookies(page: Page) {
  const b = page.getByRole('button', { name: 'Necessary only' }).first();
  await b.waitFor({ state: 'visible', timeout: 15_000 });
  await b.click();
  await page.waitForFunction(() => document.cookie.includes('cc_cookie_choice='));
}

/** A page the games' watcher has counted. */
async function visit(page: Page, path: string) {
  const before = await page.evaluate(() => JSON.parse(sessionStorage.getItem('cc_game_visit') ?? '{}').pages ?? 0).catch(() => 0);
  await page.goto(path, { waitUntil: 'load' });
  await page.waitForFunction((n) => (JSON.parse(sessionStorage.getItem('cc_game_visit') ?? '{}').pages ?? 0) > n, before, { timeout: 15_000 });
}

/** The five games of 0100, played to their prize. */
const PLAY: Record<string, (p: Page) => Promise<void>> = {
  coin: async (p) => { await p.getByTestId('game-call-tails').click(); await expect(p.locator('.ccg-live', { hasText: /It landed on (heads|tails)/ })).toBeVisible({ timeout: 15_000 }); },
  dice: async (p) => { await p.getByTestId('game-action').click(); await expect(p.locator('.ccg-live', { hasText: /You rolled \d and \d/ })).toBeVisible({ timeout: 15_000 }); },
  slots: async (p) => { await p.getByTestId('game-action').click(); await expect(p.locator('.ccg-live', { hasText: 'Three in a row' })).toBeVisible({ timeout: 15_000 }); },
  drop: async (p) => { await p.getByTestId('game-action').click(); await expect(p.locator('.ccg-live', { hasText: 'Your capsule holds' })).toBeVisible({ timeout: 15_000 }); },
  mystery: async (p) => { await p.getByTestId('game-box-2').click(); await expect(p.locator('.ccg-live', { hasText: 'Box 2 holds' })).toBeVisible({ timeout: 15_000 }); }
};

async function claim(page: Page, sql: Sql, heading: string) {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 20_000 });
  const g = page.getByTestId('game');
  const email = `g3.${test.info().project.name}.${Date.now()}.${tag()}@example.test`;
  await g.getByLabel('First name', { exact: true }).fill('Gia');
  await g.getByLabel('Email', { exact: true }).fill(email);
  await page.getByTestId('game-get-code').click();
  await expect(page.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const rows = await sql`select pc.percent_bps from game_claims c join promo_codes pc on pc.id = c.promo_code_id where c.email = ${email}`;
  expect(rows[0]!.percent_bps).toBe(1000);
}

test.describe.configure({ mode: 'serial' });

for (const game of Object.keys(PLAY)) {
  test(`${game}: a short animated game, played to the drawn prize, then the code`, async ({ browser }) => {
    test.setTimeout(90_000);
    const sql = db();
    const { page } = await visitor(browser, sql, { game, cfg: { car_pages: 1 } });
    await visit(page, '/cars/toyota-corolla');
    await answerCookies(page);
    const card = page.getByTestId('game');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toHaveAttribute('data-game', game);
    // nothing about the prize before the game is played
    await expect(card).not.toContainText('10% off');
    await expect(page.getByRole('heading', { name: /You won|is saved/ })).toHaveCount(0);
    const box = (await card.boundingBox())!;
    expect(box.height).toBeLessThan((isPhone() ? 812 : 900) * 0.9);
    await axe(page, `${game} start`);
    await page.getByTestId('game-play').click();
    await axe(page, `${game} playing`);
    await PLAY[game]!(page);
    await axe(page, `${game} won`);
    await claim(page, sql, 'You won 10% off');
    await axe(page, `${game} code`);
    await page.context().close();
    await sql.end();
  });
}

test('the prize is never shown before a game: a prize already seen pops up small as "still waiting" (0171, 0176), never "You won", and the badge between', async ({ browser }) => {
  test.setTimeout(90_000);
  const sql = db();
  // the live case: an earlier game was played to the prize (revealed), and this browser forgot it (another tab,
  // cleared storage); the visitor reaches the page where a game fires
  const { page, vid } = await visitor(browser, sql, { game: 'wheel', revealed: true, cfg: { car_pages: 1 } });
  await visit(page, '/faq');
  await answerCookies(page);
  // 0176: the small slide-in with the prize waiting (Get my code, Play again), no game to play, never the full card
  const card = page.getByTestId('game');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-saved', 'true');
  await expect(card).toHaveAttribute('data-slim', 'true');
  await expect(card).toContainText('Your 10% off is still waiting');
  expect((await card.boundingBox())!.height).toBeLessThan((isPhone() ? 812 : 900) * 0.25);
  await expect(page.getByRole('heading', { name: /You won/ })).toHaveCount(0);
  await expect(page.getByTestId('game-play')).toHaveCount(0);
  await expect(page.getByTestId('game-again')).toBeVisible();
  await axe(page, 'waiting slide-in');
  // Get my code: the card with the form
  await page.getByTestId('game-open-code').click();
  await expect(page.getByRole('heading', { name: 'Your 10% off is still waiting' })).toBeVisible();
  await expect(page.getByTestId('game-get-code')).toBeVisible();
  await axe(page, 'waiting card');
  // no new play and no new draw
  expect((await sql`select count(*)::int n from game_plays where visitor_id = ${vid}`)[0]!.n).toBe(1);
  // closed: the small badge between pops
  await page.getByTestId('game-close').click();
  const badge = page.getByTestId('game-saved');
  await expect(badge).toBeVisible({ timeout: 15_000 });
  await expect(badge).toContainText('Your 10% off is saved');
  const b = (await badge.boundingBox())!;
  expect(b.height).toBeLessThan(130);
  await axe(page, 'saved badge', '[data-testid="game-saved"]');
  // on the next page: the badge again, no card yet (the re-show waits for the 3rd page view)
  await visit(page, '/how-it-works');
  await expect(badge).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="game"]')).toHaveCount(0);
  // the badge opens the claim form under "saved"
  await page.getByTestId('game-saved-open').click();
  await expect(page.getByTestId('game')).toHaveAttribute('data-saved', 'true');
  await axe(page, 'saved card');
  await claim(page, sql, 'Your 10% off is saved');
  expect((await sql`select count(*)::int n from game_plays where visitor_id = ${vid}`)[0]!.n).toBe(1);
  await page.context().close();
  await sql.end();
});

test('0176: a prize won in this browser and closed never pops up again in that visit: the badge only, on every page', async ({ browser }) => {
  test.setTimeout(120_000);
  const sql = db();
  const { page, vid } = await visitor(browser, sql, { game: 'dice', cfg: { car_pages: 1, reshow_pages: 1, reshow_seconds: 3 } });
  await visit(page, '/cars/toyota-corolla');
  await answerCookies(page);
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('game-play').click();
  await PLAY.dice!(page);
  await expect(page.getByRole('heading', { name: 'You won 10% off' })).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('game-close').click();
  // every page after the close (the re-show rules at 1 page and 3 seconds): the badge, never the card
  for (const p of ['/faq', '/cars/kia-forte', '/how-it-works', '/cars/toyota-corolla']) {
    await visit(page, p);
    await expect(page.getByTestId('game-saved')).toContainText('Your 10% off is saved', { timeout: 15_000 });
    await page.waitForTimeout(3500);
    await expect(page.getByTestId('game')).toHaveCount(0);
  }
  // the badge hidden for this visit when closed
  await page.getByTestId('game-saved-close').click();
  await visit(page, '/delivery');
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('game-saved')).toHaveCount(0);
  await expect(page.getByTestId('game')).toHaveCount(0);
  expect((await sql`select count(*)::int n from game_plays where visitor_id = ${vid}`)[0]!.n).toBe(1);
  await page.context().close();
  await sql.end();
});

// the games the next play may be: coin or dice (every other game seen in this round; 5600: the gas pump too, a game of skill)
const SEEN = ['wheel', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'slots', 'drop', 'mystery', 'pump'];
/** Plays the game on screen to its end; another go: Play again and its second game. */
// The server draws the second game from this visitor's history plus the browser's seen list: a history row of coin or dice
// (not slots, as the fixture of the 'used today' test inserts) would complete the round and make the replay game random.
async function playToPrize(page: Page) {
  const card = page.getByTestId('game');
  for (let round = 0; round < 2; round++) {
    const game = (await card.getAttribute('data-game'))!;
    expect(['coin', 'dice']).toContain(game);
    await PLAY[game]!(page);
    const replay = page.getByTestId('game-replay');
    await expect(page.getByRole('heading', { name: /^(You won|You keep)/ })).toBeVisible({ timeout: 15_000 });
    if (!(await replay.isVisible())) return;
    await replay.click();
    await expect(card).not.toHaveAttribute('data-game', game, { timeout: 15_000 });
  }
}

test('0176: the saved prize pops up once a visit, small; Play again starts a new game, keeps the better prize, then the code', async ({ browser }) => {
  test.setTimeout(150_000);
  const sql = db();
  // a saved 1% off (worse than any prize of the table): the new game's prize is kept
  const won = { label: '1% off', short: '1%', at: Date.now() };
  const { page, vid } = await visitor(browser, sql, { game: 'wheel', prize: { key: 'grp1', percent_bps: 100, weight: 1 }, revealed: true,
    cfg: { car_pages: 2, reshow_pages: 1, reshow_seconds: 3 }, storage: { cc_game: JSON.stringify({ seen: SEEN, won }) } });
  await visit(page, '/faq');
  await answerCookies(page);
  // the 1st page: the badge only (Get my code, Play again)
  await expect(page.getByTestId('game-saved')).toContainText('Your 1% off is saved', { timeout: 15_000 });
  await expect(page.getByTestId('game-saved-again')).toBeVisible();
  await axe(page, 'saved badge with Play again', '[data-testid="game-saved"]');
  await expect(page.getByTestId('game')).toHaveCount(0);
  // the 2nd page (the first-show rule): the small slide-in, never the full card
  await visit(page, '/cars/toyota-corolla');
  const card = page.getByTestId('game');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-repop', 'true');
  await expect(card).toHaveAttribute('data-slim', 'true');
  await expect(card).toContainText('Your 1% off is still waiting');
  const box = (await card.boundingBox())!;
  expect(box.height).toBeLessThan((isPhone() ? 812 : 900) * 0.25);
  expect(box.y).toBeGreaterThan((isPhone() ? 812 : 900) * 0.6);
  await expect(page.getByTestId('game-open-code')).toBeVisible();
  await expect(page.getByTestId('game-again')).toBeVisible();
  await axe(page, 'saved prize popping up again');
  // closed: never again in this visit, on any car page, by pages or by time; the badge between
  await page.getByTestId('game-close').click();
  for (const p of ['/cars/kia-forte', '/cars/toyota-corolla', '/faq', '/cars/kia-forte']) {
    await visit(page, p);
    await expect(page.getByTestId('game-saved')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(3500);
    await expect(card).toHaveCount(0);
  }
  // the badge's Play again: a new game (another kind), the full card
  await page.getByTestId('game-saved-again').click();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).not.toHaveAttribute('data-saved', 'true');
  await playToPrize(page);
  // the new prize is better than 1% off: kept, the saved play closed
  await expect(page.getByRole('heading', { name: /^You won / })).toBeVisible();
  await expect(page.getByTestId('game-kept')).toHaveAttribute('data-kept', 'new');
  await expect(page.getByTestId('game-kept')).toContainText('Better than your 1% off');
  await axe(page, 'Play again: the better prize');
  const plays = await sql`select dropped_at, again_of, claimed_at from game_plays where visitor_id = ${vid} order by created_at`;
  expect(plays[0]!.dropped_at).not.toBeNull();
  expect(plays.slice(1).every((p) => p.again_of !== null)).toBe(true);
  const email = `grp.${test.info().project.name}.${Date.now()}.${tag()}@example.test`;
  await card.getByLabel('First name', { exact: true }).fill('Gia');
  await card.getByLabel('Email', { exact: true }).fill(email);
  await page.getByTestId('game-get-code').click();
  await expect(page.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const rows = await sql`select pc.percent_bps, pc.amount_cents, g.again_of is not null as again from game_claims c join promo_codes pc on pc.id = c.promo_code_id join game_plays g on g.id = c.play_id where c.email = ${email}`;
  expect(rows[0]!.again).toBe(true);
  expect(rows[0]!.percent_bps).not.toBe(100);
  await page.context().close();
  await sql.end();
});

test('0176: Play again once a day: used today, the pop-up offers only the code; the next day Play again is back and the better saved prize is kept', async ({ browser }) => {
  test.setTimeout(150_000);
  const sql = db();
  // a saved 50% off (better than any prize of the table): it is kept whatever the new game gives
  const won = { label: '50% off', short: '50%', at: Date.now() };
  const { page, vid } = await visitor(browser, sql, { game: 'wheel', prize: { key: 'grp50', percent_bps: 5000, max_cents: 100000, weight: 1 }, revealed: true,
    cfg: { car_pages: 1 }, storage: { cc_game: JSON.stringify({ seen: SEEN, won }) } });
  const saved = (await sql`select id from game_plays where visitor_id = ${vid}`)[0]!.id as string;
  // Play again already used today (on another device of this visitor's browser id)
  await sql`insert into game_plays (visitor_id, game, prize, path, trigger, again_of, dropped_at) values (${vid}, 'slots', ${sql.json({ key: 'pct5', percent_bps: 500, weight: 54 } as never)}, '/', 'pages', ${saved}, now())`;
  await visit(page, '/cars/toyota-corolla');
  await answerCookies(page);
  const card = page.getByTestId('game');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-repop', 'true');
  await expect(card).toContainText('Your 50% off is still waiting');
  await expect(page.getByTestId('game-open-code')).toBeVisible();
  await expect(page.getByTestId('game-again')).toHaveCount(0);
  await page.getByTestId('game-close').click();
  // the next day (Toronto), a new visit (a new tab)
  await sql`update game_plays set created_at = ((app.today() - 1)::timestamp + interval '12 hours') at time zone app.tz() where visitor_id = ${vid} and again_of is not null`;
  const next = await page.context().newPage();
  await page.close();
  await visit(next, '/cars/kia-forte');
  const card2 = next.getByTestId('game');
  await expect(card2).toBeVisible({ timeout: 30_000 });
  await expect(card2).toHaveAttribute('data-repop', 'true');
  await expect(next.getByTestId('game-again')).toBeVisible();
  await next.getByTestId('game-again').click();
  await expect(card2).not.toHaveAttribute('data-saved', 'true', { timeout: 20_000 });
  await expect(card2).not.toHaveAttribute('data-slim', 'true');
  await playToPrize(next);
  await expect(next.getByRole('heading', { name: 'You keep your 50% off' })).toBeVisible();
  await expect(next.getByTestId('game-kept')).toHaveAttribute('data-kept', 'saved');
  await axe(next, 'Play again: the saved prize kept');
  const email = `grq.${test.info().project.name}.${Date.now()}.${tag()}@example.test`;
  await card2.getByLabel('First name', { exact: true }).fill('Gia');
  await card2.getByLabel('Email', { exact: true }).fill(email);
  await next.getByTestId('game-get-code').click();
  await expect(next.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const rows = await sql`select c.play_id, pc.percent_bps from game_claims c join promo_codes pc on pc.id = c.promo_code_id where c.email = ${email}`;
  expect(rows[0]!.play_id).toBe(saved);
  expect(rows[0]!.percent_bps).toBe(5000);
  // (an "another go" won by Play again is used up by its second game: it is never a prize to claim, so it is not counted)
  expect((await sql`select count(*)::int n from game_plays where visitor_id = ${vid} and again_of is not null and dropped_at is null and claimed_at is null
                      and not app.game_prize_is_replay(prize)`)[0]!.n).toBe(0);
  await next.context().close();
  await sql.end();
});

test('0171: another go: "You won another go!", Play again starts a different game, which ends in a code', async ({ browser }) => {
  test.setTimeout(120_000);
  const sql = db();
  // the browser has seen every game but the coin and the dice: the first is the coin (set here), the second the dice
  const seen = ['wheel', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'slots', 'drop', 'mystery', 'pump'];
  const { page, vid } = await visitor(browser, sql, { game: 'coin', prize: { key: 'replay', replay: true, weight: 15 }, cfg: { car_pages: 1 }, storage: { cc_game: JSON.stringify({ seen }) } });
  await visit(page, '/cars/toyota-corolla');
  await answerCookies(page);
  const card = page.getByTestId('game');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-game', 'coin');
  await page.getByTestId('game-play').click();
  await PLAY.coin!(page);
  await expect(page.getByRole('heading', { name: 'You won another go!' })).toBeVisible({ timeout: 15_000 });
  // no claim form for another go: Play again
  await expect(page.getByTestId('game-get-code')).toHaveCount(0);
  await expect(page.getByTestId('game-replay-offer')).toContainText('always ends in a discount');
  await axe(page, 'another go');
  // never kept as a saved discount
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cc_game') ?? '{}').won ?? null)).toBeNull();
  await page.getByTestId('game-replay').click();
  await expect(card).toHaveAttribute('data-game', 'dice', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: /^Your second go/ })).toBeVisible();
  await PLAY.dice!(page);
  await expect(page.getByRole('heading', { name: /^You won / })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'You won another go!' })).toHaveCount(0);
  const plays = await sql`select game, prize, replayed_at, replay_of, (select id from game_plays f where f.visitor_id = ${vid} and f.game = 'coin') as first from game_plays where visitor_id = ${vid} order by created_at`;
  expect(plays.length).toBe(2);
  expect(plays[0]!.replayed_at).not.toBeNull();
  expect(plays[1]!.replay_of).toBe(plays[1]!.first);
  expect((plays[1]!.prize as { replay?: boolean }).replay).toBeUndefined();
  const g = page.getByTestId('game');
  const email = `ga.${test.info().project.name}.${Date.now()}.${tag()}@example.test`;
  await g.getByLabel('First name', { exact: true }).fill('Gia');
  await g.getByLabel('Email', { exact: true }).fill(email);
  await page.getByTestId('game-get-code').click();
  await expect(page.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const rows = await sql`select g.replay_of is not null as second from game_claims c join game_plays g on g.id = c.play_id where c.email = ${email}`;
  expect(rows[0]!.second).toBe(true);
  await page.context().close();
  await sql.end();
});

test('0172: a winner plays again on a later visit: no game for the rest of the visit, a day later a new game and a 2nd code for the same email', async ({ browser }) => {
  test.setTimeout(150_000);
  const sql = db();
  const { page, vid } = await visitor(browser, sql, { game: 'dice', cfg: { car_pages: 1, reshow_pages: 1 } });
  await visit(page, '/cars/toyota-corolla');
  await answerCookies(page);
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('game-play').click();
  await PLAY.dice!(page);
  await expect(page.getByRole('heading', { name: 'You won 10% off' })).toBeVisible({ timeout: 15_000 });
  const g = page.getByTestId('game');
  const email = `gr.${test.info().project.name}.${Date.now()}.${tag()}@example.test`;
  await g.getByLabel('First name', { exact: true }).fill('Gia');
  await g.getByLabel('Email', { exact: true }).fill(email);
  await page.getByTestId('game-get-code').click();
  await expect(page.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const first = (await page.getByTestId('game-code').innerText()).trim();
  await page.getByTestId('game-close').click();
  // the rest of this visit: no game, no badge (the browser waits until the server's again_after, a day later)
  for (const p of ['/faq', '/how-it-works', '/cars/kia-forte']) await visit(page, p);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('game')).toHaveCount(0);
  await expect(page.getByTestId('game-saved')).toHaveCount(0);
  const mem = await page.evaluate(() => JSON.parse(localStorage.getItem('cc_game') ?? '{}') as { againAt?: number; claimed?: boolean });
  expect(mem.againAt).toBeGreaterThan(Date.now() + 23 * 3_600_000);
  expect(mem.claimed).toBeUndefined();
  // a day goes by: the claim is a day old in the database and in this browser's memory; the next visit is a new tab
  await sql`update game_claims set created_at = created_at - interval '25 hours' where email = ${email}`;
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('cc_game') ?? '{}'); m.againAt = Date.now() - 60_000; localStorage.setItem('cc_game', JSON.stringify(m)); });
  // the prize of the new play set in advance (the database returns the visitor's open play instead of drawing one)
  await sql`insert into game_plays (visitor_id, game, prize, path, trigger) values (${vid}, 'coin', ${sql.json(PRIZE10 as never)}, '/cars/toyota-corolla', 'pages')`;
  const next = await page.context().newPage();
  await page.close();
  await visit(next, '/cars/toyota-corolla');
  const card = next.getByTestId('game');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toHaveAttribute('data-game', 'coin');
  await next.getByTestId('game-play').click();
  await PLAY.coin!(next);
  await expect(next.getByRole('heading', { name: 'You won 10% off' })).toBeVisible({ timeout: 15_000 });
  await card.getByLabel('First name', { exact: true }).fill('Gia');
  await card.getByLabel('Email', { exact: true }).fill(email);
  await next.getByTestId('game-get-code').click();
  await expect(next.getByTestId('game-code')).toHaveText(/^WIN-[A-Z2-9]{4}-[A-Z2-9]{4}$/, { timeout: 30_000 });
  const second = (await next.getByTestId('game-code').innerText()).trim();
  expect(second).not.toBe(first);
  await axe(next, 'second code');
  const rows = await sql`select pc.code, pc.is_active from game_claims c join promo_codes pc on pc.id = c.promo_code_id where c.email = ${email} order by c.created_at`;
  expect(rows.map((r) => r.code)).toEqual([first, second]);
  expect(rows.every((r) => r.is_active)).toBe(true);
  await next.context().close();
  await sql.end();
});

test("the owner's timings as set live (0353): the 2nd page view, once a visit, and again on the next visit after 30 minutes away", async ({ browser }) => {
  test.setTimeout(150_000);
  const sql = db();
  const live = await sql`select app.game_cfg() c`;
  expect(live[0]!.c).toMatchObject({ car_pages: 2, seconds: 30, reshow_pages: 3, reshow_seconds: 120, per_visit: 1, per_day: 0, exit: true, visit_gap: 30 });
  const { page } = await visitor(browser, sql, {});
  await visit(page, '/faq');
  await answerCookies(page);
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('game')).toHaveCount(0);
  await visit(page, '/how-it-works');
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 20_000 });
  const first = (await page.getByTestId('game').getAttribute('data-game'))!;
  await axe(page, 'first game');
  // closed without playing: not again in this visit
  await page.getByTestId('game-close').click();
  await expect(page.getByTestId('game')).toHaveCount(0);
  for (const p of ['/delivery', '/requirements', '/cars', '/faq']) await visit(page, p);
  await page.waitForTimeout(2500);
  await expect(page.getByTestId('game')).toHaveCount(0);
  // 31 minutes away: the next page starts a new visit, and its 2nd page view brings a game (another one)
  await page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem('cc_game_visit') ?? '{}'); v.lastAt = Date.now() - 31 * 60_000; sessionStorage.setItem('cc_game_visit', JSON.stringify(v)); });
  await page.goto('/delivery', { waitUntil: 'load' });
  await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem('cc_game_visit') ?? '{}').pages ?? 0) === 1, null, { timeout: 15_000 });
  await visit(page, '/how-it-works');
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 20_000 });
  expect(await page.getByTestId('game').getAttribute('data-game')).not.toBe(first);
  await page.context().close();
  await sql.end();
});

test("the first game after 30 seconds on one page (the owner's setting)", async ({ browser }) => {
  test.setTimeout(90_000);
  test.skip(isPhone(), 'the time rule is the same on a phone; the computer run checks it');
  const sql = db();
  const { page } = await visitor(browser, sql, {});
  const t0 = Date.now();
  await visit(page, '/how-it-works');
  await answerCookies(page);
  await page.waitForTimeout(Math.max(0, 24_000 - (Date.now() - t0)));
  await expect(page.getByTestId('game')).toHaveCount(0);
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 25_000 });
  expect(Date.now() - t0).toBeGreaterThanOrEqual(29_000);
  await page.context().close();
  await sql.end();
});

test('no game once a booking request is in progress in this browser', async ({ browser }) => {
  test.setTimeout(90_000);
  const sql = db();
  const draft = JSON.stringify({ data: {}, step: 2, token: null, draftId: null, key: 'k', at: Date.now() });
  const { page } = await visitor(browser, sql, { cfg: { car_pages: 1, seconds: 5 }, storage: { 'cc.request.v2': draft } });
  await visit(page, '/cars/toyota-corolla');
  await answerCookies(page);
  for (const p of ['/faq', '/how-it-works', '/cars']) await visit(page, p);
  await page.waitForTimeout(7000);
  await expect(page.getByTestId('game')).toHaveCount(0);
  await expect(page.getByTestId('game-saved')).toHaveCount(0);
  await page.context().close();
  await sql.end();
});

test('the chat greeting: after 45 seconds, once a visit, with the car on a car page; a reply opens the chat with it', async ({ browser }) => {
  test.setTimeout(150_000);
  const sql = db();
  const live = await sql`select chat_greeting_seconds s from (select (app.settings()).*) x`;
  expect(live[0]!.s).toBe(45);
  // the live 45 seconds on the computer run; a shorter wait on the phone run
  const { page } = await visitor(browser, sql, { games: false, greet: true, after: isPhone() ? 6 : undefined });
  const t0 = Date.now();
  await page.goto('/cars/mercedes-benz-a220', { waitUntil: 'load' });
  await answerCookies(page);
  const bubble = page.getByTestId('chat-bubble');
  if (!isPhone()) {
    await page.waitForTimeout(Math.max(0, 38_000 - (Date.now() - t0)));
    await expect(bubble).toHaveCount(0);
  }
  await expect(bubble).toBeVisible({ timeout: isPhone() ? 20_000 : 30_000 });
  if (!isPhone()) expect(Date.now() - t0).toBeGreaterThanOrEqual(44_000);
  await expect(bubble).toHaveAttribute('data-kind', 'greeting');
  await expect(bubble).toContainText('CarmaCars');
  await expect(bubble).toContainText('Hi! Questions about the 2021 Mercedes-Benz A-Class?');
  // a preview only: the chat itself is not open
  await expect(page.locator('#ccw-panel')).toHaveCount(0);
  await axe(page, 'greeting', '[data-testid="chat-widget"]');
  const text = (await bubble.locator('p').innerText()).replace(/^CarmaCars\s*/, '').trim();
  await bubble.getByRole('button', { name: 'Reply' }).click();
  const first = page.getByTestId('chat-log').locator('[data-sender="ai"] .ccw-text').first();
  await expect(first).toHaveText(text, { timeout: 15_000 });
  await axe(page, 'chat with the greeting', '[data-testid="chat-widget"]');
  await page.keyboard.press('Escape');
  await expect(page.locator('#ccw-panel')).toHaveCount(0);
  await page.context().close();
  await sql.end();
});

test('the chat greeting shows once a visit, never over a game: it waits for the game to close', async ({ browser }) => {
  test.setTimeout(120_000);
  const sql = db();
  const { page } = await visitor(browser, sql, { game: 'coin', cfg: { car_pages: 1, seconds: 0 }, greet: true, after: 4 });
  await visit(page, '/faq');
  await answerCookies(page);
  await expect(page.getByTestId('game')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(8000);
  await expect(page.getByTestId('chat-bubble')).toHaveCount(0);
  await page.getByTestId('game-close').click();
  const bubble = page.getByTestId('chat-bubble');
  await expect(bubble).toBeVisible({ timeout: 15_000 });
  await expect(bubble).toContainText('Hi! Looking for a car? Ask me anything: prices, delivery, or what you need to rent.');
  await noOverflow(page);
  await bubble.getByRole('button', { name: 'No thanks' }).click();
  await expect(bubble).toHaveCount(0);
  // once a visit: not on the next pages
  await visit(page, '/how-it-works');
  await page.waitForTimeout(7000);
  await expect(page.getByTestId('chat-bubble')).toHaveCount(0);
  await page.context().close();
  await sql.end();
});

test('the chat greeting never opens on booking or sign-in pages', async ({ browser }) => {
  test.setTimeout(60_000);
  const sql = db();
  const { page } = await visitor(browser, sql, { games: false, greet: true, after: 2 });
  await page.goto('/sign-in', { waitUntil: 'load' });
  await answerCookies(page);
  await page.waitForTimeout(6000);
  await expect(page.getByTestId('chat-bubble')).toHaveCount(0);
  await page.goto('/book/toyota-corolla', { waitUntil: 'load' });
  await page.waitForTimeout(6000);
  await expect(page.getByTestId('chat-bubble')).toHaveCount(0);
  await page.context().close();
  await sql.end();
});
