import { expect, test } from '@playwright/test';
import { acceptCookies } from './helpers';

// REQ-653/685 (Dec 4): the car page has two ways to book. Request to book is the default and has no charge; Book instantly
// is off for a visitor the database does not let book at once, and says why. Both buttons lead somewhere real.
const CAR = '/cars/mercedes-benz-c300';

test('car page: Request to book is the default; Book instantly is off and says why', async ({ page }) => {
  await page.goto(CAR, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  const go = page.getByTestId('car-book-go');
  await expect(go).toBeVisible();
  await expect(go).toContainText('Request to book');
  expect(await go.getAttribute('href')).not.toContain('how=instant');
  const instant = page.getByTestId('car-how-instant');
  await expect(instant).toContainText('Book instantly');
  await expect(instant.locator('input[type="radio"]')).toBeDisabled();
  await expect(instant.locator('.option__body')).not.toHaveText('');
  await expect(page.getByTestId('car-how-request').locator('input[type="radio"]')).toBeChecked();
});

test('car page: the Request to book button opens the booking flow without how=instant', async ({ page }) => {
  await page.goto(CAR, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.getByTestId('car-book-go').click();
  await page.waitForURL((u) => u.pathname.startsWith('/book'), { timeout: 20_000 });
  expect(page.url()).not.toContain('how=instant');
  await expect(page.getByTestId('book-choice').or(page.getByTestId('wiz-book-choice')).or(page.locator('main')).first()).toBeVisible();
});

test('car page: a device hinted as instant-ready but refused by the server falls back to Request to book', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'cc-instant', value: '1', url: baseURL! }]);
  await page.goto(CAR, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await expect(page.getByTestId('car-book-go')).toContainText('Request to book');
  await expect(page.getByTestId('car-how-instant').locator('input[type="radio"]')).toBeDisabled();
});
