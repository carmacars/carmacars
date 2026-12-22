// The people the app's local checks sign in as (crash-test.mjs, sim-tour.mjs): one of each portal, in the local database only.
import { createRequire } from 'node:module';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DB = process.env.DATABASE_URL ?? '';
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) { console.error('DATABASE_URL must be a local database'); process.exit(2); }
const postgres = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web/package.json'))('postgres');
export const sql = postgres(DB, { max: 1, onnotice: () => {} });
export const PW = 'correct horse battery staple';
const va = (f) => ({ roles: ['va'], start: '/staff', make: (id) => sql`insert into staff_profiles (user_id, staff_type, va_function, is_active) values (${id}, 'va', ${f}, true)` });
export const PEOPLE = {
  public: { start: '/' },
  admin: { roles: ['admin'], start: '/admin' },
  renter: { seeded: 'renter', start: '/account' },
  owner: { seeded: 'owner', start: '/owner' },
  investor: { seeded: 'investor', start: '/investor' },
  cs: va('cs'), sales: va('sales'), finance: va('finance'), fleet: va('fleet'),
  field: { roles: ['field'], start: '/staff/field', make: (id) => sql`insert into staff_profiles (user_id, staff_type, field_function, is_active) values (${id}, 'field', 'driver', true)` }
};
function hashOf(pw) { const s = randomBytes(16); return `scrypt$${s.toString('base64')}$${scryptSync(pw, s, 64).toString('base64')}`; }
const signInWith = (id, email) => sql`insert into local_auth.users (id, email, password_hash, email_confirmed_at) values (${id}, ${email}, ${hashOf(PW)}, now()) on conflict (id) do update set password_hash = excluded.password_hash`;
const MOST = {
  renter: () => sql`select u.id, u.email from users u join renters r on r.user_id = u.id join bookings b on b.renter_id = r.id group by 1, 2 order by count(*) desc limit 1`,
  owner: () => sql`select u.id, u.email from users u join owners o on o.user_id = u.id join vehicles v on v.owner_id = o.id group by 1, 2 order by count(*) desc limit 1`,
  investor: () => sql`select u.id, u.email from users u join user_roles r on r.user_id = u.id and r.role = 'investor' limit 1`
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
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${`Crash ${who}`})`;
  for (const r of w.roles) await sql`insert into user_roles (user_id, role) values (${id}, ${r})`;
  await signInWith(id, email);
  if (w.make) await w.make(id);
  return email;
}
// one page of each kind is enough: ids, numbers and filter values are dropped from the address
export const pattern = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/\/(?:[A-Z]{2}-?)?\d[\w-]*/g, '/:n').replace(/=([^&]*)/g, '=');
