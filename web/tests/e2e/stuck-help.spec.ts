import { expect, test } from '@playwright/test';
import { acceptCookies, chooseCardCoverage } from './helpers';

// REQ-711: on a pricing step of the request (Add-ons, Review), a visitor who stays 90 seconds sees the call-us note once;
// a visitor who moves on in time does not. Run at 375 and 1440 by the projects. The clock is the page's, so no real wait.
test('the call-us note shows only to a visitor stuck on a pricing step', async ({ page }) => {
  test.setTimeout(120_000);
  const d = new Date(); d.setUTCDate(d.getUTCDate() + 200 + Math.floor(Math.random() * 100));
  const from = d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + 3); const to = d.toISOString().slice(0, 10);
  await page.clock.install();
  await page.goto(`/book/honda-civic?from=${from}&to=${to}&tf=10:00&tt=10:00`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.getByRole('button', { name: 'Continue to driver details' }).click();
  await page.locator('#rq-first').fill('Stuck');
  await page.locator('#rq-last').fill('Visitor');
  await page.locator('#rq-email').fill(`stuck.${Date.now()}@example.test`);
  await page.locator('#rq-phone').fill('647-555-0142');
  await page.locator('#rq-dobm').selectOption('4');
  await page.locator('#rq-dobd').fill('9');
  await page.locator('#rq-doby').fill('1990');
  await page.getByRole('button', { name: 'Continue to licence' }).click();
  await page.locator('label', { hasText: 'Ontario G2' }).click();
  await chooseCardCoverage(page);
  await page.getByRole('button', { name: 'Continue to add-ons' }).click();
  await expect(page.getByRole('heading', { name: 'Add-ons' })).toBeVisible();
  // a quick visitor: 30 seconds, then on to the review: no note
  await page.clock.fastForward(30_000);
  await expect(page.getByTestId('stuck-help')).toHaveCount(0);
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.clock.fastForward(30_000);
  await expect(page.getByTestId('stuck-help')).toHaveCount(0);
  // stuck: 90 seconds on the review
  await page.clock.fastForward(61_000);
  const note = page.getByTestId('stuck-help');
  await expect(note).toBeVisible();
  await expect(page.getByTestId('stuck-help-call')).toHaveAttribute('href', /^tel:/);
  const box = await note.boundingBox();
  const vp = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
  await page.getByTestId('stuck-help-close').click();
  await expect(note).toHaveCount(0);
  await page.clock.fastForward(200_000);
  await expect(note).toHaveCount(0);
});
