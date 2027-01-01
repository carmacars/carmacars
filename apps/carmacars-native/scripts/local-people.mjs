// The people the app's local checks sign in as (crash-test.mjs, sim-tour.mjs): one of each portal, in the local database only.
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DB = process.env.DATABASE_URL ?? '';
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) { console.error('DATABASE_URL must be a local database'); process.exit(2); }
const postgres = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web/package.json'))('postgres');
export const sql = postgres(DB, { max: 1, onnotice: () => {} });
export const PW = 'correct horse battery staple';
const va = (f) => ({ roles: ['va'], start: '/staff', make: (id) => sql`insert into staff_profiles (user_id, staff_type, va_function, is_active) values (${id}, 'va', ${f}, true)` });
// with a signed agreement, an investment that earns and two Returns, so every investor page has something to show
const investor = async (id) => {
  const [v, dc, dd, ag, iv] = Array.from({ length: 5 }, () => randomUUID()); const day = (months, d = 15) => { const t = new Date(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + months, d)).toISOString().slice(0, 10); };
  await sql`insert into investors (id, user_id, legal_name, investor_type, status, email) select ${v}, ${id}, 'Sample Investor', 'individual', 'active', email from users where id = ${id}`;
  await sql`insert into documents (id, kind, storage_bucket, storage_path) values (${dc}, 'other', 'documents', ${`x/${dc}.pdf`}), (${dd}, 'other', 'documents', ${`x/${dd}.pdf`})`;
  await sql`insert into investment_agreements (id, investor_id, agreement_number, status, schedule_c_document_id, schedule_d_document_id, exemption_category, legal_advice_choice) values (${ag}, ${v}, ${`IA-${ag.slice(0, 6)}`}, 'signed', ${dc}, ${dd}, 'accredited_investor', 'declined')`;
  await sql`insert into investments (id, investor_id, agreement_id, is_initial, principal_cents, yearly_bps, investment_date, lockup_end_date) values (${iv}, ${v}, ${ag}, true, 2500000, 1200, ${day(-11, 5)}, ${day(-5, 5)})`;
  for (const m of [-4, -3]) await sql`insert into investment_returns (investment_id, return_month, opening_invested_cents, yearly_bps, days_earning, days_in_month, return_cents, disposition, payment_date, closing_invested_cents) values (${iv}, ${day(m, 1)}, 2500000, 1200, 30, 30, 24658, 'pay', ${day(m + 1, 15)}, 2500000)`;
};
export const PEOPLE = {
  public: { start: '/' },
  admin: { roles: ['admin'], start: '/admin' },
  renter: { seeded: 'renter', start: '/account' },
  owner: { seeded: 'owner', start: '/owner' },
  // an investor is a row in investors, not a role
  investor: { roles: [], start: '/investor', make: investor },
  cs: va('cs'), sales: va('sales'), finance: va('finance'), fleet: va('fleet'),
  field: { roles: ['field'], start: '/staff/field', make: (id) => sql`insert into staff_profiles (user_id, staff_type, field_function, is_active) values (${id}, 'field', 'driver', true)` }
};
function hashOf(pw) { const s = randomBytes(16); return `scrypt$${s.toString('base64')}$${scryptSync(pw, s, 64).toString('base64')}`; }
const signInWith = (id, email) => sql`insert into local_auth.users (id, email, password_hash, email_confirmed_at) values (${id}, ${email}, ${hashOf(PW)}, now()) on conflict (id) do update set password_hash = excluded.password_hash`;
const MOST = {
  renter: () => sql`select u.id, u.email from users u join renters r on r.user_id = u.id join bookings b on b.renter_id = r.id group by 1, 2 order by count(*) desc limit 1`,
  owner: () => sql`select u.id, u.email from users u join owners o on o.user_id = u.id join vehicles v on v.owner_id = o.id group by 1, 2 order by count(*) desc limit 1`
};
/** a person who has data to show: the seeded one with the most (their local password is set here), else a new one */
export async function account(who) {
  const w = PEOPLE[who];
  if (w.seeded) {
    const [u] = await MOST[w.seeded]();
    if (u) { await signInWith(u.id, u.email); return u.email; }
    w.roles = [w.seeded];
  }
  const id = randomUUID();
  const email = `crash.${who}.${Date.now()}@example.test`;
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Sample ${who}`})`;
  for (const r of w.roles) await sql`insert into user_roles (user_id, role) values (${id}, ${r})`;
  await signInWith(id, email);
  if (w.make) await w.make(id);
  return email;
}
// one page of each kind is enough: ids, numbers and filter values are dropped from the address
export const pattern = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/\/(?:[A-Z]{2}-?)?\d[\w-]*/g, '/:n').replace(/=([^&]*)/g, '=');

// the app's own screens of a portal (files under app/ with no [id] in their address): no page links to them by a site address
const FOLDERS = { public: ['info', 'list-your-car', 'book'], renter: ['account', 'trip'], owner: ['owner', 'account'], investor: ['investor'], admin: ['settings', 'account'], field: ['field', 'settings'], sales: ['sales', 'settings'] };
export async function ownScreens(who) {
  // the renter's trip screens (Sign, Pay, Extend, Return) are opened on one of their bookings
  const trip = who === 'renter' ? (await MOST.renter())[0] : null;
  const [b] = trip ? await sql`select b.booking_number as n from bookings b join renters r on r.id = b.renter_id where r.user_id = ${trip.id} order by b.booking_number limit 1` : [];
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../app');
  return (FOLDERS[who] ?? ['settings']).flatMap((f) => readdirSync(path.join(root, f), { recursive: true }).map(String).filter((x) => x.endsWith('.tsx') && !/[[_+]/.test(b ? x.replace(/^\[number\]\//, '') : x))
    .map((x) => `app:/${f}/${x.replace(/\.tsx$/, '').replace(/\/?index$/, '')}`.replace('[number]', b?.n ?? '').replace(/\/$/, '')));
}
