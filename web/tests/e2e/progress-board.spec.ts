import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { db, noOverflow } from './helpers';
import { mkPerson, signInAs } from './people';

// REQ-530: the Admin progress board lists every requirement of docs/owner/requirements.json with its status, filters by status,
// and fits the screen at 375 and 1440.
const REQS = JSON.parse(readFileSync('../docs/owner/requirements.json', 'utf8')) as Array<{ id: string; status: string }>;

test('the progress board lists every requirement and filters by status', async ({ page }) => {
  test.setTimeout(120_000);
  const sql = db();
  await signInAs(page, await mkPerson(sql, 'admin', 'board'));
  await sql.end();
  await page.goto('/admin/progress', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('progress-areas')).toBeVisible();
  const done = REQS.filter((r) => r.status === 'done').length;
  await expect(page.getByText(`${done} of ${REQS.length}`).first()).toBeVisible();
  await expect(page.getByTestId('progress-table').locator('tbody tr')).toHaveCount(REQS.length);
  await noOverflow(page);
  await page.goto('/admin/progress?status=not+started', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('progress-table').locator('tbody tr')).toHaveCount(REQS.filter((r) => r.status === 'not started').length);
});
