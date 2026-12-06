import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';
import { mkPerson, signInAs } from './people';

// REQ-404: Admin > Hiring > Calls fits the screen (no sideways scroll at 375 and 1440), and each candidate page has Previous
// call and Next call in time order for that day (the first has no Previous, the last no Next).
const tag = () => randomBytes(3).toString('hex');

async function overflowOf(page: Page) {
  // the whole page, and the calls table's own box: neither scrolls sideways
  await noOverflow(page);
  const box = await page.getByTestId('hiring-calls').evaluate((e) => { const c = e.querySelector('.table-scroll') ?? e; return c.scrollWidth - c.clientWidth; });
  expect(box, 'the Calls card scrolls sideways').toBeLessThanOrEqual(0);
}

test('hiring Calls: no sideways scroll, and Previous and Next call follow the time order of the day', async ({ page }) => {
  test.setTimeout(180_000);
  const sql = db();
  const t = tag();
  const admin = await mkPerson(sql, 'admin', 'calls');
  const [d] = await sql`select (app.today() + 3)::text as day`;
  const day = d!.day as string;
  const [row] = await sql`insert into interview_days (day, start_time, end_time, mode, note) values (${day}::date, '09:00', '19:00', 'phone', ${'e2e calls ' + t}) returning id`;
  const names = ['Alma Early', 'Bea Middle', 'Cy Late'];
  const ids: string[] = [];
  for (const [i, name] of names.entries()) {
    const [slot] = await sql`insert into interview_slots (day_id, starts_at, ends_at)
      values (${row!.id}, ((${day}::date + time '10:00') + (${i} * interval '1 hour')) at time zone 'America/Toronto', ((${day}::date + time '10:15') + (${i} * interval '1 hour')) at time zone 'America/Toronto') returning id`;
    const [a] = await sql`insert into job_applications (role_id, status, full_name, email) select id, 'invited', ${`${name} ${t}`}, ${`calls.${i}.${t}@example.test`} from hiring_roles where slug = 'va-fleet-operations' returning id, token`;
    await sql`select app.hiring_book(${a!.token}, ${slot!.id}::uuid)`;
    ids.push(a!.id as string);
  }
  try {
    await signInAs(page, admin);
    await page.goto(`/admin/hiring?tab=calls&day=${day}`, { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await expect(page.getByTestId('hiring-calls')).toBeVisible({ timeout: 60_000 });
    for (const id of ids) await expect(page.getByTestId(`start-${id}`)).toBeVisible();
    await overflowOf(page);

    // Previous and Next, in time order
    await page.goto(`/admin/hiring/${ids[0]}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('cand-prev')).toHaveCount(0);
    await expect(page.getByTestId('cand-next')).toHaveAttribute('href', new RegExp(`/admin/hiring/${ids[1]}`));
    await page.goto(`/admin/hiring/${ids[1]}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('cand-prev')).toHaveAttribute('href', new RegExp(`/admin/hiring/${ids[0]}`));
    await expect(page.getByTestId('cand-next')).toHaveAttribute('href', new RegExp(`/admin/hiring/${ids[2]}`));
    await page.goto(`/admin/hiring/${ids[2]}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('cand-prev')).toHaveAttribute('href', new RegExp(`/admin/hiring/${ids[1]}`));
    await expect(page.getByTestId('cand-next')).toHaveCount(0);
    await page.getByTestId('cand-prev').click();
    await page.waitForURL(new RegExp(`/admin/hiring/${ids[1]}`));
  } finally {
    await sql`update job_applications set status = 'withdrawn', slot_id = null where id = any(${ids}::uuid[])`;
    await sql`delete from interview_slots where day_id = ${row!.id}`;
    await sql`delete from interview_days where id = ${row!.id}`;
    await sql.end();
  }
});
