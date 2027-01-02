import 'server-only';
import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { rpc } from '@/lib/db/repo';
import { endSuspendedPay, grantSuspendedPay, suspendedPay, SUSPENDED_PAY } from '@/server/suspended-pay';
import { rolesOf, VA_FN_COOKIE } from '@/server/door';
import { landingFor } from '@/server/portals';
import { LAST_PORTAL_COOKIE } from '@/features/access/roles';
import { VIEW_AS_COOKIE, VIEW_AS_UI_COOKIE } from '@/lib/security/view-as-guard';

/** After the password or the texted code: the second step when the person enrolled one (or must, as staff with the
 *  switch on), then the page asked for, or their portal (the "Choose a portal" page when they have several). */
export async function afterSignIn(userId: string, next: string | null): Promise<string> {
  const a = await auth();
  // 1060: every sign-in is recorded (the staff list's last sign-in); a staff account locked for inactivity goes no further
  const s = (await rpc('server_signed_in', { p_user: userId }, { role: 'service_role' }).catch(() => null)) as unknown as { inactive_locked?: boolean } | null;
  if (s?.inactive_locked) {
    // r48 CM (3113): straight to the restore request (its link, as in the suspension email)
    const to = await restoreLink(userId);
    // REQ-1272 (8014): still owed money: the one page for their bank account, without a session. An account with a second
    // step keeps the restore request only, since that step needs the session.
    const secondStep = await a.mfaFactors().then((l) => l.some((f) => f.verified), () => true);
    const owed = !secondStep && !!(await suspendedPay(userId));
    await a.signOut().catch(() => undefined);
    if (owed) { await grantSuspendedPay(userId); return SUSPENDED_PAY; }
    return to ?? '/sign-in?locked=inactivity';
  }
  const roles = await rolesOf(userId);
  const home = next ?? landingFor(roles, (await cookies()).get(LAST_PORTAL_COOKIE)?.value);
  // a failed read asks for the second step: it never lets someone who has one skip it
  const secondStep = await a.mfaFactors().then((l) => l.some((f) => f.verified), () => true);
  if (secondStep) return `/two-step?next=${encodeURIComponent(home)}`;
  if (roles.staff && roles.two_step_required) return `/two-step/setup?next=${encodeURIComponent(home)}`;
  return home;
}

/** The page where a suspended staff member asks for their access back, or null when they are not suspended. */
export async function restoreLink(userId: string): Promise<string | null> {
  const t = (await rpc('server_staff_restore_token', { p_user: userId }, { role: 'service_role' }).catch(() => null)) as unknown as string | null;
  return t ? `/staff-restore?t=${encodeURIComponent(t)}` : null;
}

/** REQ-556 (7030): why a staff account is suspended or ended, for the person themselves: by their id or by the restore link's
 *  token. Null when the account is neither, or the read fails. */
export type StaffAccessReason = { state: 'locked' | 'ended'; reason: string; since: string | null };
export async function staffAccessReason(by: { user: string } | { token: string }): Promise<StaffAccessReason | null> {
  const args = 'user' in by ? { p_user: by.user } : { p_token: by.token };
  return ((await rpc('server_staff_access_reason', args, { role: 'service_role' }).catch(() => null)) as unknown as StaffAccessReason | null) ?? null;
}

/** The cookies that belong to one session in a browser: a view-as and the assistant's chosen function. */
export async function clearSessionCookies(all: boolean) {
  try {
    const jar = await cookies();
    for (const n of [VIEW_AS_COOKIE, VIEW_AS_UI_COOKIE, ...(all ? [VA_FN_COOKIE] : [])]) if (jar.get(n)) jar.delete(n);
    await endSuspendedPay();
  } catch { /* read-only context */ }
}

/** The sign-in the sign-in page opens on, on this device (phone or email); readable by the page's script. */
export const SIGN_IN_PREF_COOKIE = 'cc-signin';
export async function rememberSignIn(method: 'phone' | 'email') {
  try { (await cookies()).set(SIGN_IN_PREF_COOKIE, method, { httpOnly: false, sameSite: 'lax', path: '/', maxAge: 365 * 86400 }); } catch { /* read-only context */ }
}
