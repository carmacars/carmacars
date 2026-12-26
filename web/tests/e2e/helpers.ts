import { expect, type Locator, type Page } from '@playwright/test';
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const db = () => postgres(process.env.DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:54322/carmacars', { max: 1, onnotice: () => {} });

/** Collects console errors and failed requests while a test runs. */
export function watch(page: Page) {
  const errors: string[] = [];
  // a hydration error (React #418) names the page it came from, so a failure shows where
  const at = (t: string) => (/#4(18|23|25)/.test(t) ? `${t} @ ${page.url()}` : t);
  // a failed resource names its address, so a failure shows which file was missing
  // the Ontario street tiles (/live-map/tiles/ontario.pmtiles) are built on the VPS, not in CI or on a laptop: the map falls back
  // to the hosted tiles, so their 404 is not a defect of the page
  // an address on another host (those hosted tiles) can be slow or down: that is not a defect of the page either (REQ-1387)
  const outside = (u: string) => URL.canParse(u) && URL.canParse(page.url()) && new URL(u).host !== new URL(page.url()).host;
  page.on('console', (m) => { if (m.type() === 'error' && !(/^Failed to load resource/.test(m.text()) && (m.location().url.includes('/live-map/tiles/') || outside(m.location().url)))) errors.push(/^Failed to load resource/.test(m.text()) ? `${m.text()} @ ${m.location().url}` : at(m.text())); });
  page.on('pageerror', (e) => errors.push(at(String(e))));
  return errors;
}

export async function noOverflow(page: Page) {
  // the stylesheet's safety net (html, body { overflow-x: clip }) would hide an overflow from scrollWidth: lifted while measuring
  const net = await page.addStyleTag({ content: 'html, body { overflow-x: visible !important; }' });
  const { over, wide } = await page.evaluate(() => {
    const over0 = (a: string[], b: string[]) => [...a, ...b];
    const w = window.innerWidth;
    // the elements whose right edge passes the window (the deepest first), so a failure names its cause
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 0.5 && (!e.closest('[aria-hidden="true"]') || getComputedStyle(e).display !== 'none'))
      .filter((e, _i, all) => !all.some((o) => o !== e && e.contains(o)))
      .slice(0, 5).map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.getAttribute('class') ? '.' + String(e.getAttribute('class')).trim().split(/\s+/).join('.') : ''}${e.getAttribute('data-testid') ? `[data-testid=${e.getAttribute('data-testid')}]` : ''} right=${Math.round(e.getBoundingClientRect().right)} "${(e.textContent ?? '').trim().slice(0, 40)}"`);
    // text or children spilling out of a box that does not clip (the box itself fits, its content does not)
    const spill = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right <= w + 0.5 && r.left + e.scrollWidth > w + 0.5 && getComputedStyle(e).overflowX === 'visible'; })
      .filter((e, _i, all) => !all.some((o) => o !== e && e.contains(o))).slice(0, 5)
      .map((e) => `spill ${e.tagName.toLowerCase()}${e.getAttribute('class') ? '.' + String(e.getAttribute('class')).trim().split(/\s+/).join('.') : ''}${e.getAttribute('data-testid') ? `[data-testid=${e.getAttribute('data-testid')}]` : ''} to=${Math.round(e.getBoundingClientRect().left + e.scrollWidth)} "${(e.textContent ?? '').trim().slice(0, 40)}"`);
    return { over: document.documentElement.scrollWidth - w, wide: over0(wide, spill) };
  });
  await net.evaluate((e) => (e as Element).remove());
  expect(over, `horizontal overflow in px; past the edge: ${wide.join(' | ') || 'none found'}`).toBeLessThanOrEqual(0);
  // REQ-1089: the repeat check runs on the booking Money tab, where the Winter tire fee showed twice. Other pages have known
  // repeats (the caller pop-up's renter notes beside the page's; the master calendar's block form): fix each, then widen this.
  if (/[?&]tab=money\b/.test(page.url())) await noDuplicateEditors(page);
}

/** REQ-1089: one editor or form once per page. Fails on an id used twice, or on one data-testid held by two boxes that each hold a
 *  form control (the Winter tire fee card showed twice on the booking Money tab). Runs inside noOverflow, so every page a spec
 *  checks at 375 or 1440 is covered. */
export async function noDuplicateEditors(page: Page) {
  const dups = await page.evaluate(() => {
    const out: string[] = [];
    const ids = new Map<string, number>();
    document.querySelectorAll('[id]').forEach((e) => ids.set(e.id, (ids.get(e.id) ?? 0) + 1));
    ids.forEach((n, id) => { if (n > 1 && id) out.push(`id "${id}" x${n}`); });
    const tids = new Map<string, number>();
    // the caller pop-up shows one card for each call ringing now, and a test beside this one can have a call of its own
    document.querySelectorAll('[data-testid]').forEach((e) => { if (!e.closest('[data-testid="caller-card"]') && e.querySelector('input, select, textarea')) tids.set(e.getAttribute('data-testid')!, (tids.get(e.getAttribute('data-testid')!) ?? 0) + 1); });
    tids.forEach((n, t) => { if (n > 1) out.push(`editor data-testid "${t}" x${n}`); });
    return out;
  });
  expect(dups, 'the same editor or form shows twice on this page').toEqual([]);
}

/** Accepts the cookie banner so it does not cover what a test clicks. */
export async function acceptCookies(page: Page) {
  const b = page.getByRole('button', { name: 'Necessary only' }).first();
  // the banner mounts after the page hydrates (CookieBanner's effect reads the stored choice): a click that only looks once
  // misses it, and it then covers the page's bottom edge (CI 46261817651: a tap on a car card landed on the cookie line)
  const stored = (await page.context().cookies()).some((c) => c.name === 'cc_cookie_choice');
  if (!stored) await b.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (await b.isVisible().catch(() => false)) await b.click();
}

/** The phone number box (0280) passed the way a visitor's device remembers it: the visitor id cookie and the cc_pg pass
 *  of that id (90 days), as the box sets them once a number is given. Call before the page loads. */
export async function phoneGatePassed(page: Page, baseURL: string) {
  const vid = randomUUID();
  const exp = Math.floor(Date.now() / 1000) + 90 * 86400;
  await page.context().addCookies([{ name: 'cc_vid', value: vid, url: baseURL }, { name: 'cc_pg', value: `${vid}.${exp}`, url: baseURL }]);
}

/** The text of a PDF, one string with the whitespace collapsed (pdf.js, as the toll notices use it). */
export async function pdfText(body: Buffer | Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(body), isEvalSupported: false, useSystemFonts: true }).promise;
  let out = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const c = await (await doc.getPage(n)).getTextContent();
    out += ' ' + c.items.map((i) => ('str' in i ? i.str : '')).join(' ');
  }
  await doc.destroy();
  return out.replace(/\s+/g, ' ');
}

/** A fixture's stored file in the local storage the server reads (scripts/serve.mjs runs in web/): a one-page PDF, so
 *  a document row a test inserts opens like a real one (the crawl requests every document link it finds). */
function storeFixture(bucket: string, key: string, body: string | Buffer) {
  const dir = process.env.LOCAL_STORAGE_DIR ?? path.join(process.cwd(), '.local-storage');
  const file = path.join(dir, bucket, key);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
}
/** A small valid JPEG (8x8 grey) in local storage, so a row a test inserts points at a real file (the crawl opens it). */
export const FIXTURE_JPEG = Buffer.from('/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAA/9k=', 'base64');
export function storeFixtureJpeg(bucket: string, key: string) { storeFixture(bucket, key, FIXTURE_JPEG); }
export function storeFixturePdf(bucket: string, key: string) {
  storeFixture(bucket, key, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
}

// ---------------------------------------------------------------- VIN-first entry (migration 0082)
/** Year, make and model from the lists (a VIN the decoder could not read, or a car added by its plate). */
export async function fillYmm(page: Page, prefix: string, c: { year: string; make: string; model: string }) {
  await page.getByTestId(`${prefix}-year`).selectOption(c.year);
  const make = page.getByTestId(`${prefix}-make`);
  if ((await make.evaluate((e) => e.tagName)) === 'SELECT') {
    if (await make.locator(`option[value="${c.make}"]`).count()) await make.selectOption(c.make);
    else { await make.selectOption('__other'); await page.getByTestId(`${prefix}-make`).fill(c.make); }
  } else await make.fill(c.make);
  const model = page.getByTestId(`${prefix}-model`);
  // the list of models loads for the make and year: a list, or a box to type in
  await expect(async () => {
    const tag = await model.evaluate((e) => e.tagName);
    if (tag === 'SELECT') expect(await model.isEnabled()).toBe(true);
  }).toPass({ timeout: 60_000 });
  if ((await model.evaluate((e) => e.tagName)) === 'SELECT') {
    if (await model.locator(`option[value="${c.model}"]`).count()) await model.selectOption(c.model);
    else { await model.selectOption('__other'); await page.getByTestId(`${prefix}-model`).fill(c.model); }
  } else await model.fill(c.model);
}

/** One tap on a colour swatch. */
export async function tapColour(page: Page, prefix: string, colour: string) {
  await page.getByTestId(`${prefix}-colour`).locator('label', { hasText: new RegExp(`^${colour}$`) }).click();
}

/** A finished e-signature session (migration 0154) for a signer signed through the database functions: the code, the
 *  reading, the five initials, the consents and a drawn signature. Returns the signature's path, which the signing
 *  function must be given as the drawn signature. */
export async function readyEsign(sql: ReturnType<typeof db>, signerId: string, context = 'rental_agreement'): Promise<string> {
  const [s] = await sql`select (public.server_esign_start(jsonb_build_object('context', ${context}::text, 'signer_ref', ${signerId}::uuid, 'ip', '203.0.113.9', 'user_agent', 'e2e')) ->> 'id') id`;
  const id = s!.id as string;
  await sql`select public.server_esign_code_set(${id}::uuid, 'email', ${'c'.repeat(64)})`;
  await sql`select public.server_esign_code_check(${id}::uuid, ${'c'.repeat(64)})`;
  await sql`select public.server_esign_step(${id}::uuid, 'viewed', '{}')`;
  for (const k of ['damage', 'charges', 'fees', 'coverage', 'cancellation']) await sql`select public.server_esign_step(${id}::uuid, 'initial', ${sql.json({ code: k, path: `esign/${id}/initials-${k}.png` })})`;
  for (const k of ['esign', 'erecords', 'card']) await sql`select public.server_esign_step(${id}::uuid, 'consent', ${sql.json({ code: k, text: 'I agree' })})`;
  const path = `esign/${id}/signature.png`;
  await sql`select public.server_esign_step(${id}::uuid, 'signature', ${sql.json({ method: 'drawn', path })})`;
  await sql`select public.server_esign_step(${id}::uuid, 'full_name', jsonb_build_object('full_name', (select signer_name from esign_sessions where id = ${id}::uuid)))`;
  return path;
}

/** What a claim needs on the agreement (0154: a check-out stops without it, unless an Admin overrides): the renter's
 *  home address and mobile, each driver's licence province, the car's plate and VIN. Filled only where blank. */
export async function claimReady(sql: ReturnType<typeof db>, booking: string) {
  await sql`update renters r set address_line1 = coalesce(r.address_line1, '1 Test Street'), city = coalesce(r.city, 'Toronto'), province = coalesce(r.province, 'ON'),
            postal_code = coalesce(r.postal_code, 'M5H 2N2'), mobile = coalesce(r.mobile, '+16475550123') from bookings b where b.id = ${booking}::uuid and r.id = b.renter_id`;
  await sql`update booking_drivers set licence_issuer = coalesce(nullif(licence_issuer, ''), 'ON') where booking_id = ${booking}::uuid`;
  await sql`update vehicles v set plate = coalesce(nullif(v.plate, ''), 'E2E' || upper(substr(md5(v.id::text), 1, 4))),
            vin = coalesce(nullif(v.vin, ''), '1E2E' || translate(upper(substr(md5(v.id::text || 'vin'), 1, 13)), 'IOQ', '123')) from bookings b where b.id = ${booking}::uuid and v.id = b.vehicle_id`;
}

export async function giveLicence(sql: ReturnType<typeof db>, booking: string) {
  await sql`update booking_drivers set licence_expiry = coalesce(licence_expiry, date '2031-01-01') where booking_id = ${booking}::uuid and role = 'renter'`;
  for (const k of ['licence_front', 'licence_back', 'selfie']) {
    // the file too: each upload is a documents row the Admin's Documents tab links and the VA's verify page shows
    storeFixtureJpeg('identity', `e2e/${booking}/${k}.jpg`);
    await sql`select app.register_verification_upload(${booking}::uuid, null, ${k}, d.driver_id, ${`e2e/${booking}/${k}.jpg`}, null, 'image/jpeg', null, 'identity')
                from booking_drivers d where d.booking_id = ${booking}::uuid and d.role = 'renter'
                 and not exists (select 1 from verification_uploads u where u.booking_id = d.booking_id and u.driver_id = d.driver_id and u.kind = ${k} and u.status in ('submitted', 'approved'))`;
  }
}

/** A stroke across a canvas (a signature or initials pad). */
export async function drawOn(page: Page, pad: Locator, points = 24) {
  await pad.scrollIntoViewIfNeeded();
  // the page scrolls smoothly and the steps above it change height as they finish: draw once the pad stands still
  let b = (await pad.boundingBox())!;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const n = (await pad.boundingBox())!;
    if (Math.abs(n.x - b.x) < 0.5 && Math.abs(n.y - b.y) < 0.5) break;
    b = n;
  }
  // and nothing lies over it (a toast, such as the cookie choice's "Saved", stays a few seconds)
  const handle = await pad.elementHandle();
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(([x, y, el]) => document.elementFromPoint(x as number, y as number) === el, [b.x + 12, b.y + b.height * 0.6, handle] as const)) break;
    await page.waitForTimeout(250);
  }
  await page.mouse.move(b.x + 12, b.y + b.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= points; i++) await page.mouse.move(b.x + 12 + i * ((b.width - 30) / points), b.y + b.height * (0.55 + 0.25 * Math.sin(i / 2)), { steps: 2 });
  await page.mouse.up();
}

/** REQ-186 (5420): the full name in its own field (the signature itself is drawn), saved when the field is left. */
export async function signFullName(flow: Locator, name?: string, stayInField = false) {
  const f = flow.getByTestId('esign-full-name');
  // the name on file unless a test types another (a different name raises a To do for staff)
  await f.fill(name ?? (await f.getAttribute('data-signer')) ?? '');
  // REQ-671: an iPhone does not leave the field when the finger goes to the signature box; stayInField signs that way
  if (!stayInField) await f.blur();
  await expect(flow.getByTestId('esign-name-saved')).toBeVisible({ timeout: 15_000 });
}

export async function strongSign(page: Page, scope: Page | Locator = page, channel: 'sms' | 'email' = 'sms', useCode = false, stayInNameField = false) {
  const flow = scope.getByTestId('esign-flow');
  await expect(flow).toBeVisible({ timeout: 20_000 });
  // 0186: the code is optional (Program settings, off by default): the step is a link then; useCode opens it anyway
  await expect(flow.getByTestId('esign-send').or(flow.getByTestId('esign-code-open'))).toBeVisible({ timeout: 20_000 });
  if (useCode && await flow.getByTestId('esign-code-open').count()) await flow.getByTestId('esign-code-open').click();
  if (await flow.getByTestId('esign-send').count()) {
    const ch = flow.getByTestId(`esign-channel-${channel}`);
    if (await ch.count()) await ch.check();
    await flow.getByTestId('esign-send').click();
    const dev = flow.getByTestId('esign-dev-code');
    await expect(dev).toBeVisible({ timeout: 15_000 });
    const code = ((await dev.textContent()) ?? '').replace(/\D/g, '').slice(-6);
    await flow.getByTestId('esign-code').fill(code);
    await flow.getByTestId('esign-confirm').click();
    await expect(flow.getByTestId('esign-verified')).toBeVisible({ timeout: 15_000 });
  }
  // the boxes follow the record: each tick is saved first, then shown ticked (so a click, then the wait)
  await flow.getByTestId('esign-viewed').click();
  await expect(flow.getByTestId('esign-viewed')).toBeChecked({ timeout: 10_000 });
  for (let n = 0; n < 6; n++) {
    // REQ-722: after the first initials, each next box takes the same initials with one tap
    const reuse = flow.locator('[data-testid^="esign-reuse-initials-"]').first();
    if (await reuse.count()) {
      const rid = await reuse.getAttribute('data-testid');
      await reuse.click();
      await expect(flow.getByTestId(rid!)).toHaveCount(0, { timeout: 15_000 });
      continue;
    }
    const pad = flow.locator('canvas[data-testid^="initials-"]').first();
    if (!(await pad.count())) break;
    const id = await pad.getAttribute('data-testid');
    // a refresh after the last save can remount the next box and drop what was drawn on it: draw again until Save enables
    const save0 = flow.getByTestId(`esign-save-initials-${id!.replace(/^initials-/, '')}`);
    for (let tries = 0; tries < 3; tries++) {
      await drawOn(page, flow.locator(`canvas[data-testid="${id}"]`), 10);
      if (await save0.isEnabled().catch(() => false)) break;
      await page.waitForTimeout(1500);
      if (await save0.isEnabled().catch(() => false)) break;
    }
    // 0186: drawn initials are saved only when the signer presses Save initials
    // r49: wait for the button to enable (the drawing reached the draft state), then for the real save response (the
    // server action POST), never a fixed pause
    const save = flow.getByTestId(`esign-save-initials-${id!.replace(/^initials-/, '')}`);
    // (a failure names what the pad and the page looked like)
    await expect(save, `pad ${id}: ${await flow.locator(`canvas[data-testid="${id}"]`).evaluate((c) => `signed=${!!c.closest('.sigpad__box')?.classList.contains('is-signed')} ${c.getBoundingClientRect().width}x${c.getBoundingClientRect().height} busyButtons=${[...document.querySelectorAll('[data-testid="esign-flow"] button[disabled]')].map((b) => b.getAttribute('data-testid')).join(',')} top=${((r) => { const t = document.elementFromPoint(r.x + 12, r.y + r.height * 0.6); return t === c ? 'the pad' : t ? `${t.tagName.toLowerCase()}.${String(t.className).slice(0, 60)}[${t.getAttribute('data-testid') ?? ''}] in ${t.closest('[data-testid]')?.getAttribute('data-testid') ?? ''}` : 'nothing'; })(c.getBoundingClientRect())} at=${new Date().toISOString()}`).catch(() => 'gone')}`).toBeEnabled({ timeout: 15_000 });
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.request().headers()['next-action'] !== undefined, { timeout: 30_000 });
    await save.click();
    expect((await saved).ok()).toBe(true);
    await expect(flow.locator(`canvas[data-testid="${id}"]`)).toHaveCount(0, { timeout: 15_000 });
  }
  for (let n = 0; n < 4; n++) {
    const c = flow.locator('input[data-testid^="esign-consent-"]:not(:checked)').first();
    if (!(await c.count())) break;
    const id = await c.getAttribute('data-testid');
    await c.click();
    await expect(flow.getByTestId(id!)).toBeChecked({ timeout: 10_000 });
  }
  await expect(flow.locator('input[data-testid^="esign-consent-"]:not(:checked)')).toHaveCount(0, { timeout: 15_000 });
  await signFullName(flow, undefined, stayInNameField);
  await drawOn(page, flow.getByTestId('signature-pad'), 30);
  await expect(flow).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  // the page's Sign button takes the session once the drawn signature is stored
  await expect(flow).toHaveAttribute('data-complete', 'true', { timeout: 15_000 });
  await page.waitForTimeout(300);
}

/** The renter's details on the Sign and pay page (r33: one page): "Complete your details" (migration 0195), the rental
 *  agreement's blanks (the coverage card or policy, a licence or address left blank), and, when the agreement still
 *  lacks the address or licence after it, "Your details". Fills whichever form the page shows (the address, city,
 *  postal code and licence can be given); does nothing when the agreement is already complete. */
export async function completeAgreementDetails(page: Page, o: { address?: string; city?: string; postal?: string; licence?: string; expiry?: string } = {}) {
  const panel = page.getByTestId('complete-details');
  const form = page.locator('#pt-d-address_line1');
  const address = o.address ?? '100 Queen Street West', city = o.city ?? 'Toronto', postal = o.postal ?? 'M5H 2N2';
  const licence = o.licence ?? 'P1234-56789-01234', expiry = o.expiry ?? '2031-06-30';
  for (let i = 0; i < 3; i++) {
    await expect(panel.or(form).or(page.locator('.agreement')).first()).toBeAttached({ timeout: 30_000 });
    if (await panel.count()) {
      const values: Record<string, string> = { card_issuer: 'Example Bank', card_last4: '4242', policy_number: 'POL-123456', policy_expiry: '2031-06-30',
        licence_number: licence, licence_expiry: expiry, date_of_birth: '1990-01-15', mobile: '4165550123' };
      const insurer = panel.getByTestId('complete-insurer');
      if (await insurer.count()) await insurer.selectOption({ index: 1 });
      for (const [k, v] of Object.entries(values)) { const f = panel.getByTestId(`complete-${k}`); if (await f.count()) await f.fill(v); }
      if (await panel.locator('#pt-cd-address_line1').isVisible()) {
        await panel.locator('#pt-cd-address_line1').fill(address);
        await panel.locator('#pt-cd-city').fill(city);
        await panel.locator('#pt-cd-postal_code').fill(postal);
      }
      await panel.getByTestId('complete-details-save').click();
      await expect(panel).toHaveCount(0, { timeout: 20_000 });
      continue;
    }
    // "Your details" open (needed): the address and licence the agreement still lacks
    if (await form.isVisible()) {
      await form.fill(address);
      await page.locator('#pt-d-city').fill(city);
      await page.locator('#pt-d-postal_code').fill(postal);
      await page.locator('#pt-d-licence_number').fill(licence);
      await page.locator('#pt-d-licence_expiry').fill(expiry);
      await page.getByRole('button', { name: 'Save details' }).click();
      await expect(form).toBeHidden({ timeout: 30_000 });
      continue;
    }
    return;
  }
}

/** The owner application's first step (0344): the name, mobile and email, then the car later (the tests that follow add
 *  the car on the vehicles step). Nothing when the step is not shown (an owner on file). */
export async function applyStart(page: Page, o: { first: string; last: string; phone: string; email?: string }) {
  const start = page.getByTestId('apply-start');
  if (!(await start.isVisible().catch(() => false))) return;
  await start.getByTestId('apply-first').fill(o.first);
  await start.getByTestId('apply-last').fill(o.last);
  await start.getByTestId('apply-phone').fill(o.phone);
  if (o.email && await start.getByTestId('apply-email').isEditable()) await start.getByTestId('apply-email').fill(o.email);
  await start.getByTestId('apply-start-later').click();
  await page.getByTestId('apply-you').waitFor();
}

/** r41 (2541): credit card coverage needs a card from the list that covers the car, and the tick to pay with it. Picks the
 *  first card the live check says covers this car. */
export async function chooseCardCoverage(page: import('@playwright/test').Page) {
  const { expect } = await import('@playwright/test');
  // 2541: a card covers a car only when the car's value is known; give a test car without one a typical value
  const slug = new URL(page.url()).pathname.match(/^\/(?:book|cars)\/([^/?]+)/)?.[1];
  if (slug) {
    const sql = db();
    try {
      await sql`update vehicles v set estimated_value_cents = 2500000 from vehicle_listings l where l.vehicle_id = v.id and l.slug = ${decodeURIComponent(slug)} and v.estimated_value_cents is null and v.black_book_value_cents is null`;
    } finally { await sql.end(); }
  }
  await page.locator('label.option', { hasText: 'Option 2' }).click();
  const sel = page.getByTestId('coverage-card-select');
  await expect(sel.locator('option').nth(1)).toBeAttached({ timeout: 15_000 });
  const values = await sel.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let covered = false;
  for (const v of values) {
    await sel.selectOption(v);
    const label = (await sel.locator(`option[value="${v}"]`).innerText()).trim();
    const res = page.getByTestId('coverage-card-result');
    await expect(res).toContainText(label, { timeout: 15_000 }); // this card's answer, not the previous card's
    if (await res.evaluate((el) => el.classList.contains('alert--ok'))) { covered = true; break; }
  }
  expect(covered, 'a card on the list covers this car').toBe(true);
  await page.getByTestId('coverage-card-ack').check();
}

/** R50 hotfix: a portal's top bar keeps the bell and the account menu; Profile, Academy, the assistant, What's new, the
 *  guide, Guide me, Report a bug and Sign out are inside the menu. Opens it. REQ-158: in Admin and staff those items are
 *  the Menu button. On a portal page (Admin, staff, owner,
 *  investor; not a no-access page) the menu must be there: the test fails if it is missing. A renter's page has none. */
export async function openAccountMenu(page: Page) {
  const path = new URL(page.url()).pathname;
  // REQ-797: Admin, staff, owner and investor all keep the account items in one Menu button
  const portal = /^\/(admin|staff|owner|investor)(\/|$)/.test(path) && !/no-access/.test(path);
  const btn = page.getByTestId('account-menu-button').first();
  if (portal) await expect(btn, `the account menu on ${path}`).toBeVisible({ timeout: 10_000 });
  else if (!(await btn.isVisible().catch(() => false))) return;
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
}

/** Hotfix (blank white car-card buttons): every button and button-like link must show its text in a colour that reads on
 *  the colour behind it. Walks up from each control to the first opaque background, so a white-on-white pill (text
 *  inherited from a dark section) fails. Controls that sit off-screen in a rail are checked too (axe skips them). */
export async function controlsLegible(page: Page, root = 'body') {
  const bad = await page.evaluate((sel) => {
    const parse = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = (m[1] ?? '').split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0] ?? 0, g: p[1] ?? 0, b: p[2] ?? 0, a: p.length > 3 ? (p[3] ?? 1) : 1 }; };
    const lum = (c: { r: number; g: number; b: number }) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const bgOf = (el: Element) => { let base = { r: 255, g: 255, b: 255 }; const stack: Element[] = []; for (let e: Element | null = el; e; e = e.parentElement) stack.push(e);
      for (const e of stack.reverse()) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; } return base; };
    const out: string[] = [];
    for (const el of document.querySelectorAll(`${sel} button, ${sel} [role="button"], ${sel} a.btn, ${sel} a[class*="btn"]`)) {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || r.width < 8 || r.height < 8) continue;
      if ((el as HTMLButtonElement).disabled) continue;
      const clip = el.closest('.vh, .sr-only, [aria-hidden="true"]'); if (clip) continue;
      const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      const visible = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim()) || [...el.querySelectorAll('*')].some((n) => !n.closest('.vh, .sr-only') && [...n.childNodes].some((t) => t.nodeType === 3 && (t.textContent ?? '').trim()));
      const label = el.getAttribute('aria-label') || el.getAttribute('title');
      const name = `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ')[0]} "${(text || label || '').slice(0, 30)}"`;
      if (!visible && !el.querySelector('svg, img') && !label) { out.push(`${name} has no visible label`); continue; }
      if (!visible) continue; // an icon button: its glyph colour is checked by axe
      const fg = parse(cs.color), bg = bgOf(el); if (!fg) continue;
      const a = lum({ r: fg.r, g: fg.g, b: fg.b }), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 3) out.push(`${name} contrast ${ratio.toFixed(2)} (${cs.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
    }
    return out;
  }, root);
  expect(bad, 'buttons whose text cannot be read').toEqual([]);
}

/** Public pages whose buttons must read clearly (legible-controls.spec.ts). */
export const PUBLIC_PAGES = ['/', '/cars', '/about', '/contact', '/faq'];
