import { expect, test } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';
import { ADMIN_HUBS, ADMIN_SECTIONS, type HubTab } from '../../src/features/admin/hubs';

// REQ-897 (Abbas, Dec 7: "buttons under menu don't work"): every address in the Admin menu, its tab rows and its page buttons opens,
// at 375 and 1440: no 404, no server error, no crash page. The file check (src/features/staff/nav-pages.test.ts) proves each
// address has a page; this proves each one renders for a signed-in Admin.
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const addresses = [...new Set([
  ...ADMIN_HUBS.flatMap((h) => [...h.tabs, ...(h.actions ?? [])].map((t) => t.href)),
  ...ADMIN_SECTIONS.flatMap((s) => s.items.filter((i): i is HubTab => typeof i !== 'string').map((i) => i.href))
].filter((h) => h.startsWith('/admin') && !h.includes('[')))];

test('Admin: every menu, tab and page-button address opens', async ({ page }) => {
  test.setTimeout(240_000);
  const sql = db();
  const id = randomUUID(); const email = `admin.menu.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, 'Menu Checker')`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  await sql.end();
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
  const bad: string[] = [];
  for (const href of addresses) {
    const r = await page.goto(href, { waitUntil: 'domcontentloaded' });
    const status = r?.status() ?? 0;
    if (status >= 400) { bad.push(`${href}: ${status}`); continue; }
    if (!(await page.locator('main h1, main h2, h1').first().isVisible().catch(() => false))) bad.push(`${href}: no heading`);
  }
  expect(bad, 'menu addresses that did not open').toEqual([]);
});
