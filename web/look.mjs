import { createRequire } from 'node:module';
import postgres from 'postgres'; import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
const { chromium } = createRequire(import.meta.url)('playwright');
const sql = postgres('postgresql://postgres@127.0.0.1:54322/fs_site', { max: 1, onnotice() {} });
const salt = randomBytes(16); const PW = 'correct horse battery'; const h = `scrypt$${salt.toString('base64')}$${scryptSync(PW, salt, 64).toString('base64')}`;
const id = randomUUID(), email = `ask.${Date.now()}@example.test`;
await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${h})`;
await sql`insert into users (id, email, full_name) values (${id}, ${email}, 'Ada Admin')`; await sql`insert into user_roles (user_id, role) values (${id}, 'admin')`;
await sql`delete from agent_questions`;
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }); const B = 'http://localhost:3107'; const log = (...a) => console.log(...a);
const bk = (await sql`select b.id, b.booking_number from bookings b order by b.created_at desc limit 1`)[0];
let n = 0; const ask = async (title, over = {}) => { const e = (await sql`insert into agent_escalations ${sql({ role: 'sales', source: 'staff', title, priority: 3 })} returning id`)[0].id;
  return (await sql`insert into agent_questions ${sql({ escalation_id: e, agent_role: 'sales', matter: 'look:' + title + Date.now() + n++, audience: 'admin', title, who: bk.booking_number + ', Dana Sample, 2024 GMC Yukon', entity: 'booking', entity_id: bk.id, booking_id: bk.id, body: 'Dana wants the car one more day, until Jan 4, 3:00 pm. The next renter picks it up that day at 5:00 pm.', advice: 'Say yes. Two hours is enough for the cleaning.', options: sql.json([{ key: 'o1', label: 'Yes, one more day', recommended: true, note: 'Dana gets the price and pays now.' }, { key: 'o2', label: 'No, back on Jan 3' }, { key: 'own', label: "I'll handle it" }]), ...over })} returning id`)[0].id; };
const open = async (w) => { const c = await b.newContext({ viewport: { width: w, height: w < 500 ? 740 : 900 } }); const p = await c.newPage(); p.on('pageerror', (e) => log('PAGEERROR', w, String(e).slice(0, 200)));
  await p.goto(`${B}/sign-in?next=/admin/no-access`); await p.waitForTimeout(2500); await p.getByRole('button', { name: 'Necessary only' }).click({ timeout: 4000 }).catch(() => {});
  await p.locator('input[type="email"]').fill(email); await p.locator('input[type="password"]').fill(PW); await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 40000 }); return p; };
const a = await open(375), d = await open(1440);
const q1 = await ask('Can Dana keep the Yukon one day longer?');
await Promise.all([a, d].map((p) => p.goto(`${B}/admin/shift-claims`, { timeout: 60000 })));
for (const [p, n] of [[a, 375], [d, 1440]]) { await p.getByTestId('ask-full').getByTestId('ask-card').waitFor({ timeout: 30000 }); await p.screenshot({ path: `/tmp/shots/ask-${n}.png` }); log(n, 'overflow', await p.evaluate(() => { const e = document.querySelector('.ask-full'); return e.scrollWidth - e.clientWidth; })); }
await a.getByTestId('ask-o1').click(); await a.getByTestId('ask-full').getByTestId('ask-card').waitFor({ state: 'detached', timeout: 15000 }); log('answered on the phone', (await sql`select status, answer_key from agent_questions where id = ${q1}`)[0]);
await d.evaluate(() => window.dispatchEvent(new Event('cc:error'))); await d.getByTestId('ask-full').getByTestId('ask-card').waitFor({ state: 'detached', timeout: 15000 }); log('closed on the other screen; toast:', await d.getByText('Somebody else answered it.').isVisible().catch(() => false));
// typing: the bar, then full when done
await d.goto(`${B}/admin/renters`, { timeout: 60000 }); const box = d.locator('input[type="search"]:visible').first(); await box.fill('half typed'); await box.focus();
const w = Date.now(); const q2 = await ask('Lower the Tucson to $65 a day?', { who: null, body: null, advice: null }); await d.waitForTimeout(500);
await d.getByTestId('ask-bar').waitFor({ timeout: 70000 }); await d.screenshot({ path: '/tmp/shots/askbar-1440.png' }); log('typing: bar, text kept', await box.inputValue()); await box.fill(''); await box.blur(); await d.getByTestId('ask-full').getByTestId('ask-card').waitFor({ timeout: 8000 }); log('opens when done'); const r = await d.evaluate(async () => (await (await fetch('/api/staff/ask')).json()).questions.length); log('open', r);
await a.goto(`${B}/admin/ask?q=${q2}`, { timeout: 60000 }); await a.waitForTimeout(1500); await a.screenshot({ path: '/tmp/shots/askpage-375.png' }); log('page: overlay hidden', !(await a.getByTestId('ask-full').isVisible()));
await d.goto(`${B}/admin/ask?q=${q1}`, { timeout: 60000 }); await d.waitForTimeout(800); await d.screenshot({ path: '/tmp/shots/asksettled-1440.png' });
await sql`update agent_questions set status = 'ended' where status = 'open'`; await sql.end(); await b.close();
