import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { noOverflow } from './helpers';

// Cookie bar (compact, OK first, never lingers). Notice region closes on scroll; ask-first region shrinks to a chip.
const host = (baseURL?: string) => new URL(baseURL ?? 'http://localhost:3000').hostname;
const shot = process.env.COOKIE_SHOTS;

test('cookie bar: Ontario notice closes on scroll, OK is the main button, opt-out is a small link', async ({ page, context, baseURL }) => {
  await context.clearCookies();
  await context.addCookies([{ name: 'cc_geo', value: 'CA-ON', domain: host(baseURL), path: '/' }]);
  await page.goto('/faq');
  const bar = page.getByTestId('cookie-notice');
  await expect(bar).toBeVisible();
  await noOverflow(page);
  const ok = await page.getByTestId('cookie-ok').boundingBox();
  const out = await page.getByTestId('cookie-optout').boundingBox();
  expect(ok!.width * ok!.height).toBeGreaterThan(out!.width * out!.height);
  if (shot) { mkdirSync(shot, { recursive: true }); await bar.screenshot({ path: `${shot}/notice-${test.info().project.name}.png` }); await page.screenshot({ path: `${shot}/notice-page-${test.info().project.name}.png` }); }
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.mouse.wheel(0, 400);
  await expect(bar).toHaveCount(0);
});

test('cookie bar: Quebec is asked first, then shrinks to a chip that reopens it', async ({ page, context, baseURL }) => {
  await context.clearCookies();
  await context.addCookies([{ name: 'cc_geo', value: 'CA-QC', domain: host(baseURL), path: '/' }]);
  await page.goto('/faq');
  const bar = page.getByTestId('cookie-banner');
  await expect(bar).toBeVisible();
  await noOverflow(page);
  if (shot) { mkdirSync(shot, { recursive: true }); await page.screenshot({ path: `${shot}/ask-page-${test.info().project.name}.png` }); }
  await expect(page.getByTestId('cookie-chip')).toBeVisible({ timeout: 12_000 });
  await expect(bar).toHaveCount(0);
  expect((await context.cookies()).find((c) => c.name === 'cc_cookie_choice')).toBeUndefined();
  await page.getByTestId('cookie-chip').click();
  await expect(bar).toBeVisible();
  await page.getByTestId('cookie-accept').click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId('cookie-chip')).toHaveCount(0);
});
