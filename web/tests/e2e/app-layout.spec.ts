// REQ-1429: on a phone the website takes the app's layout: one Trip dates row on /cars, and the home search card
// right under the headline. A wider screen keeps its bar.
import { expect, test } from '@playwright/test';
import { noOverflow, watch } from './helpers';

test('phone layout: /cars is one Trip dates row until opened; home searches under the headline', async ({ page }, info) => {
  const errors = watch(page);
  const phone = info.project.name === 'phone-375';
  await page.goto('/cars');
  const trip = page.getByTestId('fleet-trip');
  const dates = page.getByTestId('fleet-options');
  if (phone) {
    await expect(dates).toBeHidden();
    await trip.click();
    await expect(dates).toBeVisible();
    await page.getByTestId('fleet-fold').click();
    await expect(trip).toBeVisible();
  } else {
    await expect(trip).toBeHidden();
    await expect(dates).toBeVisible();
  }
  await noOverflow(page);
  await page.goto('/');
  const lead = (await page.locator('.p-home .hero__copy .lead').boundingBox())!;
  const search = (await page.locator('.p-home .hero__inner > :not(.hero__copy)').first().boundingBox())!;
  expect(lead.y > search.y).toBe(phone);
  await noOverflow(page);
  expect(errors).toEqual([]);
});
