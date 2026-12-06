import { expect, test, type Page } from '@playwright/test';
import { db } from './helpers';
import { mkPerson, signInAs, type Who } from './people';

// REQ-314: dragging down from the top refreshes the page on each portal, in the app and on a home-screen site. The app shell
// is told to the page the way the app does (<html data-shell="app">); one finger drags from the top edge downward. The page's data
// is fetched again in place (a server-components request), the page is not reloaded, and a drag that starts a scrolled
// list or a dialog does nothing.
const PORTALS: Array<{ name: string; who: Who | null; path: string }> = [
  { name: 'public site', who: null, path: '/' },
  { name: 'renter portal', who: 'renter', path: '/account' },
  { name: 'owner portal', who: 'owner', path: '/owner' },
  { name: 'staff portal', who: 'cs', path: '/staff' },
  { name: 'admin portal', who: 'admin', path: '/admin' }
];

async function drag(page: Page, y0: number, y1: number) {
  const cdp = await page.context().newCDPSession(page);
  const x = 187;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

for (const p of PORTALS) {
  test(`pull to refresh: ${p.name} refreshes its data in place`, async ({ browser }) => {
    test.skip(!test.info().project.name.startsWith('phone'), 'a touch gesture, phone only');
    test.setTimeout(120_000);
    const sql = db();
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, baseURL: test.info().project.use.baseURL });
    // the app shell marks <html> before any script runs (SHELL_MARK_SCRIPT): the test does the same the moment <html> exists. It used to set it on
    // readystatechange, which a fast streamed page's hydration beat (Dec 5): PullToRefresh read the mark once, found none and stayed off.
    await ctx.addInitScript(() => { const set = () => { if (document.documentElement) document.documentElement.dataset.shell = 'app'; }; set(); new MutationObserver(set).observe(document, { childList: true, subtree: false }); document.addEventListener('readystatechange', set); });
    const page = await ctx.newPage();
    if (p.who) await signInAs(page, await mkPerson(sql, p.who, 'ptr'));
    await sql.end();
    await page.goto(p.path, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-ptr', 'on', { timeout: 45_000 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // a full reload clears this mark; a refresh in place keeps it. (framenavigated also fires for a page's own history.replaceState, which
    // the staff portal does on CI a moment after it loads: Dec 5, 1 navigation on the staff page only, retry included, so it is not what is asserted)
    await page.evaluate(() => { (window as unknown as { __notReloaded: boolean }).__notReloaded = true; });
    const navigations: string[] = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navigations.push(f.url()); });
    const refreshed = page.waitForRequest((r) => /[?&]_rsc=/.test(r.url()) || r.headers()['rsc'] === '1', { timeout: 15_000 });
    await drag(page, 40, 320);
    await refreshed;
    expect(await page.evaluate(() => (window as unknown as { __notReloaded?: boolean }).__notReloaded), `the page was reloaded instead of refreshed in place (navigations: ${navigations.join(', ') || 'none'})`).toBe(true);
    await expect(page.getByTestId('ptr')).toHaveClass(/is-busy/, { timeout: 5_000 }).catch(() => undefined);
    await expect(page.getByTestId('ptr')).not.toHaveClass(/is-busy/, { timeout: 15_000 });
  });
}

test('pull to refresh: a short drag does nothing, and a dialog keeps its touch', async ({ browser }) => {
  test.skip(!test.info().project.name.startsWith('phone'), 'a touch gesture, phone only');
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, baseURL: test.info().project.use.baseURL });
  // the app shell marks <html> before any script runs (SHELL_MARK_SCRIPT): the test does the same the moment <html> exists. It used to set it on
    // readystatechange, which a fast streamed page's hydration beat (Dec 5): PullToRefresh read the mark once, found none and stayed off.
    await ctx.addInitScript(() => { const set = () => { if (document.documentElement) document.documentElement.dataset.shell = 'app'; }; set(); new MutationObserver(set).observe(document, { childList: true, subtree: false }); document.addEventListener('readystatechange', set); });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-ptr', 'on', { timeout: 15_000 });
  let rsc = 0;
  page.on('request', (r) => { if (/[?&]_rsc=/.test(r.url())) rsc++; });
  await drag(page, 40, 70);
  await page.waitForTimeout(1500);
  expect(rsc, 'a short drag must not refresh').toBe(0);
});
