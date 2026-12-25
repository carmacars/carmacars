'use server';
import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { env } from '@/lib/env';
import { KIOSK_COOKIE } from '@/lib/edge/portal-gate';
import { SRC_COOKIE } from '@/lib/track/source';
import { PARTNER_COOKIE } from '@/features/partner-crm/feed-key';
import type { ActionResult } from '@/features/forms/schemas';
import type { InPersonBoard } from '@/features/kiosk/board';
import { clearSessionCookies } from '@/server/after-sign-in';
import { PENDING_COOKIE } from '@/server/capture';
import { rolesOf, sessionAal } from '@/server/door';
import { inPersonBoard, KIOSK_TTL_S, kioskPass, newKioskPass } from '@/server/kiosk';
import { realUser } from '@/server/portal/data';

// Customer tablet mode on the website (REQ-1306): start signs this device out, so nothing of the staff member is left on it;
// leaving needs the staff member's own sign-in.
async function staff(): Promise<{ id: string; admin: boolean } | null> {
  const u = await realUser();
  if (!u) return null;
  const r = await rolesOf(u.id);
  if (r.two_step_required && (await sessionAal()) !== 'aal2') return null;
  return r.admin || r.va ? { id: u.id, admin: !!r.admin } : null;
}

export async function startKiosk(): Promise<ActionResult> {
  const s = await staff();
  // on a tablet already in the mode, a staff sign-in left before its second step is signed out too: the pass stays
  const pass = s ? await newKioskPass(s.id) : null;
  if (!pass && !(await kioskPass())) return { ok: false, code: 'sign_in', message: 'Sign in with your staff account first.' };
  await clearSessionCookies(true);
  await (await auth()).signOut();
  const jar = await cookies();
  if (pass) jar.set(KIOSK_COOKIE, pass, { httpOnly: true, secure: env().NEXT_PUBLIC_APP_URL.startsWith('https:'), sameSite: 'lax', path: '/', maxAge: KIOSK_TTL_S });
  // what this browser kept as a visitor belongs to nobody the tablet is handed to
  for (const n of ['cc_vid', 'cc-ref', PENDING_COOKIE, PARTNER_COOKIE, SRC_COOKIE]) if (jar.get(n)) jar.delete(n);
  return { ok: true, data: null };
}

/** A customer who signed in to their own account on the tablet is signed out again: nobody's session stays on it. */
export async function dropTabletSession(): Promise<void> {
  if (!(await kioskPass()) || (await staff())) return;
  await clearSessionCookies(true);
  await (await auth()).signOut();
}

/** Leaves customer tablet mode: only for a signed-in staff member. Answers with their In person page. */
export async function leaveKiosk(): Promise<ActionResult<{ to: string }>> {
  const s = await staff();
  if (!s) return { ok: false, code: 'sign_in', message: 'Sign in with your staff account first.' };
  (await cookies()).delete(KIOSK_COOKIE);
  return { ok: true, data: { to: s.admin ? '/admin/in-person' : '/staff/in-person' } };
}

/** The In person page asks again while it is open. */
export async function readInPersonBoard(): Promise<InPersonBoard | null> {
  const s = await staff();
  return s ? inPersonBoard(s.id).catch(() => null) : null;
}
