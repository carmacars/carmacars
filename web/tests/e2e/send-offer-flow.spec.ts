import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';

// Release 24, Send an offer as one flow (migration 0250): the rate card is folded away until asked for, the price summary
// is in view (sticky on a desktop, a bottom sheet on a phone), and the choices drive the charges: a delivery fee set by
// hand is shown as "Set by hand" and goes when the delivery goes, with nothing to remove in a second place. Both widths,
// no horizontal overflow.
const PW = 'correct horse battery';
const tag = () => randomBytes(3).toString('hex');
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const isPhone = () => (test.info().project.use.viewport?.width ?? 1440) < 600;

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
}

test('send an offer: one flow, the rate card folded, a delivery fee goes with the delivery', async ({ page }) => {
  test.setTimeout(180_000);
  const sql = db();
  const id = randomUUID(); const email = `admin.flow.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Ada Flow ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  const vin = `5XYKF${randomBytes(6).toString('hex').toUpperCase()}`.slice(0, 17).padEnd(17, '3').replace(/[IOQ]/g, 'A');
  const [r] = await sql`select app.vehicle_add(${id}, ${sql.json({ supply_type: 'company', vin, plate: `FL${randomBytes(2).toString('hex').toUpperCase()}`, year: 2024, make: 'Kia', model: 'K5',
    rates: { daily: 10000, weekend: 10000, weekly: 70000, monthly: 300000, deposit: 30000 } })}) as v`;
  const car = (r!.v as { vehicle_id: string }).vehicle_id;
  await sql.end();

  await signIn(page, email);
  await page.goto(`/admin/offers/new?car=${car}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('offer-composer')).toBeVisible();
  // one checklist above Send says what is missing; Send pressed, each missing field says it beside the field
  await expect(page.getByTestId('oc-ready')).toContainText('Missing: renter');
  await page.getByTestId('oc-add-customer').click();
  await expect(page.getByTestId('oc-full_name')).toBeVisible();
  await page.getByTestId('oc-send').click();
  await expect(page.getByTestId('oc-need-full_name')).toHaveText('Type the full legal name.');
  await page.getByTestId('oc-full_name').fill('Flo Flow');
  await page.getByTestId('oc-mobile').fill(`416555${String(Date.now()).slice(-4)}`);
  await page.getByTestId('oc-email').fill(`flo.${tag()}@example.test`);
  await page.getByTestId('oc-date_of_birth').fill('1988-04-05');
  await expect(page.getByTestId('oc-total')).toBeVisible({ timeout: 15_000 });
  const plain = (await page.getByTestId('oc-total').innerText()).trim();
  await expect(page.getByTestId('oc-ready')).toHaveText('Ready to send');
  await expect(page.getByTestId('oc-send')).toHaveText('Send the offer to Flo');
  // another price and the fees are under More options, closed while nothing in them is used
  await expect(page.getByTestId('oc-price-more')).not.toHaveAttribute('open', /.*/);
  await expect(page.getByTestId('oc-price-now')).toContainText('Rate sheet price');

  // the rate card is folded until asked for
  const card = page.getByTestId('oc-rate-card');
  await expect(card).not.toHaveAttribute('open', /.*/);
  await expect(card.getByText('Daily rate')).toBeHidden();
  await card.locator(':scope > summary').click();
  await expect(card.getByText('Daily rate')).toBeVisible();

  // a delivery: its fee is a line, automatic; set by hand, it says so
  await page.getByTestId('oc-pickup_kind').selectOption('delivery');
  await page.getByTestId('oc-pickup_address').fill('1 Test Street, Toronto');
  await page.keyboard.press('Escape');
  await page.getByTestId('oc-pickup_km').fill('15');
  await expect(page.getByTestId('oc-charge-delivery')).toContainText('Automatic', { timeout: 15_000 });
  await page.getByTestId('oc-price-more').locator(':scope > summary').click();
  await page.getByTestId('oc-fee-delivery').fill('90');
  await expect(page.getByTestId('oc-charge-delivery')).toContainText('Set by hand', { timeout: 15_000 });
  await expect(page.getByTestId('oc-feenote-delivery')).toContainText('$90.00');
  // the summary in plain words
  await expect(page.getByTestId('oc-line-delivery')).toContainText('Delivery to 1 Test Street');
  await expect(page.getByTestId('oc-total')).not.toHaveText(plain);
  await noOverflow(page);

  // the delivery taken off in one place: its fee is gone everywhere, and the total is the one without it
  await page.getByTestId('oc-pickup_kind').selectOption('our_location');
  await expect(page.getByTestId('oc-total')).toHaveText(plain, { timeout: 15_000 });
  await expect(page.getByTestId('oc-total')).toHaveAttribute('data-fresh', 'yes');
  await expect(page.getByTestId('oc-charge-delivery')).toHaveCount(0);
  await expect(page.getByTestId('oc-line-delivery')).toHaveCount(0);
  await expect(page.getByTestId('oc-feenote-delivery')).toHaveCount(0);
  // chosen again: the automatic amount, not the one typed before
  await page.getByTestId('oc-pickup_kind').selectOption('delivery');
  await page.getByTestId('oc-pickup_address').fill('1 Test Street, Toronto');
  await page.keyboard.press('Escape');
  await page.getByTestId('oc-pickup_km').fill('15');
  await expect(page.getByTestId('oc-charge-delivery')).toContainText('Automatic', { timeout: 15_000 });

  // the summary: in the side column on a desktop, a bottom sheet with the total on a phone
  if (isPhone()) {
    await expect(page.getByTestId('oc-sheet-toggle')).toBeVisible();
    await page.getByTestId('oc-sheet-toggle').click();
    await expect(page.getByTestId('oc-line-delivery')).toBeVisible();
  } else {
    await expect(page.getByTestId('oc-sheet-toggle')).toBeHidden();
    await expect(page.getByTestId('oc-line-delivery')).toBeVisible();
  }
  await noOverflow(page);
});

// REQ-296 (second pass, Dec 19): Reopen offer on an expired request whose pickup has passed asks for a new pickup; the calendar
// opens inside that dialog, in front of it (never behind it, "I can't reopen it because the calendar shows up behind the pop-up").
test('reopen offer: the calendar opens in front of the dialog and a new pickup can be chosen', async ({ page }) => {
  test.setTimeout(180_000);
  const sql = db();
  const id = randomUUID(); const email = `admin.reopen.${Date.now()}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Ada Reopen ${tag()}`})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  const rid = randomUUID(); const remail = `rita.reopen.${tag()}@example.test`;
  await sql`insert into renters (id, user_id, legal_name, date_of_birth, mobile, email, identity_status) values (${rid}, null, 'Rita Reopen', date '1990-05-05', '647-555-0199', ${remail}, 'verified')`;
  const vin = `5XYKF${randomBytes(6).toString('hex').toUpperCase()}`.slice(0, 17).padEnd(17, '3').replace(/[IOQ]/g, 'A');
  const [r] = await sql`select app.vehicle_add(${id}, ${sql.json({ supply_type: 'company', vin, plate: `RO${randomBytes(2).toString('hex').toUpperCase()}`, year: 2024, make: 'Kia', model: 'K5',
    rates: { daily: 10000, weekend: 10000, weekly: 70000, monthly: 300000, deposit: 30000 } })}) as v`;
  const car = (r!.v as { vehicle_id: string }).vehicle_id;
  const [b] = await sql`select app.request_booking(${rid}, ${car}, now() + interval '30 days', now() + interval '33 days', 'standard', null, 'phone', ${id}, null, null, 'collected', 'returned', null, null) as id`;
  const booking = b!.id as string;
  await sql`select app.send_offer(${booking}, ${id}, 'Offer', now() + interval '1 hour')`;
  await sql`select app.expire_offers(now() + interval '2 hours')`;
  await sql`update bookings set pickup_at = now() - interval '1 day', return_at = now() + interval '2 days' where id = ${booking}`;
  const [num] = await sql`select booking_number from bookings where id = ${booking}`;
  await sql.end();

  await signIn(page, email);
  await page.goto(`/admin/bookings/${num!.booking_number}`, { waitUntil: 'networkidle' });
  // Reopen offer sits in the folded More actions
  await page.locator('details:has([data-testid=reopen-offer]) > summary').first().click();
  await page.getByTestId('reopen-offer').click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Open calendar' }).first().click();
  const pop = dlg.locator('.dp__pop:not([hidden])');
  await expect(pop).toBeVisible();
  // the topmost element at the middle of the calendar belongs to the calendar, not to the dialog under it
  // (asked until it is so: the calendar moves to its place while the dialog settles)
  await expect.poll(() => pop.evaluate((el) => { const b = el.getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 80)); return !!t && el.contains(t); }),
    { message: 'the calendar is in front of the dialog', timeout: 5_000 }).toBe(true);
  await noOverflow(page);
});
