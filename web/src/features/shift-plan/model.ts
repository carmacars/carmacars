// REQ-483 (5675, 5852): the Admin's "Plan next week's shifts" screen. The database builds the plan (admin_read shift_plan);
// this is its shape and the words the page needs. Pure: the page and the unit test share it.
export interface PlanPerson { staff_id: string; name: string; draft: boolean; /** why the last Publish could not book them */ skipped_why?: string | null }
export interface PlanSlot { id: string; starts_at: string; ends_at: string; capacity: number; note: string | null; published: boolean; people: PlanPerson[]; jobs: number }
export interface PlanJob { id: string; kind: string; at: string; place: string | null; booking: string | null; car: string; slot_id: string | null; assigned: string | null }
export interface Plan {
  week_start: string; week_end: string;
  state: { slots: number; drafts: number; staged: number; published: boolean };
  jobs: PlanJob[]; slots: PlanSlot[]; no_shift: string[]; staff: Array<{ id: string; name: string }>;
}

const UTC = (d: string) => new Date(`${d}T12:00:00Z`);

/** "December 7 to December 13" for a week given by its Monday. */
export function weekWords(weekStart: string): string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'long', day: 'numeric' });
  const a = UTC(weekStart);
  const z = new Date(a.getTime() + 6 * 86_400_000);
  return `${f.format(a)} to ${f.format(z)}`;
}

/** The Monday of the week after the day given (YYYY-MM-DD): the week the Sunday call plans. */
export function nextMonday(day: string): string {
  const d = UTC(day);
  const add = 8 - (d.getUTCDay() === 0 ? 7 : d.getUTCDay());
  return new Date(d.getTime() + add * 86_400_000).toISOString().slice(0, 10);
}

const KIND: Record<string, string> = { handover: 'Pickup', delivery: 'Delivery', return_check_in: 'Return', pickup_from_renter: 'Pickup from renter' };
export const jobKindWords = (kind: string): string => KIND[kind] ?? kind;

/** What the Publish button tells the Admin is waiting. */
export function publishWords(s: Plan['state']): string {
  if (s.slots === 0) return 'Nothing planned for this week.';
  if (s.published) return 'Published: staff can see this week.';
  const parts = [s.drafts ? `${s.drafts} shift${s.drafts === 1 ? '' : 's'} not published` : '', s.staged ? `${s.staged} ${s.staged === 1 ? 'person' : 'people'} not published yet` : ''].filter(Boolean);
  return `Not published: ${parts.join(', ')}. Staff see nothing until you publish.`;
}

/** The people the last Publish could not book, with the shift and the reason: they stay staged until fixed. */
export function skippedPeople(p: Pick<Plan, 'slots'>): Array<{ slot: PlanSlot; person: PlanPerson; why: string }> {
  return p.slots.flatMap((slot) => slot.people.filter((x) => x.draft && x.skipped_why).map((person) => ({ slot, person, why: person.skipped_why as string })));
}

/** The people still free to put on a slot: not on it, not staged on it. */
export function pickable(staff: Plan['staff'], slot: PlanSlot): Plan['staff'] {
  const on = new Set(slot.people.map((p) => p.staff_id));
  return staff.filter((s) => !on.has(s.id));
}
