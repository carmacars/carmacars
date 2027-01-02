import 'server-only';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { readToken, signToken } from '@/server/links';
import type { PayeeSummary } from '@/features/staff/pay-details';

// REQ-1272 (8014): a suspended staff member still owed money adds the bank account it goes to. They are not signed in: once
// the password (or code) is right, sign-in ends the session and sets this signed, httpOnly pass, which opens one page
// (/suspended-pay) for 15 minutes, until Done or the next sign-in. The database decides on every read and save whether the page is for them.
const COOKIE = 'cc-suspended-pay';
const TTL_S = 15 * 60;
export const SUSPENDED_PAY = '/suspended-pay';
export type SuspendedPay = PayeeSummary & { /** no account the pay can go to is on file: one may be added */ can_save: boolean };

export async function suspendedPay(user: string): Promise<SuspendedPay | null> {
  return ((await rpc('server_suspended_pay', { p_user: user }, { role: 'service_role' }).catch(() => null)) as unknown as SuspendedPay | null) ?? null;
}

export async function grantSuspendedPay(user: string): Promise<void> {
  (await cookies()).set(COOKIE, await signToken('suspended-pay', { u: user }, TTL_S), {
    httpOnly: true, secure: env().NEXT_PUBLIC_APP_URL.startsWith('https:'), sameSite: 'lax', path: SUSPENDED_PAY, maxAge: TTL_S });
}

export async function endSuspendedPay(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: SUSPENDED_PAY });
}

/** The person whose pass this is, or null. */
export async function suspendedPayUser(): Promise<string | null> {
  const p = await readToken<{ u: string }>('suspended-pay', (await cookies()).get(COOKIE)?.value);
  return typeof p?.u === 'string' ? p.u : null;
}
