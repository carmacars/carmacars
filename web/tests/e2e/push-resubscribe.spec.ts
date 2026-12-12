import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';

// Alerts stay on: a browser that keeps permission but loses its push subscription subscribes again by itself. The local server
// runs with PUSH_PROVIDER=fake; the browser's push side is a stand-in that keeps its state in localStorage.
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

/** The browser's push side, standing in for Chrome's (kept across pages in localStorage). Not a test browser to the
 *  invitation (it hides itself from automation). */
async function fakePush(ctx: BrowserContext | Page) {
  await ctx.addInitScript(() => {
    const KEY = 'e2e-push';
    // the key the subscription was made with is kept too, as a browser keeps options.applicationServerKey (R48 CM
    // replaces a subscription whose key is not the current one)
    type S = { perm: string; endpoint: string | null; key?: number[] | null };
    const load = (): S => { try { return JSON.parse(localStorage.getItem(KEY) ?? '') as S; } catch { return { perm: 'default', endpoint: null }; } };
    const save = (s: S) => localStorage.setItem(KEY, JSON.stringify(s));
    const subOf = (endpoint: string) => ({
      endpoint, options: { applicationServerKey: (load().key ? new Uint8Array(load().key!).buffer : null) as ArrayBuffer | null },
      toJSON: () => ({ endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'Q'.repeat(22) } }),
      unsubscribe: async () => { save({ ...load(), endpoint: null }); return true; }
    });
    const pushManager = {
      getSubscription: async () => { const s = load(); return s.endpoint ? subOf(s.endpoint) : null; },
      subscribe: async (o: { applicationServerKey: Uint8Array }) => {
        const endpoint = `https://push.example.test/send/${Math.random().toString(36).slice(2)}`;
        save({ ...load(), endpoint, key: Array.from(o.applicationServerKey) });
        return subOf(endpoint);
      }
    };
    const reg = { pushManager, scope: `${location.origin}/` };
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } });
    class FakeNotification { static get permission() { return load().perm; } static async requestPermission() { save({ ...load(), perm: 'granted' }); return 'granted'; } }
    Object.defineProperty(window, 'Notification', { configurable: true, value: FakeNotification });
    Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false });
  });
}

async function mkPerson(sql: Sql, role: 'admin') {
  const id = randomUUID(); const email = `push.${role}.${Date.now()}.${randomBytes(2).toString('hex')}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (role === 'renter') {
    await sql`select public.register_account(${id}, ${email}, 'Petra Push', null)`;
    await sql`update users set email_verified_at = now() where id = ${id}`;
  } else {
    await sql`insert into users (id, email, full_name) values (${id}, ${email}, 'Ada Alerts')`;
    await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
  }
  return { id, email };
}
async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  const useEmail = page.getByTestId('use-email');
  if (await useEmail.isVisible().catch(() => false)) await useEmail.click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(next));
}
test('a browser that lost its push subscription (permission kept) subscribes again by itself, and stays off after Turn off', async ({ page }) => {
  const sql = db();
  try {
    const me = await mkPerson(sql, 'admin');
    await fakePush(page);
    await signIn(page, me.email, '/admin');
    await page.goto('/admin/alerts?tab=settings', { waitUntil: 'networkidle' });
    await page.getByTestId('push-prompt-on').click();
    await expect.poll(async () => (await sql`select 1 from push_subscriptions where user_id = ${me.id}`).length).toBe(1);
    const first = (await sql`select endpoint from push_subscriptions where user_id = ${me.id}`)[0]!.endpoint as string;

    // the push service drops the subscription; permission stays granted
    const drop = () => page.evaluate(() => { const k = 'e2e-push'; const s = JSON.parse(localStorage.getItem(k)!); s.endpoint = null; localStorage.setItem(k, JSON.stringify(s)); });
    await drop();
    await page.goto('/admin/alerts?tab=settings', { waitUntil: 'networkidle' });
    await expect.poll(async () => (await sql`select 1 from push_subscriptions where user_id = ${me.id} and endpoint <> ${first}`).length, { timeout: 15000 }).toBeGreaterThan(0);
    await expect(page.getByTestId('push-prompt')).toHaveCount(0);
    await expect(page.getByTestId('push-card')).toHaveAttribute('data-status', 'on');

    // the person's own Turn off is never undone by itself
    await page.getByTestId('push-off').click();
    await expect(page.getByTestId('push-card')).toHaveAttribute('data-status', 'ready');
    await drop();
    const before = (await sql`select 1 from push_subscriptions where user_id = ${me.id}`).length;
    await page.goto('/admin/alerts?tab=settings', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    expect((await sql`select 1 from push_subscriptions where user_id = ${me.id}`).length).toBe(before);
  } finally { await sql.end(); }
});
