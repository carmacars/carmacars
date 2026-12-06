import { expect, test, type Page } from '@playwright/test';
import { db } from './helpers';
import { mkPerson, signInAs, type Person, type Who } from './people';

// REQ-433: Admin's "view as" shows exactly the person's own portal: the same menu, sections and pieces as their own sign-in,
// plus only the red banner. signin.spec.ts compares the Sales and customer service assistants on the staff home and To do;
// this one compares each other portal and each other staff function (renter, owner, Fleet, Finance, Sales, field work) on
// their own screens, at 375 and 1440.
const CASES: Array<{ who: Who; key: string; urls: string[] }> = [
  { who: 'renter', key: 'account', urls: ['/account', '/account/bookings', '/account/profile'] },
  { who: 'owner', key: 'owner', urls: ['/owner', '/owner/bookings', '/owner/vehicles'] },
  { who: 'fleet', key: 'va-fleet', urls: ['/staff', '/staff/bookings', '/staff/calendar'] },
  { who: 'finance', key: 'va-finance', urls: ['/staff', '/staff/payments', '/staff/money'] },
  { who: 'sales', key: 'va-sales', urls: ['/staff', '/staff/leads', '/staff/visitors', '/staff/my-sales'] },
  { who: 'field', key: 'field', urls: ['/staff/field'] }
];

// A profile while viewing leaves out what changes a credential or belongs to the device in the person's hand (REQ-433: the
// view is read only): sign-in, message channel, phone alerts, location and account deletion. Both sides drop them.
const NOT_WHILE_VIEWING = new Set(['Sign-in', 'Delete my account', 'Messages', 'Phone alerts', 'Location on the live map']);

// what a screen shows, without the parts that tick or carry a per-request value or the banner itself
async function snapshot(page: Page, url: string) {
  // 'load' then the main landmark: a page that keeps one request open (live pulse, beacon) never reaches 'networkidle', and
  // with no navigation timeout the test then waited its whole 600 s (Dec 6: 8/8 shards ran 90 minutes).
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  await page.locator('main').first().waitFor({ timeout: 30_000 });
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  return page.evaluate((skip) => {
    const norm = (t: string) => t.replace(/\s+/g, ' ').replace(/\d+/g, '#').trim();
    for (const t of Array.from(document.querySelectorAll('[role="timer"], .pu-timer, .ad-wait, time, [data-testid^="view-as"], [data-testid^="guide-banner"], [data-testid="townhall-link"], [data-testid^="bug-report"], [data-testid="voice-launch"], .gm-anchor, [data-testid="ptr"]'))) t.remove();
    const main = document.querySelector('main') ?? document.body;
    const kinds = new Set(Array.from(main.querySelectorAll('[data-testid]')).map((e) => e.getAttribute('data-testid')!)
      .filter((t) => t !== 'sort-select' && t !== 'va-stat-overdue' && t !== 'sign-out-viewing' && t !== 'sound-toggle').map((t) => t.replace(/^(va-reply|va-licence|task|booking|row|car|start|call)-.*$/, '$1-*')));
    const nav = Array.from(document.querySelectorAll('nav a, .ad__rail a')).map((a) => norm((a as HTMLElement).innerText)).filter(Boolean);
    return {
      path: location.pathname,
      nav: [...new Set(nav)].filter((w) => w !== '#').join(' | '),
      headings: Array.from(main.querySelectorAll('h1, h2')).map((h) => norm((h as HTMLElement).innerText).replace(/^Next up: .*$/, 'Next up')).filter((h) => !skip.includes(h)).join(' | '),
      pieces: skip.length ? '' : [...kinds].sort().join(',')
    };
  }, url.endsWith('/profile') ? [...NOT_WHILE_VIEWING] : []);
}

for (const c of CASES) {
  test(`view as matches the person's own portal: ${c.key}`, async ({ browser }, info) => {
    test.setTimeout(240_000);
    const phone = info.project.name.startsWith('phone');
    const vp = phone ? { width: 375, height: 812 } : { width: 1440, height: 900 };
    const sql = db();
    const person = await mkPerson(sql, c.who, 'viewas');
    const admin = await mkPerson(sql, 'admin', 'viewas');
    await sql.end();
    const own = await (await browser.newContext({ viewport: vp, baseURL: info.project.use.baseURL })).newPage();
    own.setDefaultTimeout(30_000);
    await signInAs(own, person as Person);
    const mine = [];
    for (const u of c.urls) mine.push(await snapshot(own, u));
    await own.context().close();

    const page = await (await browser.newContext({ viewport: vp, baseURL: info.project.use.baseURL })).newPage();
    page.setDefaultTimeout(30_000);
    await signInAs(page, admin);
    await page.goto(`/admin/portals?q=${encodeURIComponent(person.email)}`);
    const form = page.getByTestId(`open-as-${c.key}`);
    await form.locator('select').selectOption(person.id);
    await form.getByRole('button', { name: 'Open as this person' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/admin'));
    await expect(page.getByTestId('view-as-banner')).toContainText('read only');
    for (const [i, u] of c.urls.entries()) {
      const seen = await snapshot(page, u);
      expect(seen.path, `${c.key} ${u}: the same page opens`).toBe(mine[i]!.path);
      expect(seen.nav, `${c.key} ${u}: the menu`).toBe(mine[i]!.nav);
      expect(seen.headings, `${c.key} ${u}: the sections`).toBe(mine[i]!.headings);
      const a = seen.pieces.split(','), b = mine[i]!.pieces.split(',');
      expect({ onlyViewing: a.filter((x) => !b.includes(x)), onlyOwn: b.filter((x) => !a.includes(x)) }, `${c.key} ${u}: the same pieces on the screen`).toEqual({ onlyViewing: [], onlyOwn: [] });
    }
    // snapshot() removes the banner from the page it reads: open the screen again for the Exit button
    await page.goto(c.urls[0]!, { waitUntil: 'load' });
    await page.getByTestId('view-as-exit').click();
    await page.context().close();
  });
}
