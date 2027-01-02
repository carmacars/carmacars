import { expect, test, type Browser, type Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db, watch, openAccountMenu } from './helpers';

// Sign-in for every portal (migration 0036, docs/changes/2026-10-14-sign-in.md): each role lands on its portal,
// a person with several portals chooses, refusal pages say who is signed in and offer their portals, an Admin
// views any portal as one of its people (read only, every write refused, recorded), invitations into any role land
// on /update-password and then the portal, expired links offer a new one, and sign-out.
const PW = 'correct horse battery';
type Sql = ReturnType<typeof db>;
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const tag = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const clean = (e: string[]) => e.filter((x) => !/favicon|_local\/|Failed to load resource.*(404|403)/.test(x));

async function mkPerson(sql: Sql, name: string, roles: Array<'admin' | 'va' | 'field' | 'renter' | 'owner' | 'investor'>, opts: { va?: string; cover?: string[] } = {}) {
  const id = randomUUID(); const email = `si.${roles.join('-')}.${tag()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (roles.includes('renter')) await sql`select public.register_account(${id}, ${email}, ${name}, null)`;
  else await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${name})`;
  for (const r of roles) if (['admin', 'va', 'field', 'owner'].includes(r)) await sql`insert into user_roles (user_id, role) values (${id}, ${r}) on conflict do nothing`;
  if (roles.includes('va')) await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function, cover_functions) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', ${opts.va ?? 'cs'}, ${opts.cover ?? []}::va_function[])`;
  if (roles.includes('field')) await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, field_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'field', 'driver')`;
  if (roles.includes('owner')) await sql`insert into owners (user_id, owner_type, legal_name, status, email) values (${id}, 'individual', ${name}, 'active', ${email})`;
  if (roles.includes('investor')) await sql`insert into investors (user_id, legal_name, investor_type, status, email) values (${id}, ${name}, 'individual', 'active', ${email})`;
  return { id, email, name };
}
async function newPage(browser: Browser, phone: boolean) {
  const c = await browser.newContext({ viewport: phone ? { width: 375, height: 812 } : { width: 1440, height: 900 }, baseURL: test.info().project.use.baseURL });
  return c.newPage();
}
async function signIn(page: Page, email: string, next = '') {
  await page.goto(`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`, { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('#si-email').fill(email);
  await page.locator('#si-pass').fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 45_000 });
  // the portal settles first: a goto while its own redirect or refresh is in flight is aborted (net::ERR_ABORTED)
  await page.waitForLoadState('networkidle');
}
const path = (page: Page) => new URL(page.url()).pathname;

test('sign-in: each role lands on its own portal; refusal pages name the account and offer its portals', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const people = {
    admin: await mkPerson(sql, 'Ada Admin', ['admin']),
    va: await mkPerson(sql, 'Fin Assistant', ['va'], { va: 'finance' }),
    field: await mkPerson(sql, 'Finn Field', ['field']),
    owner: await mkPerson(sql, 'Olive Owner', ['owner']),
    investor: await mkPerson(sql, 'Ivan Investor', ['investor']),
    renter: await mkPerson(sql, 'Riley Renter', ['renter'])
  };
  const home = { admin: '/admin', va: '/staff', field: '/staff/field', owner: '/owner', investor: '/investor', renter: '/account' } as const;
  for (const [role, p] of Object.entries(people) as Array<[keyof typeof home, { email: string }]>) {
    const page = await newPage(browser, phone);
    const errors = watch(page);
    await signIn(page, p.email);
    expect(path(page), `${role} lands on ${home[role]}`).toBe(home[role]);
    await expect(page.locator('h1').first()).toBeVisible();
    if (role === 'admin') {
      // an Admin is refused the other portals by role, and the page says who is signed in and offers Admin and Portals
      await page.goto('/owner');
      await expect(page).toHaveURL(/\/owner\/not-an-owner/);
      await expect(page.getByTestId('no-access-email')).toHaveText(p.email);
      await expect(page.getByTestId('my-portals').getByRole('link', { name: 'Admin' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Admin > Portals' })).toBeVisible();
      await page.goto('/staff');
      await expect(page).toHaveURL(/\/staff\/no-access/);
      await expect(page.getByTestId('no-access')).toContainText('This area is for CarmaCars staff');
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    }
    if (role === 'renter') {
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/admin\/no-access/);
      await expect(page.getByTestId('no-access-email')).toHaveText(p.email);
      await expect(page.getByTestId('my-portals').getByRole('link', { name: 'My rentals' })).toBeVisible();
      await openAccountMenu(page); await page.getByRole('button', { name: 'Sign out' }).click();
      await page.waitForURL((u) => u.pathname === '/');
      await page.goto('/account');
      await expect(page).toHaveURL(/\/sign-in\?next=/);
    }
    expect(clean(errors), role).toEqual([]);
    await page.context().close();
  }
  // ?next= is honoured, and only on this site
  const page = await newPage(browser, phone);
  await signIn(page, people.owner.email, '/owner/profile');
  expect(path(page)).toBe('/owner/profile');
  await page.context().close();
  const page2 = await newPage(browser, phone);
  await signIn(page2, people.owner.email, '//evil.example/x');
  expect(path(page2)).toBe('/owner');
  await page2.context().close();
  await sql.end();
});

test('sign-in: several roles: one portal with a role switcher, no chooser; the role used last opens next time', async ({ browser }, info) => {
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  // r35 (0882): an Admin is only an Admin (no staff role on an Admin account): the person is staff and an owner
  const p = await mkPerson(sql, 'Multi Person', ['va', 'owner'], { va: 'finance', cover: ['fleet'] });
  const page = await newPage(browser, phone);
  const errors = watch(page);
  await signIn(page, p.email);
  // r48 ops: no "Choose a portal" stop: the first role opens, and its frame carries every role of the account
  expect(path(page)).toBe('/staff');
  const sw = page.getByTestId('role-switch');
  await expect(sw.locator('.rsw__role')).toHaveText(['Fleet', 'Finance', 'Owner']);
  await expect(sw.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-pressed', 'true');
  // the function worked in, from the same switcher
  await page.getByTestId('fn-switch').getByRole('button', { name: 'Fleet' }).click();
  // the live map of the staff home starts at the same moment; without a graphics card it holds the page for up to 5 seconds (Dec 25)
  await expect(page.getByTestId('fn-switch').getByRole('button', { name: 'Fleet' })).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
  // merged navigation: the owner pages are one tap away from the staff frame
  if (phone) await page.locator('.gn__menu').click(); // on a phone they are in the menu, so a page starts at the top (REQ-1307)
  await sw.getByTestId('role-nav').locator('summary').click();
  await expect(sw.getByTestId('role-nav').getByLabel('Owner pages').getByRole('link', { name: 'Money' })).toHaveAttribute('href', '/owner/money');
  await sw.getByRole('link', { name: 'Owner', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/owner');
  const sw2 = page.getByTestId('role-switch');
  await expect(sw2.getByRole('link', { name: 'Owner', exact: true })).toHaveAttribute('aria-current', 'true');
  // and back into a staff function from the owner frame
  await sw2.getByRole('button', { name: 'Finance' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/staff'));
  await expect(page.getByTestId('role-switch').getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-pressed', 'true');
  // permissions are as they were: a page of a role the person does not have is still refused
  // (the staff page opened from the owner frame loads once more for the phone's permission, REQ-1172: a goto during it is aborted)
  await expect(async () => { await page.goto('/admin'); }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId('no-access')).toBeVisible();
  // the role used last opens at the next sign-in (the owner role here)
  await page.goto('/owner');
  await page.getByTestId('role-switch').getByRole('link', { name: 'Owner', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/owner');
  // signed out under the open owner page: its live reads (alerts, location) are refused until the next sign-in
  const signedOutAt = errors.length;
  await page.context().clearCookies({ name: /^(?!cc_last_portal).*/ });
  await signIn(page, p.email);
  errors.splice(signedOutAt, errors.length - signedOutAt, ...errors.slice(signedOutAt).filter((x) => !/Failed to load resource.*401/.test(x)));
  expect(path(page)).toBe('/owner');
  // the old chooser's address still answers (a bookmark), with every portal of the account
  await page.goto('/choose-portal');
  await expect(page.getByTestId('choose-portal').locator('.cp-card__name')).toHaveText([/^Owner portal/, /^Staff portal/]);
  expect(clean(errors)).toEqual([]);
  await page.context().close();
  await sql.end();
});

test('sign-in: an Admin account that also rents has no renter portal (0720), its rentals stay on file', async ({ browser }, info) => {
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const p = await mkPerson(sql, 'Admin Renter', ['admin', 'renter']);
  // the renter profile a past rental made (a sign-up alone makes none: the first booking request does)
  await sql`insert into renters (user_id, legal_name, email, mobile, date_of_birth) values (${p.id}, ${p.name}, ${p.email}, '+14165550142', '1990-05-05')`;
  const page = await newPage(browser, phone);
  await signIn(page, p.email);
  expect(path(page)).toBe('/admin');
  await expect(page.getByTestId('role-switch')).toHaveCount(0);
  await page.goto('/account');
  await page.waitForURL((u) => u.pathname === '/admin');
  await page.goto('/choose-portal');
  await page.waitForURL((u) => u.pathname === '/admin');
  expect((await sql`select count(*)::int n from renters where user_id = ${p.id}`)[0]!.n).toBe(1); // the renter profile stays
  await page.context().close();
  await sql.end();
});

test('sign-in: a wrong password reads the same as an unknown address, with the way to set a password', async ({ page }) => {
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const p = await mkPerson(sql, 'Wrong Pass', ['renter']);
  for (const email of [p.email, `nobody.${tag()}@example.test`]) {
    await page.goto('/sign-in');
    await acceptCookies(page);
    await page.locator('#si-email').fill(email);
    await page.locator('#si-pass').fill('not the password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.alert--error')).toHaveText('That email and password do not match an account.');
    await expect(page.getByTestId('signin-hint')).toContainText('Set a new password');
  }
  await sql.end();
});

test('view as: an Admin opens each portal as one of its people, read only, recorded, and exits', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkPerson(sql, 'Ada Admin', ['admin']);
  const owner = await mkPerson(sql, 'Olive Viewed', ['owner']);
  const va = await mkPerson(sql, 'Val Viewed', ['va'], { va: 'cs', cover: ['fleet'] });
  const field = await mkPerson(sql, 'Finn Viewed', ['field']);
  const investor = await mkPerson(sql, 'Ivan Viewed', ['investor']);
  const renter = await mkPerson(sql, 'Riley Viewed', ['renter']);
  const page = await newPage(browser, phone);
  const errors = watch(page);
  await signIn(page, admin.email);
  await page.goto('/admin/portals');
  await expect(page.getByTestId('portal-list')).toContainText('Staff portal: Fleet');
  const open = async (section: string, who: { id: string; email: string }, expectPath: string) => {
    await page.goto(`/admin/portals?q=${encodeURIComponent(who.email)}`);
    const form = page.getByTestId(`open-as-${section}`);
    await form.locator('select').selectOption(who.id);
    await form.getByRole('button', { name: 'Open as this person' }).click();
    await page.waitForURL((u) => u.pathname.startsWith(expectPath));
    await expect(page.getByTestId('view-as-banner')).toContainText('read only');
  };
  // the owner portal, with the owner's own data
  await open('owner', owner, '/owner');
  await expect(page.getByTestId('view-as-banner')).toContainText(`Viewing as Olive Viewed (${owner.email}), read only.`);
  await expect(page.getByTestId('account-email')).toHaveText(owner.email);
  // 0325: the frame exactly as the owner sees it (Sign out shown, inert); Exit is on the red banner only
  await expect(page.getByTestId('view-as-exit')).toBeVisible();
  await expect(page.getByTestId('sign-out-viewing')).toHaveText('Sign out');
  // a write is refused: the save goes to the read-only page and nothing changes
  await page.goto('/owner/profile');
  await page.locator('#ow-pr-phone').fill('416-555-0199');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/read-only');
  await expect(page.getByTestId('read-only')).toContainText('nothing was changed');
  expect((await sql`select phone from owners where user_id = ${owner.id}`)[0]!.phone).toBeNull();
  // and at the HTTP level, any POST outside Admin
  const refused = await page.request.post('/owner/profile', { data: 'x', headers: { 'content-type': 'text/plain' } });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).toMatch(/^Read only/);
  // REQ-1523: Messages opens in a view, leaves the conversation unread for the person, and nothing is sent from it
  const msgs = async (side: string, what: string, more = '') => page.request.get(`/api/messages?side=${side}&what=${what}${more}`);
  await sql`insert into messages (direction, channel, body, owner_id, status) select 'outbound', 'portal', 'm1523 for the owner', o.id, 'sent' from owners o where o.user_id = ${owner.id}`;
  const thread = await msgs('owner', 'thread');
  expect(await thread.text()).toContain('m1523 for the owner');
  expect(await (await msgs('owner', 'unread')).json()).toEqual({ n: 1 });
  expect((await sql`select count(*)::int n from msg_state where user_id = ${owner.id}`)[0]!.n).toBe(0);
  expect((await page.request.post('/api/messages', { data: { side: 'owner', action: 'send', body: 'x' } })).status()).toBe(403);
  // the staff portal in a function they cover; their switcher shows as they see it (0325), on the function viewed
  await open('va-fleet', va, '/staff');
  await expect(page.getByTestId('account-email')).toHaveText('Val Viewed');
  await expect(page.getByTestId('fn-switch')).toBeVisible();
  await expect(page.locator('.adm__who')).toContainText('Fleet');
  expect((await msgs('staff', 'list')).status()).toBe(200);
  await open('field', field, '/staff/field');
  await expect(page.locator('h1').first()).toBeVisible();
  await open('investor', investor, '/investor');
  await expect(page.locator('h1').first()).toBeVisible();
  // the renter portal reads with the renter's identity (row-level security, a token made for them)
  await open('account', renter, '/account');
  await expect(page.getByTestId('account-email')).toHaveText(renter.email);
  expect((await msgs('renter', 'list')).status()).toBe(200);
  // in Admin the Admin is themselves, and Admin actions still work
  await page.goto('/admin');
  await expect(page.getByTestId('view-as-banner')).toContainText('Here you are yourself');
  await expect(page.locator('.adm__who')).toContainText('Ada Admin');
  // every start is in the audit log
  expect((await sql`select count(*)::int n from audit_log where action = 'view_as_start' and actor_user_id = ${admin.id}`)[0]!.n).toBe(5);
  // Exit: back to Admin > Portals, the portal is the Admin's own again
  await page.goto('/owner');
  await page.getByTestId('view-as-exit').click();
  await page.waitForURL((u) => u.pathname === '/admin/portals');
  await expect(page.getByTestId('view-as-banner')).toHaveCount(0);
  await page.goto('/owner');
  await expect(page).toHaveURL(/not-an-owner/);
  expect(clean(errors).filter((e) => !/403/.test(e))).toEqual([]);
  await page.context().close();
  await sql.end();
});

test('view as: the cookie only counts for the Admin who set it, while they are an Admin', async ({ browser }, info) => {
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkPerson(sql, 'Ada Admin', ['admin']);
  const owner = await mkPerson(sql, 'Olive Target', ['owner']);
  const other = await mkPerson(sql, 'Other Renter', ['renter']);
  const a = await newPage(browser, phone);
  await signIn(a, admin.email);
  await a.goto(`/admin/portals?q=${encodeURIComponent(owner.email)}`);
  const form = a.getByTestId('open-as-owner');
  await form.locator('select').selectOption(owner.id);
  await form.getByRole('button', { name: 'Open as this person' }).click();
  await a.waitForURL((u) => u.pathname.startsWith('/owner'));
  const cookie = (await a.context().cookies()).find((c) => c.name === 'cc-view-as')!;
  expect(cookie.httpOnly).toBe(true);
  // another person who copies the cookie still sees only their own account
  const b = await newPage(browser, phone);
  await signIn(b, other.email);
  // off the portal first: a server action the open page sends after the cookie is copied is refused at the front (the
  // cookie alone marks a view-as) and sends the tab to Read only before the next page opens
  await b.goto('about:blank');
  await b.context().addCookies([{ ...cookie }]);
  await b.goto('/owner');
  await expect(b).toHaveURL(/not-an-owner/);
  await expect(b.getByTestId('no-access-email')).toHaveText(other.email);
  // the Admin loses the role: the view ends with it
  await sql`delete from user_roles where user_id = ${admin.id} and role = 'admin'`;
  await a.goto('/owner');
  await expect(a).toHaveURL(/not-an-owner/);
  await a.context().close(); await b.context().close();
  await sql.end();
});

test('invite: an Admin invites an assistant and an owner on file; each chooses a password and lands in their portal', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkPerson(sql, 'Ada Admin', ['admin']);
  const t = tag();
  const ownerRec = randomUUID();
  await sql`insert into owners (id, owner_type, legal_name, status, email) values (${ownerRec}, 'individual', ${`Owen Onfile ${t}`}, 'active', ${`owen.${t}@example.test`})`;
  const page = await newPage(browser, phone);
  await signIn(page, admin.email);
  await page.goto('/admin/portals');
  const f = page.getByTestId('invite-form');
  // one staff portal (0197): Staff, with any set of functions as checkboxes (Customer service is ticked to start)
  await f.getByLabel('Role').selectOption('staff');
  await f.getByLabel('Name').fill('Nina New');
  await f.getByLabel('Email').fill(`nina.${t}@example.test`);
  const fns = f.getByTestId('inv-functions');
  await fns.getByLabel('Customer service').uncheck();
  await fns.getByLabel('Finance').check();
  await fns.getByLabel('Sales').check();
  await f.getByRole('button', { name: 'Invite' }).click();
  await expect(f.getByRole('status')).toContainText(`Invitation sent to nina.${t}@example.test`);
  await f.getByLabel('Role').selectOption('owner');
  await f.getByLabel('Owner', { exact: true }).selectOption(ownerRec);
  // while the second invite is on its way, the first person's message is not on screen as its answer
  let send = () => {};
  const held = new Promise<void>((r) => { send = r; });
  await page.route('**/admin/portals', async (r) => { if (r.request().method() === 'POST') await held; await r.continue(); });
  await f.getByRole('button', { name: 'Invite' }).click();
  // the page may still be refreshing after the first invite; the request is held, so the label stays once it is there
  await expect(f.getByRole('button', { name: 'Inviting' })).toBeVisible({ timeout: 60_000 });
  await expect(f.getByRole('status')).toHaveCount(0);
  send();
  // Next runs this one only after the page's refresh for the first has ended
  await expect(f.getByRole('status')).toContainText(`Invitation sent to owen.${t}@example.test`, { timeout: 60_000 });
  expect((await sql`select functions::text || ' ' || va_function::text || '+' || cover_functions::text v from staff_profiles sp join users u on u.id = sp.user_id where u.email = ${`nina.${t}@example.test`}`)[0]!.v).toBe('{finance,sales} finance+{sales}');
  await page.context().close();
  for (const [email, landing] of [[`nina.${t}@example.test`, '/staff'], [`owen.${t}@example.test`, '/owner']] as const) {
    const m = await sql`select link from local_auth.mailbox where to_email = ${email} order by id desc limit 1`;
    expect(m[0]?.link, email).toContain('/update-password?token=');
    const p = await newPage(browser, phone);
    const u = new URL(m[0]!.link as string);
    await p.goto(u.pathname + u.search);
    await p.locator('#np-pass').fill('a brand new password');
    await p.getByRole('button', { name: 'Save the new password' }).click();
    await p.waitForURL((x) => x.pathname === landing, { timeout: 20_000 });
    await expect(p.locator('h1').first()).toBeVisible();
    await p.context().close();
  }
  // the invitations sent no account email of the app; after the password, the owner got one welcome, the assistant none
  const welcomes = await sql`select u.email, string_agg(e.code || ':' || split_part(e.dedupe_key, ':', 3), ',') k from users u
                               left join app_events e on e.entity_id = u.id and e.code in ('renter_account_created', 'owner_account_created')
                              where u.email in (${`nina.${t}@example.test`}, ${`owen.${t}@example.test`}) group by u.email order by u.email`;
  expect(welcomes.map((w) => `${w.email}=${w.k ?? 'none'}`)).toEqual([`nina.${t}@example.test=none`, `owen.${t}@example.test=owner_account_created:confirmed`]);
  // the second use of the same link is refused, and offers a new one
  const m = await sql`select link from local_auth.mailbox where to_email = ${`nina.${t}@example.test`} order by id desc limit 1`;
  const p = await newPage(browser, phone);
  const u = new URL(m[0]!.link as string);
  await p.goto(u.pathname + u.search);
  await p.locator('#np-pass').fill('another new password');
  await p.getByRole('button', { name: 'Save the new password' }).click();
  await expect(p.locator('.alert--error')).toContainText('expired or was already used');
  await p.getByLabel('Email').fill(`nina.${t}@example.test`);
  await p.getByRole('button', { name: 'Send me a new link' }).click();
  await expect(p.getByText('Check your email')).toBeVisible();
  expect((await sql`select count(*)::int n from local_auth.mailbox where to_email = ${`nina.${t}@example.test`}`)[0]!.n).toBe(2);
  await p.context().close();
  await sql.end();
});

test('links: an expired link and a password page without one offer a new link in one step; Admin sends a password link', async ({ browser }, info) => {
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkPerson(sql, 'Ada Admin', ['admin']);
  const r = await mkPerson(sql, 'Riley Link', ['renter']);
  const page = await newPage(browser, phone);
  await page.goto('/link-expired?kind=password');
  await acceptCookies(page);
  await expect(page.getByTestId('link-expired')).toContainText('expired or was already used');
  await page.getByLabel('Email').fill(r.email);
  await page.getByRole('button', { name: 'Send me a new link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  // the address asked with on this device is filled in next time
  await page.goto('/link-expired?kind=password');
  await expect(page.getByLabel('Email')).toHaveValue(r.email);
  // the password page opened without its link: saving says so and offers a new link
  await page.goto('/update-password');
  await page.locator('#np-pass').fill('a brand new password');
  await page.getByRole('button', { name: 'Save the new password' }).click();
  await expect(page.locator('.alert--error')).toContainText('expired or was already used');
  await expect(page.getByRole('button', { name: 'Send me a new link' })).toBeVisible();
  // a callback link that does not verify goes to the same page
  await page.goto('/auth/callback?token_hash=nope&type=invite&next=/update-password');
  await expect(page).toHaveURL(/\/link-expired\?kind=invite/);
  await expect(page.getByTestId('link-expired')).toContainText('invitation link has expired');
  // Admin > Portals: a password link for anyone
  await signIn(page, admin.email);
  await page.goto(`/admin/portals?q=${encodeURIComponent(r.email)}`, { waitUntil: 'networkidle' });   // a press before the page is ready does nothing
  page.once('dialog', (d) => d.accept());
  await page.getByTestId(`pw-${r.email}`).press('Enter');   // another test's caller pop-up can lie over the button
  await expect(page.getByText(`Sent to ${r.email}.`)).toBeVisible();
  expect((await sql`select count(*)::int n from audit_log where action = 'send_password_link' and entity_id = ${r.id}`)[0]!.n).toBe(1);
  expect((await sql`select count(*)::int n from local_auth.mailbox where to_email = ${r.email}`)[0]!.n).toBe(2);
  await page.context().close();
  await sql.end();
});

// 0325: view-as renders exactly the person's portal: the same frame, menu, function and screens as their own sign-in,
// plus only the red banner (with Exit). One Sales assistant and one customer service assistant with Fleet cover.
test('view as matches the person\'s own sign-in: a Sales assistant and a customer service assistant', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const phone = info.project.name.startsWith('phone');
  const sql = db();
  await sql`delete from app.rate_limit_hits`;
  const admin = await mkPerson(sql, 'Ada Compare', ['admin']);
  const sales = await mkPerson(sql, 'Sam Compare', ['va'], { va: 'sales' });
  const cs = await mkPerson(sql, 'Cara Compare', ['va'], { va: 'cs', cover: ['fleet'] });
  // what a screen shows, without the parts that tick (timers) or carry a per-request value
  const snapshot = async (page: Page, url: string) => {
    await page.goto(url, { waitUntil: 'networkidle' });
    return page.evaluate(() => {
      // other tests add and close tasks while this one runs: counts become # (a capped count, 99+, too), and each kind of piece is listed once
      // (task-<type>, va-reply-<booking>: the kind, not the record); Next up names the lane of the most urgent task, which they change too
      const norm = (t: string) => t.replace(/\s+/g, ' ').replace(/\d+\+?/g, '#').trim();
      const text = (sel: string) => Array.from(document.querySelectorAll(sel)).map((e) => norm((e as HTMLElement).innerText));
      // the townhall's call link (1505) is the person's own (their join counts): never shown while viewing as them
      // r37 (2340): Report a bug is the person's own too (a report filed while viewing would be the Admin's), never shown then
      // r50 hotfix 2: the call screen's phone button places the person's own calls: never shown while viewing as them
      // r51 (3950): Guide me keeps the person's own progress, so it is not shown while viewing as them either
      for (const t of Array.from(document.querySelectorAll('[role="timer"], .pu-timer, .adm-wait, time, [data-testid^="guide-banner"], [data-testid="townhall-link"], [data-testid^="bug-report"], [data-testid="voice-launch"], .gm-anchor, [data-testid="sound-toggle"]'))) t.remove();
      // REQ-724: the sound switch is not shown while viewing (a sound plays for the person's own browser, never an Admin's): left out
      const kinds = new Set(Array.from(document.querySelectorAll('.adm__main [data-testid]')).map((e) => e.getAttribute('data-testid')!)
        // the overdue count shows only while some task is overdue: other tests add and close tasks; the globe button
        // shows once the map library has started.
        // the full-screen question (REQ-1560) rings the person it is for, so it is not put on an Admin's screen while viewing as them
        // Next up's buttons show only while the queue has something waiting; the visitor figures (vp-) come in after the page, on their own time
        .filter((t) => !/^(guide-banner|va-next-|vp-)/.test(t) && !['sort-select', 'va-stat-overdue', 'ask-full'].includes(t))
        .map((t) => t.replace(/^(va-reply|va-licence|task|booking|row|car)-.*$/, '$1-*')));
      // the sort box of a list shows only once the list has two rows (r43), which other tests change while this one runs: left out
      // a count badge on the menu shows only while the count is above 0 (other tests add and close tasks): left out
      return { rail: text('.adm__rail').join(' | ').split(' ').filter((w) => w !== '#').join(' '), headings: text('.adm__main h1, .adm__main h2').map((h) => h.replace(/^Next up: .*$/, 'Next up')).join(' | '), tests: [...kinds].sort().join(',') };
    });
  };
  for (const [who, fn] of [[sales, 'va-sales'], [cs, 'va-cs']] as const) {
    const own = await newPage(browser, phone);
    await signIn(own, who.email);
    const urls = ['/staff', '/staff/tasks'];
    const mine = [];
    for (const u of urls) mine.push(await snapshot(own, u));
    await own.context().close();
    const page = await newPage(browser, phone);
    await signIn(page, admin.email);
    await page.goto(`/admin/portals?q=${encodeURIComponent(who.email)}`);
    const form = page.getByTestId(`open-as-${fn}`);
    await form.locator('select').selectOption(who.id);
    await form.getByRole('button', { name: 'Open as this person' }).click();
    await page.waitForURL((u) => u.pathname.startsWith('/staff'));
    await expect(page.getByTestId('view-as-banner')).toContainText('read only');
    for (const [i, u] of urls.entries()) {
      const seen = await snapshot(page, u);
      expect(seen.rail, `${who.email} ${u}: the frame and menu`).toBe(mine[i]!.rail);
      expect(seen.headings, `${who.email} ${u}: the sections`).toBe(mine[i]!.headings);
      expect(seen.tests, `${who.email} ${u}: the same pieces on the screen`).toBe(mine[i]!.tests);
    }
    await page.getByTestId('view-as-exit').click();
    await page.context().close();
  }
  await sql.end();
});


// REQ-984 (Dec 12, "There's just too many of them ... when I click create and click one of the buttons don't work"): a phone
// shows five buttons on the bar (a desktop six, in one row: REQ-143) and the rest (Insurance, Visitors, every Create item) in Menu; each Create item opens its
// page, on a phone from Menu and on a desktop from Create.
test('top bar: five buttons on a phone, every Menu and Create item opens its page', async ({ browser }) => {
  test.setTimeout(240_000);
  const sql = db();
  const phone = test.info().project.name.startsWith('phone');
  const admin = await mkPerson(sql, 'Tb Admin', ['admin']);
  const staff = await mkPerson(sql, 'Tr Staff', ['va']);
  const page = await newPage(browser, phone);
  await signIn(page, admin.email);
  await page.goto('/admin/sales-leads', { waitUntil: 'networkidle' });
  const bar = page.locator('.adm__who .gd-frame-links > :is(.hd-act, .hd-more):visible');
  if (phone) expect(await bar.count()).toBeLessThanOrEqual(5);
  // REQ-143: a desktop rail is one row of at most six too (never the old grid of three rows)
  if (!phone) {
    expect(await bar.count()).toBeLessThanOrEqual(6);
    expect(new Set(await bar.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size).toBe(1);
  }
  const menu = phone ? 'account-menu' : 'create-menu';
  // Dec 12 (the owner: "None of these buttons work and also this menu is a mess"): on a phone every page row of Menu (Go to and
  // Create, in their titled groups) is tapped and must open its page
  const sel = phone ? '[data-testid=account-menu-panel] .hd-more__group a.hd-act[href^="/admin/"]' : '[data-testid=create-menu-panel] a';
  if (phone) {
    // iPhone Safari does not focus a tapped link: focus goes to the box around it (<main tabindex=-1>); that blur closed the
    // menu before the click (Dec 12, "It just closes the menu"). The phone runs here do the same before every tap.
    await page.evaluate(() => document.addEventListener('mousedown', (e) => { const a = (e.target as Element).closest?.('[data-testid=account-menu-panel] a'); if (a) { e.preventDefault(); (a.closest('[tabindex]') as HTMLElement | null)?.focus(); } }, true));
    await page.getByTestId('account-menu-button').first().click();
    await expect(page.locator('[data-testid=account-menu-panel] .hd-more__head')).toHaveText(['Go to', 'Create', 'Help', 'Account']);
  }
  const hrefs = await page.locator(sel).evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.length).toBeGreaterThanOrEqual(4);
  for (const href of hrefs) {
    await page.goto('/admin/sales-leads', { waitUntil: 'networkidle' });
    if (phone) await page.evaluate(() => document.addEventListener('mousedown', (e) => { const a = (e.target as Element).closest?.('[data-testid=account-menu-panel] a'); if (a) { e.preventDefault(); (a.closest('[tabindex]') as HTMLElement | null)?.focus(); } }, true));
    await page.getByTestId(`${menu}-button`).first().click();
    await page.locator(`${sel}[href="${href}"]`).click();
    const want = new URL(href, 'http://x').pathname;
    // Record a payment opens the money page (its address moves on), every other item its own address
    await page.waitForURL((u) => u.pathname !== '/admin/sales-leads' && (u.pathname === want || want === '/admin/payments'), { timeout: 45_000 });
    await expect(page.getByTestId(`${menu}-panel`).first()).toBeHidden();
  }
  await page.context().close();
  // REQ-1239: field staff tap Upload a receipt on Today itself (only the address changes there): the receipt form opens, and again after closing it
  const field = await mkPerson(sql, 'Tf Field', ['field']);
  const fp = await newPage(browser, phone);
  await signIn(fp, field.email);
  await fp.goto('/staff/field', { waitUntil: 'networkidle' });
  for (let i = 0; i < 2; i++) {
    await fp.getByTestId(`${menu}-button`).first().click();
    await fp.locator(`[data-testid=${menu}-panel] a[href="/staff/field?add=money"]`).click();
    await expect(fp.getByTestId('add-sheet')).toContainText('Money spent', { timeout: 15_000 });
    await fp.getByTestId('add-sheet').getByRole('button', { name: 'Close' }).click();
    await fp.waitForURL((u) => !u.search, { timeout: 15_000 });
  }
  await fp.context().close();
  await sql.end();
  // REQ-143 and REQ-325 (second pass, Dec 19): Admin and staff bars are one row of at most six at 320, 375 and 1440, no sideways scroll
  for (const [who, path] of [[admin, '/admin/sales-leads'], [staff, '/staff']] as const) {
    for (const width of [320, 375, 1440]) {
      const c = await browser.newContext({ viewport: { width, height: width < 600 ? 740 : 900 }, baseURL: test.info().project.use.baseURL });
      const pg = await c.newPage();
      await signIn(pg, who.email);
      await pg.goto(path, { waitUntil: 'networkidle' });
      const row = pg.locator('.adm__who .gd-frame-links > :is(.hd-act, .hd-more):visible');
      const n = await row.count();
      expect(n, `${path} at ${width}: buttons on the bar`).toBeGreaterThan(0);
      expect(n, `${path} at ${width}: buttons on the bar`).toBeLessThanOrEqual(6);
      expect(new Set(await row.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size, `${path} at ${width}: one row`).toBe(1);
      expect(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} at ${width}: no sideways scroll`).toBe(true);
      await c.close();
    }
  }
});
