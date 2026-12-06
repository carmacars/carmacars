import type { Page } from '@playwright/test';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { acceptCookies, db } from './helpers';

// One signed-in person per portal, for the specs that look at every portal (pull to refresh, "view as", response
// budget, Calls tab). Each person has a password in the local sign-in store, as the other specs make them.
export const PW = 'correct horse battery';
export type Who = 'renter' | 'owner' | 'admin' | 'cs' | 'sales' | 'fleet' | 'finance' | 'field';
export interface Person { id: string; email: string; who: Who; home: string }
const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`; };
const HOME: Record<Who, string> = { renter: '/account', owner: '/owner', admin: '/admin', cs: '/staff', sales: '/staff', fleet: '/staff', finance: '/staff', field: '/staff' };

export async function mkPerson(sql: ReturnType<typeof db>, who: Who, tag = 'ppl'): Promise<Person> {
  const id = randomUUID(); const email = `${who}.${tag}.${Date.now()}.${randomBytes(3).toString('hex')}@example.test`;
  const name = { renter: 'Riley Renter', owner: 'Olive Owner', admin: 'Ada Admin', cs: 'Cass Support', sales: 'Sam Sales', fleet: 'Flo Fleet', finance: 'Finn Finance', field: 'Fay Field' }[who];
  await sql`insert into local_auth.users (id, email, password_hash) values (${id}, ${email}, ${hash(PW)})`;
  if (who === 'renter') {
    await sql`select public.register_account(${id}, ${email}, ${name}, null)`;
    await sql`insert into renters (user_id, legal_name, email, mobile, date_of_birth) values (${id}, ${name}, ${email}, '+14165550142', '1990-05-05') on conflict (user_id) do nothing`;
    return { id, email, who, home: HOME[who] };
  }
  await sql`insert into users (id, email, full_name) values (${id}, ${email}, ${name})`;
  const role = who === 'admin' ? 'admin' : who === 'owner' ? 'owner' : who === 'field' ? 'field' : 'va';
  await sql`insert into user_roles (user_id, role) values (${id}, ${role}::app_role)`;
  if (role === 'va') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, va_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'va', ${who}::va_function)`;
  if (role === 'field') await sql`insert into staff_profiles (user_id, home_address, home_postal_code, staff_type, field_function) values (${id}, '1 Test Lane, Testville', 'X9X 9X9', 'field', 'driver')`;
  if (role === 'owner') await sql`insert into owners (user_id, owner_type, legal_name, status, email) values (${id}, 'individual', ${name}, 'active', ${email})`;
  return { id, email, who, home: HOME[who] };
}

export async function signInAs(page: Page, p: Person | { email: string }) {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await acceptCookies(page);
  await page.locator('input[type="email"]').fill(p.email);
  await page.locator('input[type="password"]').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 20_000 });
}
