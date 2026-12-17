import 'server-only';
import { DbError } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { sessionAal } from '@/server/door';

// REQ-791: the two helpers the staff server actions shared by copy (fail in 31 files, me in 18). Not a 'use server'
// module: it exports plain helpers, never an action.

/** A refused action: the database's own reason, without its "ERROR:" prefix. */
export const fail = (e: unknown): ActionResult<never> => ({ ok: false, code: 'refused', message: e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Something went wrong.' });

/** The signed-in person and the session's assurance level; throws "Sign in first." when nobody is signed in. */
export async function me() {
  const user = await currentUser();
  if (!user) throw new Error('Sign in first.');
  return { user, aal: await sessionAal() };
}
