import { expect, test } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, controlsLegible, db, noOverflow, PUBLIC_PAGES } from './helpers';
// Hotfix: car-card Save and Compare buttons were white pills with white text on the dark "Pick your car" rail. The old
// checks missed it twice: seeded cars are samples (the buttons are not drawn for samples), and axe skips controls that
// sit off-screen in a horizontal rail. This spec (1) checks every button on the public pages for readable text and
// (2) draws the real car-card markup on dark and light sections, so the pair is checked whatever the fixtures are.
test('every button on the public pages shows readable text', async ({ page }) => {
  test.setTimeout(240_000);
  for (const path of PUBLIC_PAGES) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await acceptCookies(page);
    await page.waitForTimeout(400);
    await test.step(path, () => controlsLegible(page));
  }
});

test('car-card actions read on dark and light sections', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await acceptCookies(page);
  await page.evaluate(() => {
    const html = '<div class="car-actions"><button type="button" class="car-actions__btn" aria-pressed="false">Save</button><button type="button" class="car-actions__btn" aria-pressed="true">In compare</button></div>';
    for (const cls of ['on-dark', '']) { const s = document.createElement('section'); s.id = `probe-${cls || 'light'}`; s.className = cls; s.innerHTML = `<div class="car-card">${html}</div>`; document.body.appendChild(s); }
  });
  await controlsLegible(page, '#probe-on-dark');
  await controlsLegible(page, '#probe-light');
});

// Portals: each role signs in, then the page its menu starts on and the first 12 pages it links to are checked at this width.
// The user is an example.test fixture on a throwaway test database, so nothing is cleaned up afterwards.
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
for (const [role, home] of [['admin', '/admin'], ['va', '/admin'], ['field', '/field'], ['owner', '/owner'], ['renter', '/account']] as const) {
  test(`portal ${role}: every button on its menu pages shows readable text`, async ({ page }) => {
    test.setTimeout(300_000);
    const sql = db();
    const id = randomUUID(), email = `legible.${role}.${Date.now()}.${randomBytes(2).toString('hex')}@example.test`;
    try {
      await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
      await sql`insert into users (id, email, full_name) values (${id}, ${email}, 'Lee Legible')`;
      await sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
      await page.goto('/sign-in', { waitUntil: 'networkidle' });
      await acceptCookies(page);
      await page.locator('input[type="email"]').fill(email);
      await page.locator('input[type="password"]').fill(PW);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 60_000 });
      await page.goto(home, { waitUntil: 'domcontentloaded' });
      const base = new URL(page.url()).pathname.split('/')[1];
      const links = await page.evaluate((b) => [...new Set([...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).pathname).filter((h) => h.startsWith(`/${b}`) && !/sign-out|logout/.test(h)))].slice(0, 12), base);
      for (const path of [new URL(page.url()).pathname, ...links]) {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        await test.step(path, () => controlsLegible(page));
      }
    } finally {
      await sql.end();
    }
  });
}

// REQ-843 cookie bar: Ontario notice closes on scroll, Quebec is asked first then shrinks to a chip. OK stays the larger button.
test('cookie bar: Ontario notice closes on scroll, OK is the main button, opt-out is a small link', async ({ page, context, baseURL }) => {
  await context.clearCookies();
  await context.addCookies([{ name: 'cc_geo', value: 'CA-ON', domain: new URL(baseURL ?? 'http://localhost:3000').hostname, path: '/' }]);
  await page.goto('/faq');
  const bar = page.getByTestId('cookie-notice');
  await expect(bar).toBeVisible();
  await noOverflow(page);
  const ok = await page.getByTestId('cookie-ok').boundingBox();
  const out = await page.getByTestId('cookie-optout').boundingBox();
  expect(ok!.width * ok!.height).toBeGreaterThan(out!.width * out!.height);
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.mouse.wheel(0, 400);
  await expect(bar).toHaveCount(0);
});

test('cookie bar: Quebec is asked first, then shrinks to a chip that reopens it', async ({ page, context, baseURL }) => {
  await context.clearCookies();
  await context.addCookies([{ name: 'cc_geo', value: 'CA-QC', domain: new URL(baseURL ?? 'http://localhost:3000').hostname, path: '/' }]);
  await page.goto('/faq');
  const bar = page.getByTestId('cookie-banner');
  await expect(bar).toBeVisible();
  await noOverflow(page);
  await expect(page.getByTestId('cookie-chip')).toBeVisible({ timeout: 12_000 });
  await expect(bar).toHaveCount(0);
  expect((await context.cookies()).find((c) => c.name === 'cc_cookie_choice')).toBeUndefined();
  await page.getByTestId('cookie-chip').click();
  await expect(bar).toBeVisible();
  await page.getByTestId('cookie-accept').click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId('cookie-chip')).toHaveCount(0);
});
