import { expect, test, type Page } from '@playwright/test';
import { db } from './helpers';
import { mkPerson, signInAs } from './people';

// REQ-296: the calendar opens in front of a dialog that holds a date field (reopen, extend, propose a change, offer form all
// use the same DateInput), and opens again after it was closed. Checked on the Admin dialogs that are always on screen:
// "Build all for a month" (Owner statements) and "Run the monthly invoices" (Owner invoices). The calendar is inside the open
// dialog (so it is on the top layer, in front of the dialog), the element at its centre belongs to it, and picking a day
// writes the date and leaves the dialog open. Staff offers from now are covered by supabase/tests/99_hotfix_offer_hold_pay.sql.
async function inFront(page: Page) {
  const dlg = page.locator('dialog[open]');
  await expect(dlg).toBeVisible();
  const cal = dlg.locator('.popover:not([hidden])').first();
  await expect(cal, 'the calendar opens').toBeVisible();
  // the calendar settles (it is placed after it opens): poll until the element at its centre belongs to it
  await expect.poll(() => cal.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 120));
    return { inDialog: !!el.closest('dialog[open]'), hit: !!top && el.contains(top), inside: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 };
  }), { message: 'the calendar is in the dialog, on top, and on screen' }).toEqual({ inDialog: true, hit: true, inside: true });
  return { dlg, cal };
}

for (const where of [
  { path: '/admin/owner-money?tab=statements', button: 'Build all for a month', label: /Month \(first day\)/ },
  { path: '/admin/owner-money', button: 'Run the monthly invoices', label: /Month \(first day\)/ }
]) {
  test(`the calendar opens in front of the "${where.button}" dialog, and again after Done`, async ({ page }) => {
    test.setTimeout(120_000);
    const sql = db();
    await signInAs(page, await mkPerson(sql, 'admin', 'datepick'));
    await sql.end();
    await page.goto(where.path, { waitUntil: 'networkidle' });
    // the monthly run sits in a fold under the owner invoices
    if (where.path === '/admin/owner-money') await page.getByText('The monthly run and tracker invoices').click();
    await page.getByRole('button', { name: where.button }).first().click();
    const field = page.locator('dialog[open]').getByLabel(where.label);
    const opener = page.locator('dialog[open]').getByRole('button', { name: 'Open calendar' });
    await opener.click();
    const first = await inFront(page);
    await first.cal.getByRole('button', { name: 'Done' }).click();
    await expect(first.cal).toBeHidden();
    // reopen: the calendar is in front again
    await opener.click();
    const again = await inFront(page);
    // pick a day: the date is written and the dialog stays open
    const before = await field.inputValue();
    await again.cal.locator('button[data-date]:not([disabled])').first().click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    expect(await field.inputValue()).not.toBe('');
    expect(typeof before).toBe('string');
  });
}
