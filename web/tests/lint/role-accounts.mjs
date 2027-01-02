// Who the page audits sign in as, and how (crawl-roles.mjs, response-budget.mjs). Local stack only: a known password is put
// in local_auth for the richest seeded account of each role, and a role nobody has yet gets a bare account.
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';

const PW = 'crawl-roles password 1';
const hash = (pw) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };

export async function pick(sql, role, fresh = false) {
  const no2fa = sql`and not exists (select 1 from local_auth.factors f where f.user_id = u.id and f.verified_at is not null)`;
  const q = {
    renter: sql`select u.id, u.email from users u join renters r on r.user_id = u.id where true ${no2fa}
                order by (select count(distinct b.status) from bookings b where b.renter_id = r.id) desc, (select count(*) from bookings b where b.renter_id = r.id) desc limit 1`,
    owner: sql`select u.id, u.email from users u join owners o on o.user_id = u.id where true ${no2fa}
               order by (select count(*) from owner_statements s where s.owner_id = o.id) desc, (select count(*) from vehicles v where v.owner_id = o.id) desc limit 1`,
    investor: sql`select u.id, u.email from users u join investors i on i.user_id = u.id where true ${no2fa}
                  order by (select count(*) from investments x where x.investor_id = i.id) desc limit 1`,
    admin: sql`select u.id, u.email from users u join user_roles r on r.user_id = u.id and r.role = 'admin' where u.status = 'active' ${no2fa}
               order by u.created_at limit 1`,
    field: sql`select u.id, u.email from users u join staff_profiles p on p.user_id = u.id and p.staff_type = 'field' where p.is_active ${no2fa}
               and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'field')
               order by (select count(*) from field_jobs j where j.assigned_to = u.id) desc limit 1`
  };
  // (a staff profile whose sign-in lost its role, as a test's clean-up leaves it, is not that role's portal)
  const va = /^va_(cs|finance|fleet|sales)$/.exec(role)?.[1];
  const rows = va
    ? await sql`select u.id, u.email from users u join staff_profiles p on p.user_id = u.id and p.staff_type = 'va' and p.va_function = ${va}::va_function
                where p.is_active and coalesce(array_length(p.cover_functions, 1), 0) = 0 ${no2fa}
                  and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'va')
                order by (select count(*) from tasks t where t.assigned_to = u.id) desc limit 1`
    : await q[role];
  // a fresh stack (CI before any end-to-end run) may have no account of a role: make a bare one
  if (!rows[0] || fresh) rows.splice(0, 1, await create(sql, role, va));
  const { id, email } = rows[0];
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})
            on conflict (id) do update set password_hash = excluded.password_hash, email = excluded.email`;
  return { id, email };
}

async function create(sql, role, va) {
  const id = randomUUID(); const email = `crawl-${role.replace('_', '-')}-${Date.now()}@example.test`;
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  await sql`select public.register_account(${id}, ${email}, ${'Crawl ' + role}, null)`;
  if (role !== 'renter') await sql`delete from user_roles where user_id = ${id} and role = 'renter'`;
  if (role === 'owner') { await sql`insert into user_roles (user_id, role) values (${id}, 'owner') on conflict do nothing`; await sql`insert into owners (user_id, owner_type, legal_name, status, email) values (${id}, 'individual', 'Crawl Owner', 'active', ${email})`; }
  if (role === 'investor') { await sql`insert into investors (user_id, legal_name, investor_type, status, email) values (${id}, 'Crawl Investor', 'individual', 'active', ${email})`; }
  if (role === 'admin') await sql`insert into user_roles (user_id, role) values (${id}, 'admin') on conflict do nothing`;
  if (va) { await sql`insert into user_roles (user_id, role) values (${id}, 'va') on conflict do nothing`; await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function, is_active) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', ${va}::va_function, true)`; }
  if (role === 'field') { await sql`insert into user_roles (user_id, role) values (${id}, 'field') on conflict do nothing`; await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, field_function, is_active) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'field', 'driver', true)`; }
  return { id, email };
}

export const HOME = { anon: '/', renter: '/account', owner: '/owner', investor: '/investor', admin: '/admin', field: '/staff/field', va_cs: '/staff', va_finance: '/staff', va_fleet: '/staff', va_sales: '/staff' };

export async function signIn(page, base, who, home) {
  await page.goto(base + '/sign-in', { waitUntil: 'networkidle' });
  const nec = page.getByRole('button', { name: 'Necessary only' }).first();
  if (await nec.isVisible().catch(() => false)) await nec.click();
  await page.locator('input[type="email"]').fill(who.email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname.startsWith(home), { timeout: 30_000 });
}
