import { expect, test } from '@playwright/test';
import { acceptCookies, controlsLegible, PUBLIC_PAGES } from './helpers';
// Hotfix: car-card Save and Compare buttons were white pills with white text on the dark "Pick your car" rail. The old
// checks missed it twice: seeded cars are samples (the buttons are not drawn for samples), and axe skips controls that
// sit off-screen in a horizontal rail. This spec (1) checks every button on the public pages for readable text and
// (2) draws the real car-card markup on dark and light sections, so the pair is checked whatever the fixtures are.
test('every button on the public pages shows readable text', async ({ page }) => {
  test.setTimeout(240_000);
  for (const path of PUBLIC_PAGES) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await acceptCookies(page);
    await page.waitForTimeout(400);
    await test.step(path, () => controlsLegible(page));
  }
});

test('car-card actions read on dark and light sections', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await acceptCookies(page);
  await page.evaluate(() => {
    const html = '<div class="car-actions"><button type="button" class="car-actions__btn" aria-pressed="false">Save</button><button type="button" class="car-actions__btn" aria-pressed="true">In compare</button></div>';
    for (const cls of ['on-dark', '']) { const s = document.createElement('section'); s.id = `probe-${cls || 'light'}`; s.className = cls; s.innerHTML = `<div class="car-card">${html}</div>`; document.body.appendChild(s); }
  });
  await controlsLegible(page, '#probe-on-dark');
  await controlsLegible(page, '#probe-light');
});
