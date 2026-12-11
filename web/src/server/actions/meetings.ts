'use server';
import { revalidatePath } from 'next/cache';
import { DbError } from '@/lib/db/repo';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';

// Meetings (REQ-787, migration 6040): book, move, cancel, the weekly hours and an owner lead's booking page, through the
// door. The database checks who may do it, the hours and every clash; its refusal is shown as written.
const ACTIONS = new Set(['meeting_book', 'meeting_move', 'meeting_cancel', 'meeting_hours_set', 'meeting_lead_link']);
const why = (e: unknown) => (e instanceof DbError || e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Something went wrong.');

export async function meetingAct<T = Record<string, unknown>>(action: string, p: Record<string, unknown> = {}): Promise<ActionResult<T>> {
  if (!ACTIONS.has(action)) return { ok: false, code: 'invalid', message: 'Unknown action.' };
  try {
    const user = await currentUser();
    if (!user) return { ok: false, code: 'auth', message: 'Sign in first.' };
    const data = await door<T>(user.id, 'ops_do', action, p, await sessionAal());
    for (const base of ['/admin/meetings', '/staff/meetings', '/admin/sales-leads', '/staff/sales-leads']) revalidatePath(base, 'layout');
    return { ok: true, data };
  } catch (e) {
    return { ok: false, code: 'refused', message: why(e) };
  }
}

/** The free times when the person asking and everyone chosen are free. */
export async function meetingSlots(p: { people: string[]; minutes: number; except?: string }): Promise<ActionResult<{ slots: string[]; minutes: number }>> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, code: 'auth', message: 'Sign in first.' };
    return { ok: true, data: await door<{ slots: string[]; minutes: number }>(user.id, 'ops_read', 'meeting_slots', p) };
  } catch (e) {
    return { ok: false, code: 'refused', message: why(e) };
  }
}
