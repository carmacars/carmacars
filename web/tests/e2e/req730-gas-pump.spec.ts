import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { acceptCookies, db, noOverflow, watch } from './helpers';

// REQ-730 (migration 5600): the gas pump, at 375 and 1440. The pump plays from the card: Start runs the meter, Stop ends
// it, and a stop that is not exactly $100.00 ends the game with no prize ("So close", the reading, Close), recorded by the
// database as a closed play that can never be claimed. A win needs a stop inside a 12 to 18 ms window, which a test
// browser cannot hit on purpose: the database suite (99_req730_gas_pump.sql) tests the win and its claim. The preview
// runs a sample meter with no server call.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

async function axe(page: Page, where: string) {
  await noOverflow(page);
  const r = await new AxeBuilder({ page: page as never }).include('[data-testid="game"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
}

/** Start the pump, let the meter pass $1.00, stop it well before $100.00. */
async function stopEarly(page: Page) {
  const card = page.getByTestId('game');
  await card.getByTestId('game-action').click();
  await expect(card.getByTestId('pump-meter')).not.toHaveText('$0.00', { timeout: 10_000 });
  await card.getByTestId('pump-stop').click();
  await expect(card.getByTestId('game-lost')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'So close' })).toBeVisible();
  await expect(card.getByTestId('game-lost')).toContainText(/You stopped the pump at \$\d+\.\d\d\. Only exactly \$100\.00 wins/);
}

test('preview: the pump runs a sample meter, a stop off $100.00 has no prize, nothing goes to the server', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = watch(page);
  const calls: string[] = [];
  page.on('request', (r) => { if (/game_start|game_reveal|\/api\/games/.test(r.url())) calls.push(r.url()); });
  await page.goto('/?preview=game&game=pump');
  await acceptCookies(page);
  const card = page.locator('[data-testid="game"][data-preview="true"]');
  await expect(card).toHaveAttribute('data-game', 'pump', { timeout: 20_000 });
  await acceptCookies(page);
  await expect(card).toContainText('Stop the pump on exactly $100.00');
  await card.getByTestId('game-play').click();
  await stopEarly(page);
  await card.getByTestId('game-lost-close').click();
  await expect(card).toHaveCount(0);
  expect(calls).toEqual([]);
  expect(errors).toEqual([]);
});

test('a real play: the database reads the stop, the play closes with no prize, and it cannot be claimed', async ({ browser }) => {
  test.setTimeout(90_000);
  const sql = db();
  const vid = randomUUID();
  await sql`delete from app.rate_limit_hits where key like 'game-%'`;
  const isPhone = test.info().project.name.includes('phone');
  const c = await browser.newContext({ viewport: isPhone ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: isPhone,
    baseURL: test.info().project.use.baseURL, reducedMotion: 'no-preference' });
  await c.addCookies([{ name: 'cc_vid', value: vid, url: test.info().project.use.baseURL! }]);
  await c.addInitScript(() => { try { localStorage.setItem('cc_games_e2e', '1'); localStorage.setItem('cc_games_e2e_cfg', JSON.stringify({ car_pages: 1, per_visit: 1 })); } catch { /* none */ } });
  await sql`insert into game_plays (visitor_id, game, prize, path, trigger) values (${vid}, 'pump', ${sql.json({ key: 'pct10', percent_bps: 1000, weight: 25 } as never)}, '/cars/toyota-corolla', 'pages')`;
  const page = await c.newPage();
  const errors = watch(page);
  await page.goto('/cars/toyota-corolla', { waitUntil: 'load' });
  await acceptCookies(page);
  const card = page.getByTestId('game');
  await expect(card).toHaveAttribute('data-game', 'pump', { timeout: 30_000 });
  await expect(card).not.toContainText('10% off');
  await axe(page, 'pump start');
  await card.getByTestId('game-play').click();
  await stopEarly(page);
  await axe(page, 'pump lost');
  const rows = await sql`select token, pump_cents, pump_ms, dropped_at, revealed_at from game_plays where visitor_id = ${vid}`;
  expect(rows.length).toBe(1);
  expect(rows[0]!.pump_cents).toBeLessThan(10000);
  expect(rows[0]!.pump_ms).toBeGreaterThan(0);
  expect(rows[0]!.dropped_at).not.toBeNull();
  expect(rows[0]!.revealed_at).toBeNull();
  const claim = await page.request.post('/api/games', { data: { token: rows[0]!.token, first_name: 'Gia', email: `gp.${Date.now()}@example.test` }, headers: { origin: new URL(page.url()).origin } });
  expect((await claim.json()).error).toBe('pump_lost');
  await card.getByTestId('game-lost-close').click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
  await c.close();
  await sql.end();
});
