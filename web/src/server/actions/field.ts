'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { kickPdfJobs } from '@/server/pdf-jobs';
import { fail } from './common';

// The field staff member's steps (06-field.md, migration 0031): acknowledge, start, save the checklist,
// complete the handover or the return, block a handover, vehicle moves, damage found later. The database
// checks the job is theirs and runs the function of 0020 that owns the step.
type R<T = unknown> = ActionResult<T>;
const ACTIONS = ['acknowledge', 'start', 'save_report', 'complete_handover', 'complete_return', 'block_handover', 'move_start', 'move_end', 'late_damage',
  'checklist_save', 'complete_job', 'reshoot_photo', 'report', 'profile_save', 'identity_in_person', 'deposit_offline', 'tracker_override', 'licence_approve_all', 'licence_reject', 'shift_take', 'shift_drop',
  // r35 part X (0930, 0931): the work list, shifts given up, claimed and swapped, Sales for field staff
  'addon_tick', 'car_update', 'photo_start', 'shift_cancel', 'offer_claim', 'swap_ask', 'swap_answer', 'sales_optin',
  // r35 S2 (1051): take a job of the other person on your shift
  'job_take',
  // r35 SP (1770): standing weekly shifts
  'standing_add', 'standing_end', 'standing_skip',
  // r48 (2970): the car goes with the deposit still owed
  'deposit_pending_allow',
  // REQ-1129 (6760): the person's own expense card request (their date of birth and address go to Airwallex once)
  'staff_card_request'] as const;
// the steps of a check-in that staff other than field staff may take on a job of their own (0130, 0151)
const HANDOVER = ['save_report', 'complete_handover', 'complete_return', 'block_handover', 'identity_in_person', 'deposit_offline', 'tracker_override', 'deposit_pending_allow'];

export async function fieldAct<T = Record<string, unknown>>(action: typeof ACTIONS[number], p: Record<string, unknown>): Promise<R<T>> {
  try {
    if (!ACTIONS.includes(action)) return { ok: false, code: 'invalid', message: 'Unknown step.' };
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    // field staff; an Admin or an assistant on a check-in or check-out of their own (0130: the database checks the job)
    if (!roles.field && !(HANDOVER.includes(action) && (roles.admin || roles.va))) throw new Error('Only field staff may do this.');
    const aal = await sessionAal();
    if (roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
    const data = action === 'staff_card_request'
      ? (await (await import('@/server/staff-cards')).requestOwnStaffCard(user.id, aal, p as unknown as import('@/server/staff-cards').OwnCardInput)) as unknown as T
      : await door<T>(user.id, 'field_do', action, p, aal);
    // the licence review keeps its own panel (and its message) on screen: any revalidation re-renders this page and, with nothing left
    // to review, removes the panel; the lists are refreshed when it closes (the office's pages read the database on each visit)
    const quiet = action === 'licence_approve_all' || action === 'licence_reject';
    if (!quiet) revalidatePath('/staff/field', 'layout');
    if (['complete_handover', 'complete_return', 'identity_in_person', 'deposit_offline', 'tracker_override', 'deposit_pending_allow'].includes(action)) { revalidatePath('/admin/bookings', 'layout'); revalidatePath('/staff/bookings', 'layout'); }
    // 0154: the "as picked up" (or closing) copies of both agreements are rendered right after this response
    if (action === 'complete_handover' || action === 'complete_return') kickPdfJobs();
    if (typeof p.job === 'string' && !quiet) revalidatePath(`/staff/field/jobs/${p.job}`);
    return { ok: true, data };
  } catch (e) { return fail(e); }
}

/** Clock in or out (0165, My hours): the database checks the person is field staff and the shift's rules; its refusal is shown as written. */
export interface ClockLoc { lat: number; lng: number; accuracy: number; located_at: string }
export async function fieldClock<T = Record<string, unknown>>(what: 'in' | 'out', note: string | null, loc: ClockLoc | null = null, reason: string | null = null,
  /** 0930: the must-dos still open at clock out, each with its reason */ openReasons: Record<string, string> | null = null): Promise<R<T>> {
  try {
    const user = await currentUser();
    if (!user) throw new Error('Sign in first.');
    const roles = await rolesOf(user.id);
    if (!roles.field) throw new Error('Only field staff clock in and out.');
    const aal = await sessionAal();
    if (roles.two_step_required && aal !== 'aal2') throw new Error('Two-step sign-in is required.');
    const data = await door<T>(user.id, 'ops_do', what === 'in' ? 'field_clock_in' : 'field_clock_out', { note: note?.trim() || null, ...(loc ? { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy, located_at: loc.located_at } : {}), location_reason: reason?.trim() || null, ...(openReasons ? { open_reasons: openReasons } : {}) }, aal);
    revalidatePath('/staff/field/pay');
    revalidatePath('/staff/field');
    revalidatePath('/staff/field-hours');
    revalidatePath('/admin/money/field-pay');
    return { ok: true, data };
  } catch (e) { return fail(e); }
}
