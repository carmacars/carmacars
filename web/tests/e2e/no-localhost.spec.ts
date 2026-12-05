import { test, expect } from '@playwright/test';
import { scanForLocalhost } from '../../src/lib/http/localhost-scan';

// REQ-287: the home-screen bookmark and the installed app never show localhost. Every public page's head, the web app
// manifest and the response headers (redirects included) hold no localhost address. On the live site (BASE_URL) nothing
// may name localhost. On a local test server the server's own address is left out, and the content security policy too
// (it lists the local database on a test stack).
const PAGES = ['/', '/cars', '/book', '/login', '/app', '/about', '/contact', '/faq', '/delivery'];

test('no localhost address in a public page head, the manifest or the headers', async ({ request, baseURL }) => {
  const own = baseURL && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL) ? new URL(baseURL).origin : undefined;
  const skip = own ? ['content-security-policy'] : [];
  const hits: string[] = [];
  for (const p of PAGES) {
    const r = await request.get(p, { maxRedirects: 0, failOnStatusCode: false });
    const html = r.status() < 300 ? await r.text() : '';
    for (const h of scanForLocalhost({ head: html, headers: r.headers() }, own, skip)) hits.push(`${p} ${h}`);
  }
  const mr = await request.get('/manifest.webmanifest');
  expect(mr.status()).toBe(200);
  const mtext = await mr.text();
  const m = JSON.parse(mtext) as { name: string; short_name: string };
  expect([m.name, m.short_name]).toEqual(['CarmaCars', 'CarmaCars']);
  for (const h of scanForLocalhost({ manifest: mtext, headers: mr.headers() }, own, skip)) hits.push(`/manifest.webmanifest ${h}`);
  expect(hits, `a localhost address would show on the saved bookmark:\n${hits.join('\n')}`).toEqual([]);
});

test('the home page head names CarmaCars for the bookmark and the manifest link', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'CarmaCars');
});
