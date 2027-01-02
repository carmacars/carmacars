import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth, type SessionUser } from '@/lib/auth';
import { DbError, rpc } from '@/lib/db/repo';
import { friendlyDbError } from '@/lib/db/friendly';
import type { Json } from '@/lib/db/types';
import { currentUser } from '@/server/portal/data';
import { viewAs, ViewAsReadOnly } from '@/server/view-as';
import { AGREEMENT_OPEN, ONBOARDING_OPEN, SIGN_FIRST_OPEN, requiredFor } from '@/features/academy/gate';

// The one door for staff and investors (migration 0031): every call carries the signed-in user and the
// assurance level of their session (aal2 after the second factor). The database makes them the acting
// user, refuses a staff session without the second factor while require_staff_two_step is on, and
// checks what each role may read and do.
const SR = { role: 'service_role' as const };
export type Call = 'roles' | 'admin_list' | 'admin_read' | 'admin_save' | 'admin_do' | 'va_list' | 'va_read' | 'va_do' | 'field_read' | 'field_do' | 'investor_read' | 'investor_do' | 'ops_read' | 'ops_do' | 'pulse_read';
export interface Roles { admin: boolean; va: 'finance' | 'fleet' | 'cs' | 'sales' | 'growth' | null; va_functions?: Array<'finance' | 'fleet' | 'cs' | 'sales' | 'growth'>;
  /** every staff function held, field work included (0197) */ functions?: Array<'finance' | 'fleet' | 'cs' | 'sales' | 'growth' | 'field'>; sales_work_mode?: 'in_person' | 'remote' | null; field: boolean; owner: boolean; renter: boolean; investor: boolean; staff: boolean; two_step_required: boolean; name: string | null;
  /** 0324: the greeting name (Settings > My profile), else the account's name */ greeting?: string | null;
  /** the academy gate is on and this staff member has not passed their paths yet (0207) */ academy_locked?: boolean;
  /** 1060: the academy passed, the staff agreement not signed yet: Welcome, the profile and the documents to sign only */ agreement_locked?: boolean;
  /** 1060: locked after days without a sign-in, until an Admin unlocks it */ inactive_locked?: boolean; preferred_name?: string | null;
  /** 1151: not fully onboarded (academy, agreement, WhatsApp): Welcome and the onboarding screens only; the database refuses the rest */ onboarding_locked?: boolean;
  /** 1151: the onboarding step now */ onboarding_step?: 'academy' | 'agreement' | 'whatsapp' | 'done';
  /** 5171: sections to pass before continuing an area of the staff portal (stuck there) */ academy_required?: Array<{ area: string; href: string; title: string }>;
  /** 0931: a field person who asked to do sales too, and whether the Sales path is passed (the Sales function then held) */ sales_opt_in?: boolean; sales_ready?: boolean;
  /** 5201 (REQ-131): marked a manager by an Admin, and the size of their team */ manager?: boolean; team_size?: number;
  /** 6684 (REQ-1114): access ended, still owed money or paid in the last year: My pay (/staff/my-pay) only; payee_owed: something is still owed (7572) */ payee_only?: boolean; payee_owed?: boolean }

export async function sessionAal(): Promise<'aal1' | 'aal2' | null> {
  return (await auth()).assurance();
}

/** The function an assistant who covers several chose to work in (the switcher; migration 0033). The
 *  database accepts it only if it is one of theirs (app.va_active_fn). */
export const VA_FN_COOKIE = 'cc-va-fn';
async function chosenFunction(): Promise<string | null> {
  // viewing an assistant's portal as an Admin: the function chosen for the view
  const v = await viewAs();
  if (v) return v.fn;
  try { return (await cookies()).get(VA_FN_COOKIE)?.value ?? null; } catch { return null; }
}

// A read asked twice in one render (the frame's counts and the page, both reading the dashboard) goes to the
// database once: React's cache() for the request, keyed by the call as text. Writes are never cached.
const READS = new Set<Call>(['roles', 'admin_list', 'admin_read', 'va_list', 'va_read', 'field_read', 'investor_read', 'ops_read', 'pulse_read']);
const cachedRead = cache(async (key: string): Promise<unknown> => {
  const a = JSON.parse(key) as { p_user: string; p_aal: string; p_call: string; p_name: string; p: Json };
  return rpc('door', a, SR);
});

export async function door<T = Record<string, unknown>>(userId: string, call: Call, name: string | null, p: Record<string, unknown> = {}, aal?: 'aal1' | 'aal2' | null): Promise<T> {
  // viewing as this person: their reads only; any action for them is refused (src/server/view-as.ts)
  if (!READS.has(call)) { const v = await viewAs(); if (v && v.target.id === userId) throw new ViewAsReadOnly(); }
  const level = aal === undefined ? await sessionAal() : aal;
  let args = p;
  if (call.startsWith('va_') && !('_va' in p)) { const fn = await chosenFunction(); if (fn) args = { ...p, _va: fn }; }
  const a = { p_user: userId, p_aal: level ?? '', p_call: call, p_name: name ?? '', p: args as unknown as Json };
  try {
    if (READS.has(call)) return (await cachedRead(JSON.stringify(a))) as T;
    return (await rpc('door', a, SR)) as unknown as T;
  } catch (e) { throw friendly(e, call, name); }
}

// A raw database error (a constraint, a cast, a timeout) becomes a plain sentence with a reference; the original is
// logged with it (src/lib/db/friendly.ts, 0151). The database's own refusals pass through as written.
function friendly(e: unknown, call: Call, name: string | null): unknown {
  if (!(e instanceof Error)) return e;
  const f = friendlyDbError(e as Error & { code?: unknown }, { call, name });
  return f === e ? e : new DbError(f.message, 'friendly');
}

const myRoles = cache(async (userId: string) => (await rpc('my_roles', { p_user: userId }, SR)) as unknown as Roles);
export async function rolesOf(userId: string): Promise<Roles> {
  const r = { ...(await myRoles(userId)) };
  const fn = r.va ? await chosenFunction() : null;
  if (fn && r.va_functions?.includes(fn as Roles['va'] & string)) r.va = fn as Roles['va'];
  return r;
}

/** Staff pages: signed in, the role, and the second factor when the switch is on (or the person enrolled). */
export async function requireStaff(kind: 'va' | 'field', next: string): Promise<{ user: SessionUser; roles: Roles }> {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const roles = await rolesOf(user.id);
  // suspended (8028): no staff role is left to check, so the reason comes first
  if (roles.inactive_locked) redirect('/sign-in?locked=inactivity');
  // one staff portal (0197): a person with field work only opens on their jobs; anyone else without the function is told so
  if (kind === 'va' ? !roles.va : !roles.field) redirect(kind === 'va' && roles.field && (next === '/staff' || next === '/va') ? '/staff/field' : '/staff/no-access');
  if (roles.two_step_required && (await sessionAal()) !== 'aal2') redirect(`/two-step?next=${encodeURIComponent(next)}`);
  // the academy gate (0207; on since 0731): until their paths are passed (or an Admin waived it, 0802), the academy, the
  // guide, the profile and Welcome (their onboarding checklist) only; a held person lands on Welcome
  // r48 FE (3198): the staff agreement first, then the academy (agreement, academy, WhatsApp, approval)
  if (roles.agreement_locked) { if (!SIGN_FIRST_OPEN.test(next)) redirect('/staff/welcome'); }
  // the owner (Nov 27 15:05): held by the academy, the academy and the onboarding pages (agreement, documents, pay details) only
  else if (roles.academy_locked && !AGREEMENT_OPEN.test(next)) redirect('/staff/academy');
  // 1151: then the WhatsApp groups; nothing else opens until all three are done (the database holds the same line)
  if (roles.onboarding_locked && !ONBOARDING_OPEN.test(next)) redirect('/staff/welcome');
  // 5171: stuck on a page: its academy section first, then that area opens again
  // (never while the agreement is unsigned: the academy does not open to them yet, so the section would be a dead end)
  const req = roles.agreement_locked ? null : requiredFor(roles.academy_required, next);
  if (req) redirect(`${req.href}?required=1`);
  return { user, roles };
}

export async function requireInvestor(next: string): Promise<{ user: SessionUser; roles: Roles }> {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const roles = await rolesOf(user.id);
  if (!roles.investor) redirect('/investor/no-access');
  return { user, roles };
}
