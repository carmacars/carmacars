import { expect, test, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, noOverflow } from './helpers';
import { signQuo } from '../../src/features/phone/webhook';
import { SAMPLES } from '../../src/features/phone/samples';

// R50 hotfix 2: the call screen (VoiceDock). Twilio is mocked in the page: the token, the call's start on our server and the
// Voice SDK itself (a fake Device whose call connects, mutes and disconnects like the real one). An Admin opens the keypad,
// dials a number, the call connects (name, number, timer), Mute and Hold toggle, End ends it; End also works while the call
// is still starting (the owner: "no way to hang up once a call starts"), and pagehide (a phone switching apps) leaves a
// connected call on. 5092: the
// contacts tab calls a person by their record.
const PW = 'correct horse battery';
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

const FAKE_SDK = `
window.__voice = { connects: 0, disconnects: 0, digits: '', muted: false };
class FakeCall {
  constructor() { this.h = {}; this.m = false; }
  on(e, f) { (this.h[e] ||= []).push(f); }
  emit(e, ...a) { for (const f of this.h[e] || []) f(...a); }
  accept() { this.emit('accept'); }
  reject() { this.emit('reject'); }
  disconnect() { window.__voice.disconnects++; this.emit('disconnect'); }
  mute(m) { this.m = m; window.__voice.muted = m; this.emit('mute', m); }
  isMuted() { return this.m; }
  sendDigits(d) { window.__voice.digits += d; }
  getRemoteStream() { return undefined; }
}
class FakeDevice {
  constructor(token) { this.token = token; this.h = {}; this.audio = { availableInputDevices: new Map([['mic1', { deviceId: 'mic1', label: 'Desk microphone', kind: 'audioinput' }]]),
    availableOutputDevices: new Map(), isOutputSelectionSupported: false, inputDevice: null, setInputDevice: async () => {} }; }
  on(e, f) { (this.h[e] ||= []).push(f); }
  async register() {}
  async unregister() {}
  destroy() {}
  updateToken() {}
  async connect() {
    window.__voice.connects++;
    if (window.__voiceSlow) await new Promise((r) => setTimeout(r, 1500));
    const c = new FakeCall();
    if (!window.__voiceSlow) setTimeout(() => c.emit('accept'), 150);
    return c;
  }
}
window.Twilio = { Device: FakeDevice };
`;

// 5092: a contact as Sales sees it: the number masked, the lead to call it by
const MASKED = '(416) \u2022\u2022\u2022-\u2022\u202281';
const LEAD = randomUUID();
async function mockTwilio(page: Page) {
  const calls: Array<Record<string, unknown>> = [];
  const searches: string[] = [];
  await page.route('**/vendor/twilio-voice-sdk-*/twilio.min.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_SDK }));
  await page.route('**/api/staff/phone?what=voice_token', (r) => r.fulfill({ json: { ok: true, token: 'fake-token', ring: false, ttl: 3600 } }));
  await page.route(/\/api\/staff\/phone\?what=voice_contacts/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    searches.push(q);
    return r.fulfill({ json: q === 'nobody' ? [] : [{ name: 'Lee Lead', number: MASKED, shown: MASKED, lead: LEAD, renter: null }] });
  });
  await page.route('**/api/staff/phone', async (r) => {
    const b = r.request().postDataJSON() as { action?: string } | null;
    if (b?.action === 'phone_call') { calls.push(b); return r.fulfill({ json: { ok: true, id: randomUUID(), t: 'fake-call-token', who: 'Dana Driver' } }); }
    if (b?.action === 'voice_presence') return r.fulfill({ json: { ok: true } });
    return r.continue();
  });
  return { calls, searches };
}

// REQ-638: on a phone a call starts as a bar (the portal stays usable); the test opens the full call screen to drive it
async function openCallScreen(page: Page) {
  const bar = page.getByTestId('voice-bar');
  await page.getByTestId('voice-dock').or(bar).first().waitFor();
  if (await bar.isVisible()) await page.getByTestId('voice-expand').click();
}

// the round Phone button. On a phone it gives way to an open caller card (REQ-1324), and an Admin also gets the cards of calls
// other tests made minutes before (phone.spec.ts), so those are closed first, as a person would
async function phoneButton(page: Page) {
  const button = page.getByTestId('voice-launch');
  await expect(async () => {
    const close = page.getByTestId('caller-close');
    while (await close.count()) await close.first().click({ timeout: 1000 });
    await expect(button).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  return button;
}

// REQ-1178 and REQ-1192 run the same under Chromium and WebKit: a headless engine cannot show the computer's notification or
// (WebKit on Linux) start its sound, so the page's Notification and the sound's notes are recorded instead.
async function recordAlerts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __notes: string[]; __tones: number; Notification: unknown; AudioContext?: typeof AudioContext };
    w.__notes = []; w.__tones = 0;
    class N { static permission = 'granted'; static requestPermission = async () => 'granted'; onclick = null; constructor(t: string) { w.__notes.push(t); } close() {} }
    Object.defineProperty(window, 'Notification', { value: N, configurable: true, writable: true });
    // the alerts invitation never shows to a test browser
    Object.defineProperty(navigator, 'webdriver', { get: () => true, configurable: true });
    if (w.AudioContext) {
      const make = w.AudioContext.prototype.createOscillator;
      w.AudioContext.prototype.createOscillator = function (this: AudioContext) { w.__tones++; return make.call(this); };
      Object.defineProperty(w.AudioContext.prototype, 'state', { get: () => 'running', configurable: true });
    }
  });
}
const recorded = (page: Page) => page.evaluate(() => { const w = window as unknown as { __notes: string[]; __tones: number }; return { notes: [...w.__notes], tones: w.__tones }; });

/** Every button of the phone, the caller panel's own two and its chips: what lies on its centre is the button itself. */
async function callButtonsFree(page: Page, when: string) {
  await expect.poll(() => page.evaluate(() => {
    const all = [...document.querySelectorAll('.vc button, .vc-bar button, .cpop-card:first-of-type .cpop-tool, .cpop-chip')].filter((b) => b.getBoundingClientRect().width > 0);
    if (!document.querySelector('[data-testid="voice-hangup"], [data-testid="voice-bar-end"]')) return ['no End button'];
    return all.flatMap((b) => {
      const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return t && b.contains(t) ? [] : [`${b.getAttribute('data-testid') ?? b.className} under ${t?.closest('[data-testid]')?.getAttribute('data-testid') ?? t?.className ?? 'nothing: off the screen'}`];
    });
  }), { message: `call buttons covered: ${when}`, timeout: 5000 }).toEqual([]);
}
/** One fast move, as a flick: the panel must not leave the screen. */
async function drag(page: Page, handle: string, x: number, y: number) {
  // the guide follows its step while a page opens: a press where it stood a moment ago lands on the page and minimizes the notes
  let b = (await page.locator(handle).first().boundingBox())!;
  await expect.poll(async () => { const was = b; await page.waitForTimeout(250); b = (await page.locator(handle).first().boundingBox())!; return b.x === was.x && b.y === was.y; }, { message: `${handle} stands still` }).toBe(true);
  await page.mouse.move(b.x + 40, b.y + 6);
  await page.mouse.down();
  await page.mouse.move(x, y);
  await page.mouse.up();
}
async function notice(sql: ReturnType<typeof db>, user: string, title: string, url: string) {
  await sql`insert into notifications (user_id, code, title, body, url, dedupe_key) values (${user}, 'staff_renter_replied', ${title}, 'e2e', ${url}, ${`e2e:${randomUUID()}`})`;
}

/** REQ-1178 (guide, notes, live chat and an alert during a call never cover its buttons) and REQ-1192 (one alert: sound,
 *  line on screen, the computer's notification, the row in Alerts), for one signed-in person. */
async function popupsDuringCall(page: Page, sql: ReturnType<typeof db>, me: { id: string; base: '/admin' | '/staff' }) {
  const tag = randomBytes(3).toString('hex');
  const from = `+1416${String(2000000 + Math.floor(Math.random() * 7999999))}`;
  await sql`insert into renters (legal_name, date_of_birth, mobile, email, identity_status) values (${`Callum Popup ${tag}`}, '1990-05-05', ${from}, ${`popup.${tag}@example.test`}, 'verified')`;
  await (await phoneButton(page)).click();
  await page.getByTestId('voice-number').fill('6475550126');
  await page.getByTestId('voice-call').click();
  await expect(page.getByTestId('voice-hangup').or(page.getByTestId('voice-bar-end'))).toBeVisible();
  const ours = (await sql<Array<{ n: string }>>`select app.phone_our_number() as n`)[0]!.n;
  const body = JSON.parse(JSON.stringify(SAMPLES.callRinging)) as { id: string; data: { resource: Record<string, unknown>; context: Record<string, unknown> } };
  body.id = `EV${randomUUID()}`;
  Object.assign(body.data.resource, { id: `AC${tag}${tag}`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  body.data.context.participants = { workspace: [ours], external: [from], resolution: 'available' };
  const raw = JSON.stringify(body);
  const sent = await page.request.post('/api/webhooks/quo', { data: raw, headers: { 'content-type': 'application/json', ...(await signQuo(raw, 'whsec_' + 'Y2FybWFjYXJzLWxvY2FsLXF1by13ZWJob29rLXNlY3JldA==', `msg_${randomUUID()}`)) } });
  expect(sent.status()).toBe(200);
  try {
    await sql`update phone_activity a set sent_by = ${me.id} from phone_threads t where t.id = a.thread_id and a.kind = 'call' and a.ended_at is null and t.number = ${from}`;
    const card = page.getByTestId('caller-card').filter({ hasText: `Callum Popup ${tag}` });
    await expect(card).toBeVisible({ timeout: 25_000 });
    await callButtonsFree(page, 'the notes open');

    // the guide: its menu, then a walk-through beside the notes
    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('guide-me-open').click();
    await expect(page.getByTestId('guide-me-menu')).toBeVisible();
    await callButtonsFree(page, 'the guide menu open');
    await page.locator('[data-testid^="guide-me-start-"]').first().click();
    const guide = page.getByTestId('guide-me-card');
    await expect(guide).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('caller-chip').filter({ hasText: `Callum Popup ${tag}` }).click();
    await expect(card).toBeVisible();
    await callButtonsFree(page, 'the guide and the notes open');
    await expect.poll(() => page.evaluate(() => {
      const r = document.querySelector('[data-testid="guide-me-exit"]')!.getBoundingClientRect();
      return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-testid="guide-me-card"]');
    }), { message: 'the guide is not stuck behind the call panel' }).toBe(true);

    // the notes stay open, with the words typed, while the phone and the guide are used
    await card.getByTestId('renter-note-body').fill('Half a note');
    await page.getByTestId('voice-mute').or(page.getByTestId('voice-bar-mute')).click();
    const at = (await guide.boundingBox())!;
    await drag(page, '[data-testid="guide-me-card"]', at.x + 60, at.y + 90);
    await callButtonsFree(page, 'the guide dragged');
    await expect(card.getByTestId('renter-note-body')).toHaveValue('Half a note');
    const view = page.viewportSize()!;
    for (const [x, y] of [[view.width / 2, -600], [-600, view.height], [0, 0]] as const) {
      await drag(page, '.cpop-head', x, y);
      await callButtonsFree(page, `the notes dragged to ${x}, ${y}`);
    }
    // another test's call can take this card's place and leave: open it again as a person would
    if (!(await card.isVisible())) await page.getByTestId('caller-chip').filter({ hasText: `Callum Popup ${tag}` }).click();
    const box = (await page.getByTestId('caller-popup').boundingBox())!;
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, `the notes stay on the screen: ${JSON.stringify(box)}`).toBe(true);

    // one alert during the call, with nobody looking at the page: all four, and the line waits until they are back
    await page.evaluate(() => { document.hasFocus = () => false; });
    const before = await recorded(page);
    const title = `Test alert ${tag}: Dana wrote back`;
    await notice(sql, me.id, title, `${me.base}/alerts`);
    const line = page.getByTestId('pill').filter({ hasText: title });
    await expect(line, 'the line on screen, in the words of the alert').toBeVisible({ timeout: 25_000 });
    await expect.poll(async () => (await recorded(page)).notes, { message: "the computer's notification" }).toContain(title);
    expect((await recorded(page)).tones, 'the sound').toBeGreaterThan(before.tones);
    await callButtonsFree(page, 'an alert over the call');
    // one line shows at a time (REQ-842): an alert of a test beside this one takes its place, and then ours is sent again
    for (let again = 0; ; again += 1) {
      await page.waitForTimeout(7000);
      if (await line.isVisible() || again === 3 || !(await page.getByTestId('pill').isVisible())) break;
      await notice(sql, me.id, title, `${me.base}/alerts`);
      await expect(line).toBeVisible({ timeout: 25_000 });
    }
    await expect(line, 'still there for someone who was away').toBeVisible();
    await page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event('focus')); });
    await expect(line, 'goes by itself once seen').toHaveCount(0, { timeout: 12_000 });

    // both close
    await guide.getByTestId('guide-me-exit').click();
    await expect(guide).toHaveCount(0);
    await card.getByTestId('caller-close').click();
    await expect(card).toHaveCount(0);

    // live chat, opened during the call without a page load
    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('account-menu-panel').getByRole('link', { name: 'Visitors', exact: true }).click();
    await page.waitForURL(/\/visitors/);
    await page.locator('a[href*="view=chat"]').first().click();
    await expect(page.getByTestId('chat-inbox')).toBeVisible({ timeout: 20_000 });
    await callButtonsFree(page, 'live chat open');
    await page.getByTestId('voice-hangup').or(page.getByTestId('voice-bar-end')).click();
    await phoneButton(page);

    // the row of that same alert
    await expect(page.getByTestId('alerts-bell-count')).toHaveText(/^[1-9]/); // an Admin also gets the alerts of what other tests do meanwhile
    await page.goto(`${me.base}/alerts`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('alerts-feed').getByText(title).first()).toBeVisible(); // sent again above when another test's alert took its place
  } finally {
    await sql`update phone_activity a set started_at = now() - interval '40 minutes', ended_at = now() - interval '35 minutes' from phone_threads t where t.id = a.thread_id and a.kind = 'call' and a.ended_at is null and t.number = ${from}`;
  }
}

test('call screen: dial any number, connect, mute, hold, keypad, end; End while starting; pagehide keeps a connected call', async ({ page }) => {
  test.setTimeout(300_000);
  const sql = db();
  const id = randomUUID(); const email = `admin.vc.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${'Val Caller'})`;
  await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  const rep = randomUUID(); const repEmail = `sales.vc.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${rep}, ${repEmail}, ${hash(PW)})`;
  await sql`insert into users (id, email, full_name) values (${rep}, ${repEmail}, ${'Sam Sales'})`;
  await sql`insert into user_roles (user_id, role) values (${rep}, 'va')`;
  await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${rep}, '1 Test Lane, Testville', 'X9X 9X9', 'va', 'sales')`;
  try {
    await recordAlerts(page);
    const mock = await mockTwilio(page);
    await page.goto('/sign-in', { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // the keypad: Call stays off until the number is one we can call
    await (await phoneButton(page)).click();
    const dock = page.getByTestId('voice-dock');
    await expect(dock).toHaveAttribute('data-phase', 'dialing');
    await expect(page.getByTestId('voice-call')).toBeDisabled();
    for (const k of '647555012') await page.getByTestId('voice-keypad').getByRole('button', { name: k, exact: true }).click();
    await page.getByTestId('voice-number').focus();
    await page.keyboard.press('End');   // the caret goes to the end (a focus alone can leave it at the start)
    await page.keyboard.type('3');
    await expect(page.getByTestId('voice-number')).toHaveValue('6475550123');
    await noOverflow(page);
    await page.getByTestId('voice-call').click();
    await openCallScreen(page);

    // connected: the name, the number, the timer and the controls
    await expect(dock).toHaveAttribute('data-phase', 'in_call');
    await expect(page.getByTestId('voice-who')).toHaveText('Dana Driver');
    await expect(dock).toContainText('(647) 555-0123');
    await expect(page.getByTestId('voice-status')).toHaveText(/^0:0\d$/);
    await page.getByTestId('voice-mute').click();
    await expect(page.getByTestId('voice-mute')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => (window as unknown as { __voice: { muted: boolean } }).__voice.muted)).toBe(true);
    await page.getByTestId('voice-mute').click();
    await page.getByTestId('voice-hold').click();
    await expect(page.getByTestId('voice-status')).toHaveText('On hold');
    await page.getByTestId('voice-hold').click();
    await page.getByTestId('voice-audio').click();
    await expect(page.getByTestId('voice-mic')).toContainText('Desk microphone');
    await page.getByTestId('voice-pad').click();
    await page.getByTestId('voice-dtmf').getByRole('button', { name: '5', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { __voice: { digits: string } }).__voice.digits)).toBe('5');
    await noOverflow(page);

    // End: always on the screen, ends the call
    await expect(page.getByTestId('voice-hangup')).toBeVisible();
    await page.getByTestId('voice-hangup').click();
    await expect(dock).toHaveCount(0);
    await phoneButton(page);
    expect(await page.evaluate(() => (window as unknown as { __voice: { disconnects: number } }).__voice.disconnects)).toBe(1);

    // End while the call is still starting: nothing rings on afterwards
    await page.evaluate(() => { (window as unknown as { __voiceSlow: boolean }).__voiceSlow = true; });
    await (await phoneButton(page)).click();
    await page.getByTestId('voice-number').fill('+16475550124');
    await page.getByTestId('voice-call').click();
    await openCallScreen(page);
    await expect(page.getByTestId('voice-hangup')).toBeEnabled();
    await page.getByTestId('voice-hangup').click();
    await phoneButton(page);
    await page.waitForTimeout(1800);
    await expect(page.getByTestId('voice-dock')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __voice: { disconnects: number } }).__voice.disconnects)).toBe(2);

    // pagehide (a phone switching apps) leaves a connected call on
    await page.evaluate(() => { (window as unknown as { __voiceSlow: boolean }).__voiceSlow = false; });
    await (await phoneButton(page)).click();
    await page.getByTestId('voice-number').fill('6475550125');
    await page.getByTestId('voice-call').click();
    await openCallScreen(page);
    await expect(page.getByTestId('voice-dock')).toHaveAttribute('data-phase', 'in_call');
    const before = await page.evaluate(() => (window as unknown as { __voice: { disconnects: number } }).__voice.disconnects);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await expect(page.getByTestId('voice-dock')).toHaveAttribute('data-phase', 'in_call');
    expect(await page.evaluate(() => (window as unknown as { __voice: { disconnects: number } }).__voice.disconnects)).toBe(before);
    await page.getByTestId('voice-hangup').click();
    await phoneButton(page);

    // contacts (5092): the people called last, a search, and a tap that calls by the record (the masked number and the lead)
    await (await phoneButton(page)).click();
    await page.getByTestId('voice-tab-contacts').click();
    await expect(page.getByTestId('voice-tab-contacts')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('voice-contact')).toHaveCount(1);
    await expect(page.getByTestId('voice-contacts')).toContainText('Lee Lead');
    await page.getByTestId('voice-find').fill('nobody');
    await expect(page.getByTestId('voice-contacts')).toContainText('Nobody found.');
    expect(mock.searches).toContain('nobody');
    await page.getByTestId('voice-find').fill('lee');
    await expect(page.getByTestId('voice-contact')).toHaveCount(1);
    await noOverflow(page);
    await page.getByTestId('voice-contact').click();
    await openCallScreen(page);
    await expect(page.getByTestId('voice-dock')).toHaveAttribute('data-phase', 'in_call');
    expect(mock.calls.at(-1)).toMatchObject({ action: 'phone_call', via: 'browser', number: MASKED, lead: LEAD, name: 'Lee Lead' });
    await page.getByTestId('voice-hangup').click();
    await phoneButton(page);

    await test.step('Admin: pop-ups and an alert during a call', () => popupsDuringCall(page, sql, { id, base: '/admin' }));
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
    await page.goto('/sign-in', { waitUntil: 'networkidle' });
    await acceptCookies(page);
    await page.locator('input[type="email"]').fill(repEmail);
    await page.locator('input[type="password"]').fill(PW);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.pathname.startsWith('/staff'), { timeout: 20_000 });
    await test.step('Sales: pop-ups and an alert during a call', () => popupsDuringCall(page, sql, { id: rep, base: '/staff' }));
  } finally {
    await sql`delete from user_roles where user_id in (${id}, ${rep})`.catch(() => undefined);
    await sql`update users set status = 'inactive' where id = ${id}`.catch(() => undefined);
    await sql.end();
  }
});
