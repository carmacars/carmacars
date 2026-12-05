import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createHmac, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { acceptCookies, db, noOverflow , chooseCardCoverage } from './helpers';
import { signQuo } from '../../src/features/phone/webhook';
import { SAMPLES } from '../../src/features/phone/samples';

// Text alerts (migration 0096) end to end, at 375 and 1440, with the SMS sender mocked (QUO_PROVIDER=fake: texts are
// recorded in the outbox and on the thread, never sent). A renter with a verified phone sees Both chosen by default on
// their profile and picks Text; then sends a booking request choosing Text: the request email is skipped, the text is
// queued with its link (and held until 5 am in the quiet hours), and the phone job sends it through the fake line. The
// phone sign-up offers Text first. A STOP and a START texted to the CarmaCars number (signed Quo deliveries) are each
// confirmed by one text, sent at once through the fake line. Every page is checked with axe, for overflow and the copy
// rules.
const PW = 'correct horse battery';
const COPY_RULES: Array<[RegExp, string]> = [[/[—–]/, 'long dash'], [/\bCarma[ -]+Cars\b|\bCarmacars\b|\bCARMACARS\b|\bcarmaCars\b|\bCarmaCar\b(?!s)/, 'brand misspelled']];
type Sql = ReturnType<typeof db>;
const SECRET = 'whsec_' + 'Y2FybWFjYXJzLWxvY2FsLXF1by13ZWJob29rLXNlY3JldA==';
type Delivery = { id: string; data: { resource: Record<string, unknown>; context: Record<string, unknown> } };
/** A text from a number to the CarmaCars line, as Quo delivers it (signed with the local webhook secret). */
async function textUs(page: Page, ours: string, from: string, text: string): Promise<number> {
  const body = JSON.parse(JSON.stringify(SAMPLES.messageReceived)) as Delivery;
  body.id = `EV${randomUUID()}`;
  for (const k of ['createdAt', 'updatedAt']) if (k in body.data.resource) body.data.resource[k] = new Date().toISOString();
  body.data.resource.id = `AC${tag()}`; body.data.resource.text = text;
  body.data.context.senderIdentifier = from; body.data.context.recipientIdentifiers = [ours];
  const raw = JSON.stringify(body);
  return (await page.request.post('/api/webhooks/quo', { data: raw, headers: { 'content-type': 'application/json', ...(await signQuo(raw, SECRET, `msg_${randomUUID()}`)) } })).status();
}

async function check(page: Page, where: string) {
  await noOverflow(page);
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
  const text = (await page.locator('body').innerText()).replace(/[\w.+-]+@[\w.-]*carmacars\.ca|https?:\/\/\S+|\bcarmacars\.ca\b/gi, ' ');
  for (const [re, what] of COPY_RULES) expect(text.match(re)?.[0], `${where}: ${what}`).toBeUndefined();
}
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => randomBytes(3).toString('hex');
const isPhone = () => test.info().project.name.includes('phone') || (test.info().project.use.viewport?.width ?? 1440) < 600;
function jobToken() {
  let key = 'local-only-link-signing-key-not-for-production';
  try {
    const env = readFileSync(path.join(process.cwd(), '.env.local'), 'utf8');
    key = (/^LINK_SIGNING_KEY=(.*)$/m.exec(env)?.[1] ?? /^LOCAL_AUTH_SECRET=(.*)$/m.exec(env)?.[1] ?? key).replace(/\s+#.*$/, '').trim();
  } catch { /* the default local key */ }
  return createHmac('sha256', key).update('carmacars-listing-worker-v1').digest('hex');
}

/** A renter account with a password and a phone verified with a code (a Canadian mobile of this test's own). */
async function mkRenter(sql: Sql) {
  const id = randomUUID(); const t = tag(); const email = `ta.${Date.now()}.${t}@example.test`;
  const phone = `+1647${String(2000000 + Math.floor(Math.random() * 7999999)).slice(0, 7)}`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`select public.register_account(${id}, ${email}, ${`Tara Text ${t}`}, null)`;
  await sql`update users set phone = ${phone}, phone_verified_at = now(), email_verified_at = now() where id = ${id}`;
  return { id, email, phone };
}
async function signIn(page: Page, email: string) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  const useEmail = page.getByTestId('use-email');
  if (await useEmail.isVisible().catch(() => false)) await useEmail.click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 20_000 });
}
function futureRange(offsetDays: number) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + offsetDays);
  const from = d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + 2);
  return { from, to: d.toISOString().slice(0, 10) };
}
async function freeWindow(sql: Sql, slug: string) {
  for (let off = 90 + Math.floor(Math.random() * 30); off < 300; off += 5) {
    const r = futureRange(off);
    const [b] = await sql`select count(*)::int n from bookings b join vehicle_listings l using (vehicle_id) where l.slug = ${slug} and b.status not in ('expired', 'cancelled', 'declined')
      and tstzrange(b.pickup_at - interval '1 day', b.return_at + interval '1 day') && tstzrange(${r.from}::date::timestamptz, ${r.to}::date::timestamptz + interval '1 day')`;
    if (b!.n === 0) return r;
  }
  throw new Error('no free window');
}

test.describe.configure({ mode: 'serial' });

test('profile: How should we reach you? Both by default with a verified phone; Text saved', async ({ page }) => {
  const sql = db();
  try {
    const r = await mkRenter(sql);
    await signIn(page, r.email);
    await page.goto('/account/profile', { waitUntil: 'networkidle' });
    const card = page.getByTestId('notify-channel');
    await expect(card.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await expect(card.getByRole('group', { name: 'How should we reach you?' })).toBeVisible();
    await expect(page.getByTestId('channel-both')).toBeChecked();
    await expect(page.getByTestId('notify-now')).toHaveText('We text and email you.');
    await check(page, 'profile');
    await card.locator('label.option', { hasText: 'Text' }).first().click();
    await expect(page.getByTestId('notify-msg')).toContainText('Saved. We text you.');
    await expect(page.getByTestId('channel-text')).toBeChecked();
    await expect.poll(async () => (await sql`select notify_channel from users where id = ${r.id}`)[0]!.notify_channel).toBe('text');
    // the choice survives a reload; the quiet hours and STOP are explained
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('channel-text')).toBeChecked();
    await expect(card).toContainText('No texts from 1 am to 5 am unless it is urgent'); // 1871: the renters' quiet hours
    await expect(card).toContainText('Reply STOP to any text to stop them.');
    // STOP texted from that number: one confirmation, sent at once (Quo sends none), even in the quiet hours; the
    // profile says texts are off and how to turn them back on
    const ours = (await sql<Array<{ n: string }>>`select app.phone_our_number() as n`)[0]!.n;
    const confirmations = () => sql<Array<{ sms_kind: string; status: string; body: string }>>`
      select sms_kind, status, body from phone_outbox where to_number = ${r.phone} and kind = 'opt_confirm' order by created_at`;
    expect(await textUs(page, ours, r.phone, 'STOP')).toBe(200);
    expect(await confirmations()).toEqual([{ sms_kind: 'opt_stop', status: 'sent', body: 'CarmaCars: you\'re unsubscribed and won\'t get more texts. Reply START to resubscribe.' }]);
    expect(await textUs(page, ours, r.phone, 'Stop')).toBe(200);
    expect((await confirmations()).length, 'a second STOP is not confirmed again').toBe(1);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('notify-why')).toContainText('You replied STOP, so texts are off. Text START to');
    await expect(page.getByTestId('notify-now')).toHaveText('We email you.');
    await check(page, 'profile after STOP');
    expect(await textUs(page, ours, r.phone, 'START')).toBe(200);
    expect((await confirmations()).map((c) => [c.sms_kind, c.status, c.body])).toEqual([
      ['opt_stop', 'sent', 'CarmaCars: you\'re unsubscribed and won\'t get more texts. Reply START to resubscribe.'],
      ['opt_start', 'sent', 'CarmaCars: texts are back on. Reply STOP to opt out.']]);
    const log = await sql`select action, source, confirm_id is not null as confirmed from sms_opt_out_log where number = ${r.phone} order by id`;
    expect(log).toEqual([{ action: 'stop', source: 'stop', confirmed: true }, { action: 'start', source: 'start', confirmed: true }]);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('notify-now')).toContainText('We text you.');
  } finally { await sql.end(); }
});

test('a booking request with Text: the email is skipped, the text is queued with its link and sent by the (mocked) line', async ({ page }) => {
  test.setTimeout(180_000); // the event pass below may take up to 90 seconds in a full run
  const sql = db();
  try {
    await sql`delete from app.rate_limit_hits`;
    // r50 (5042): email is production-ready, so a type goes by email only unless the Admin sets it to Both (2971). This test
    // is about the text path, so renter_request_received is set to Both. An upsert, never deleted: the desktop and the
    // phone project run this file at the same time, and no other spec reads this type's channel.
    await sql`insert into message_channel_policy (code, channel) values ('renter_request_received', 'both')
              on conflict (code) do update set channel = 'both', updated_at = now()`;
    const r = await mkRenter(sql);
    const slug = isPhone() ? 'honda-civic' : 'toyota-camry';
    const range = await freeWindow(sql, slug);
    await signIn(page, r.email);
    await page.goto(`/book/${slug}?from=${range.from}&to=${range.to}&tf=10:00&tt=10:00`, { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Request to book');
    await page.getByRole('button', { name: 'Continue to driver details' }).click();
    await expect(page.getByRole('heading', { name: 'The driver' })).toBeVisible();
    await page.locator('#rq-first').fill('Tara');
    await page.locator('#rq-last').fill('Text');
    await expect(page.locator('#rq-email')).toHaveValue(r.email);
    await page.locator('#rq-dobm').selectOption('4');
    await page.locator('#rq-dobd').fill('9');
    await page.locator('#rq-doby').fill('1990');
    // signed in with a verified phone: Both is chosen; pick Text
    await expect(page.getByTestId('rq-channel-both')).toBeChecked();
    await page.getByTestId('rq-channel').locator('label.option', { hasText: 'Text' }).first().click();
    await expect(page.getByTestId('rq-channel-text')).toBeChecked();
    await expect(page.getByTestId('rq-channel')).toContainText('We text');
    await check(page, 'request, the driver');
    await page.getByRole('button', { name: 'Continue to licence' }).click();
    await page.locator('label', { hasText: 'Ontario G2' }).click();
    await chooseCardCoverage(page);
    await page.getByRole('button', { name: 'Continue to add-ons' }).click();
    await expect(page.getByRole('heading', { name: 'Add-ons' })).toBeVisible();
    await page.getByRole('button', { name: 'Review request' }).click();
    await expect(page.locator('.req__review')).toContainText('Messages');
    await expect(page.locator('.req__review')).toContainText('Text');
    await page.locator('input[name="agree"]').check();
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.waitForURL(/\/book\/sent\//, { timeout: 30_000 });
    const number = decodeURIComponent(page.url().split('/').pop()!);

    // the choice is on the account and the renter record
    const [who] = await sql`select u.notify_channel as u, r.notify_channel as r from bookings b join renters r on r.id = b.renter_id join users u on u.id = r.user_id where b.booking_number = ${number}`;
    expect(who).toEqual({ u: 'text', r: 'text' });
    // the notification layer: the request email is skipped for the text
    await expect.poll(async () => {
      await sql`select app.process_events(1000)`;
      return (await sql`select n.status, n.status_reason, n.channel from notification_outbox n join bookings b on b.id = n.booking_id where b.booking_number = ${number} and n.code = 'renter_request_received'`)[0] ?? null;
      // one pass works through every queued event of the run (r27: each staff alert goes to every Admin the tests made), so a
      // pass can take longer than the 15 seconds this used to allow
    }, { timeout: 90_000 }).toEqual({ status: 'skipped', status_reason: 'Sent by text (the person chose text)', channel: 'text' });
    // the default under the policy: a type with no row (here a booking confirmation) is email only, even for a person who chose text
    const [rr] = await sql<Array<{ id: string; bid: string }>>`select r.id, b.id as bid from bookings b join renters r on r.id = b.renter_id where b.booking_number = ${number}`;
    expect((await sql`select app.channel_policy_for('renter_booking_confirmed') as c`)[0]!.c).toBe('email');
    const [put] = await sql<Array<{ id: string }>>`
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, booking_id, renter_id, payload, dedupe_key, status)
      values ('renter_booking_confirmed', 'transactional', 1, 'renter', ${r.email}, 'Tara Text', ${rr!.bid}, ${rr!.id}, jsonb_build_object('booking_id', ${rr!.bid}::text), ${'ta-email-only:' + number}, 'queued')
      returning id`;
    const [mail] = await sql<Array<{ channel: string; sms: boolean; texts: number }>>`
      select n.channel, n.sms_planned as sms, (select count(*)::int from phone_outbox o where o.notification_id = n.id) as texts from notification_outbox n where n.id = ${put!.id}`;
    expect(mail).toEqual({ channel: 'email', sms: false, texts: 0 });
    // a test row only (its payload is not a real confirmation): removed so the email render check never meets it
    await sql`delete from notification_outbox where id = ${put!.id}`;
    const [sms] = await sql<Array<{ id: string; status: string; to_number: string; body: string; waits: boolean; quiet: boolean }>>`
      select o.id, o.status, o.to_number, o.body,
             o.send_after > o.created_at + make_interval(mins => coalesce((app.settings()).notify_merge_window_minutes, 2)) + interval '1 second' as waits,
             -- the quiet hours hold it only past the merge window: queued at 4:59 (quiet ends at 5:00) it goes at 5:01 either way
             app.sms_quiet_end(o.created_at) > o.created_at + make_interval(mins => coalesce((app.settings()).notify_merge_window_minutes, 2)) + interval '1 second' as quiet
        from phone_outbox o join bookings b on b.id = o.booking_id where b.booking_number = ${number} and o.kind = 'notify' and o.sms_kind = 'renter_request_received'`;
    // queued; or already claimed by the phone job of the other width's run (both widths run at once)
    expect(['queued', 'sending', 'sent']).toContain(sms!.status);
    expect(sms!.to_number).toBe(r.phone);
    expect(sms!.body).toContain(`we have your request ${number}`);
    expect(sms!.body).toMatch(new RegExp(`/account/bookings/${number}/request( Reply STOP to opt out\\.)?$`));
    // the STOP line is on the first text to the number only: since REQ-691 (5650) that is the first-touch "request_welcome" text
    // (kind booking) sent with the request, then this notify text, then any later one
    const stops = await sql`select body like '%Reply STOP to opt out.' as stop from phone_outbox where to_number = ${r.phone} and kind in ('booking', 'notify') order by created_at`;
    expect(stops.map((x) => x.stop)).toEqual(stops.map((_, i) => i === 0));
    expect(sms!.body).not.toMatch(/[—–]/);
    // r35 (0900): a text is held for the merge window (2 minutes) in any case; past it only the quiet hours hold it
    expect(sms!.waits, 'a text queued in the quiet hours waits for 5 am, otherwise it goes now').toBe(sms!.quiet);
    // the quiet hours end (or have): the phone job sends it through the fake line
    await sql`update phone_outbox set send_after = now() - interval '1 second' where id = ${sms!.id}`;
    const job = await page.request.post('/api/jobs/phone', { headers: { authorization: `Bearer ${jobToken()}` } });
    expect(job.status()).toBe(200);
    await expect.poll(async () => (await sql`select status from phone_outbox where id = ${sms!.id}`)[0]!.status, { timeout: 15_000 }).toBe('sent');
    const [act] = await sql`select direction, sms_kind, body from phone_activity where outbox_id = ${sms!.id}`;
    expect(act).toMatchObject({ direction: 'out', sms_kind: 'renter_request_received' });
    // the booking page the text links to
    await page.goto(`/account/bookings/${encodeURIComponent(number)}/request`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page, 'the request page');
  } finally { await sql.end(); }
});

test('phone sign-up offers Text first; an Admin sees and changes a renter\'s channel', async ({ page, browser }) => {
  const sql = db();
  try {
    await page.goto('/create-account', { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await page.getByRole('button', { name: /Sign up with my phone number instead/ }).click();
    await expect(page.getByTestId('signup-channel-text')).toBeChecked();
    await expect(page.getByTestId('signup-channel')).toContainText('Reply STOP to any text to stop them.');
    await check(page, 'phone sign-up');

    // the Admin side: People > Renters > the renter, How we reach them
    const r = await mkRenter(sql);
    await sql`insert into renters (user_id, legal_name, email, mobile) select ${r.id}, 'Tara Text', ${r.email}, ${r.phone} where not exists (select 1 from renters where user_id = ${r.id})`;
    const [rec] = await sql`select id from renters where user_id = ${r.id}`;
    const aid = randomUUID(); const aemail = `ta.admin.${Date.now()}.${tag()}@example.test`;
    await sql`insert into local_auth.users (id, email, password_hash) values (${aid}, ${aemail}, ${hash(PW)})`;
    await sql`insert into users (id, email, full_name) values (${aid}, ${aemail}, 'Ada Admin')`;
    await sql`insert into user_roles (user_id, role) values (${aid}, 'admin')`;
    const ctx = await browser.newContext({ viewport: isPhone() ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: isPhone(), baseURL: test.info().project.use.baseURL });
    const a = await ctx.newPage();
    await signIn(a, aemail);
    await a.goto(`/admin/renters/${rec!.id}`, { waitUntil: 'networkidle' });
    const card = a.getByTestId('reach-card');
    await expect(card).toContainText('Not chosen (default Both)');
    await expect(a.getByTestId('reach-now')).toHaveText('Both');
    await check(a, 'admin renter');
    await a.getByTestId('reach-change').click();
    await a.getByRole('dialog').locator('select').selectOption('email');
    await a.getByTestId('reach-change-submit').click();
    await expect(a.getByTestId('reach-now')).toHaveText('Email');
    expect((await sql`select notify_channel from users where id = ${r.id}`)[0]!.notify_channel).toBe('email');
    expect((await sql`select count(*)::int n from audit_log where action = 'notify_channel_set' and actor_user_id = ${aid}`)[0]!.n).toBe(1);
    // Settings > Text alerts and Site health
    await a.goto('/admin/settings/text-alerts', { waitUntil: 'networkidle' });
    await expect(a.getByTestId('sms-templates')).toContainText('Booking received');
    await expect(a.getByTestId('sms-templates')).toContainText('one for every customer email');
    await expect(a.getByTestId('sms-templates')).toContainText('Additional driver: accept');
    // 0430: the messages of a booking's start and end, each with its switch, all on, and their texts
    await expect(a.getByTestId('sms-moments')).toContainText('Booking start and end');
    await expect(a.getByTestId('sms-moments').getByLabel('Return soon: remind the renter shortly before the return, with the Extend link')).toBeChecked();
    await expect(a.getByTestId('sms-moments').getByLabel('Not back: alert the field staff and the Admins (app, phone, text)')).toBeChecked();
    await expect(a.getByTestId('sms-templates')).toContainText('Return in about 3 hours');
    await expect(a.getByTestId('sms-templates')).toContainText('Pickup in about 2 hours');
    await check(a, 'settings text alerts');
    await a.goto('/admin', { waitUntil: 'networkidle' });
    await expect(a.getByTestId('sms-volume')).toContainText('Texts today');
    await ctx.close();
  } finally { await sql.end(); }
});
