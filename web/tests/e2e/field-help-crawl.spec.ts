import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acceptCookies, db } from './helpers';
import { mkPerson, signInAs, type Who } from './people';
import { CONFUSING, PREFILL } from '../../src/features/info/field-help';

// REQ-357: a crawl lists every form field of the pages below with its help line and (i) tip, fails on a confusing field
// with no (i), and checks that each form that knows its person opens pre-filled (PREFILL). The list is written to
// test-results/field-help.json.
const PAGES: Array<{ who: Who | null; path: string }> = [
  { who: null, path: '/book/mercedes-benz-c300' }, { who: null, path: '/list-your-car' },
  { who: 'renter', path: '/account/profile' }, { who: 'owner', path: '/owner/profile' }, { who: 'sales', path: '/staff/profile' },
  { who: 'admin', path: '/admin/settings' }, { who: 'admin', path: '/admin/settings/program' }
];

interface Row { page: string; label: string; tip: boolean; hint: boolean; confusing: boolean }
async function fields(page: Page, path: string): Promise<Row[]> {
  return page.evaluate((p) => {
    const rows: Row[] = [];
    for (const el of Array.from(document.querySelectorAll('input, select, textarea')) as HTMLInputElement[]) {
      if (el.type === 'hidden' || el.type === 'search' || el.type === 'submit' || el.type === 'button' || !(el.offsetWidth || el.offsetHeight)) continue;
      const lab = (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label') || el.closest('fieldset')?.querySelector('legend');
      const label = (lab?.textContent ?? el.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim();
      if (!label) continue;
      const box = el.closest('.field') ?? lab?.parentElement ?? el.parentElement;
      rows.push({ page: p, label, tip: !!box?.querySelector('button[aria-label^="About"], [data-testid^="info-"]'), hint: !!box?.querySelector('.hint, .small, [id$="-hint"]'), confusing: false });
    }
    return rows;
  }, path) as Promise<Row[]>;
}

test('every confusing field has an (i) tip; the list of fields is written', async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  const sql = db();
  const all: Row[] = []; const missing: string[] = [];
  const people = new Map<Who, Awaited<ReturnType<typeof mkPerson>>>();
  for (const pg of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: test.info().project.use.baseURL });
    const page = await ctx.newPage();
    if (pg.who) { if (!people.has(pg.who)) people.set(pg.who, await mkPerson(sql, pg.who, 'help')); await signInAs(page, people.get(pg.who)!); }
    const r = await page.goto(pg.path, { waitUntil: 'networkidle' });
    if (!r || r.status() >= 400) { missing.push(`${pg.path} did not open (${r?.status()})`); await ctx.close(); continue; }
    await acceptCookies(page);
    for (const f of await fields(page, pg.path)) {
      f.confusing = CONFUSING.test(f.label);
      all.push(f);
      if (f.confusing && !f.tip) missing.push(`${pg.path}: "${f.label}" has no (i) tip`);
    }
    await ctx.close();
  }
  await sql.end();
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/field-help.json', JSON.stringify(all, null, 2));
  expect(all.length, 'the crawl found form fields').toBeGreaterThan(10);
  expect(missing, `confusing fields without an (i) tip:\n${missing.join('\n')}`).toEqual([]);
});

test('forms that know their person open pre-filled', async ({ browser }) => {
  test.setTimeout(5 * 60_000);
  const sql = db();
  const problems: string[] = [];
  for (const form of PREFILL) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: test.info().project.use.baseURL });
    const page = await ctx.newPage();
    await signInAs(page, await mkPerson(sql, form.who, 'fill'));
    await page.goto(form.path, { waitUntil: 'networkidle' });
    await acceptCookies(page);
    for (const f of form.fields) {
      // the field is an input, or, for a number already verified on this device, text (rq-phone-given); the profile loads after the
      // page, so read it until it matches or 10 seconds pass
      const word = new RegExp(f.label.source.replace(/[\^$]/g, ''));
      const read = async () => {
        const lab = page.locator('label').filter({ hasText: f.label }).first();
        const id = await lab.getAttribute('for', { timeout: 1_000 }).catch(() => null);
        if (id) return page.locator(`[id="${id}"]`).inputValue({ timeout: 1_000 }).catch(() => '');
        return page.locator('.field').filter({ hasText: word }).first().innerText({ timeout: 1_000 }).catch(() => '');
      };
      let v = await read();
      for (let i = 0; i < 20 && !f.value.test(v); i++) { await page.waitForTimeout(500); v = await read(); }
      if (!f.value.test(v)) problems.push(`${form.who} ${form.path}: "${f.label}" (from ${f.source}) opened as "${v}"`);
    }
    await ctx.close();
  }
  await sql.end();
  expect(problems, `known data not pre-filled:\n${problems.join('\n')}`).toEqual([]);
});
