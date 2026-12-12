// REQ-1120: the handover photo catch-up. The words and choices of a matched group, from app.old_photo_suggest (6730): the
// flags of a booking, why a group needs a Check, what pressing its button does, and which groups "Add all" takes.
// Pure: no imports, shared by the web screen, the app and the unit test.

export type Kind = 'pickup' | 'return';
export interface Flags { checkin_not_recorded?: boolean; due_back_days?: number | null; other_open?: number; insurer?: boolean; deposit?: string }
export interface Option {
  booking_id: string; booking_number: string; kind: Kind; at: string; car: string | null; plate: string | null; renter: string | null; minutes_off: number;
  needs_record?: boolean; flags?: Flags; report?: { photos: number; readings_missing: boolean; tagged_to: string | null } | null;
}
export interface Suggestion { i: number; plate: string | null; plate_matched: boolean; check?: boolean; check_why?: string | null; options: Option[] }

const DEPOSIT: Record<string, string> = { held: 'Deposit held', collected: 'Deposit collected', failed: 'Deposit failed', not_taken: 'Deposit not taken', waived: 'Deposit waived', released: 'Deposit released' };

/** The flags of a booking as short pills; tone warn for what needs someone. */
export function flagPills(o: Option): Array<{ text: string; warn: boolean }> {
  const f = o.flags ?? {};
  const out: Array<{ text: string; warn: boolean }> = [];
  if (f.checkin_not_recorded) out.push({ text: 'Check-in not recorded', warn: true });
  if (typeof f.due_back_days === 'number') out.push({ text: f.due_back_days < 1 ? 'Due back today' : `Due back ${f.due_back_days}d ago`, warn: true });
  if (f.other_open) out.push({ text: `${f.other_open} other open on this car`, warn: true });
  if (f.insurer) out.push({ text: 'Insurance replacement', warn: false });
  if (f.deposit && DEPOSIT[f.deposit]) out.push({ text: DEPOSIT[f.deposit]!, warn: f.deposit === 'failed' || f.deposit === 'not_taken' });
  if (o.report?.readings_missing) out.push({ text: 'Readings missing', warn: true });
  return out;
}

/** Why a group shows Check (the person confirms or picks another before it is added). */
export function checkWords(why: string | null | undefined): string {
  switch (why) {
    case 'weak_time': return 'Time from the file date, not the camera';
    case 'far': return 'More than 18 hours from the booking';
    case 'close_runner_up': return 'Another booking is close in time';
    default: return 'Check the booking';
  }
}

/** The group's button. */
export function actionWords(o: Option, photos: number): string {
  const n = `${photos} photo${photos === 1 ? '' : 's'}`;
  if (!o.needs_record) return `Add ${n} to ${o.booking_number}`;
  return `Record the ${o.kind === 'pickup' ? 'check-in' : 'check-out'} and add ${n}`;
}

/** "Add all": the groups with a match, not added yet, that need no Check or were checked (ticked, or another booking picked). */
export function readyForAll(groups: Array<{ i: number }>, sugg: Record<number, Suggestion>, chosen: Record<number, number>, checked: Record<number, boolean>, done: Record<number, unknown>): number[] {
  return groups.map((g) => g.i).filter((i) => !done[i] && !!sugg[i]?.options[chosen[i] ?? 0] && (!sugg[i]!.check || checked[i] || chosen[i] !== undefined));
}

/** Where a photo was taken, from a phone picker's EXIF object (the app: iOS nests it under {GPS}, Android gives GPSLatitude
 * and its Ref), or null. */
export function pickerGps(x: Record<string, unknown>): { lat: number; lng: number } | null {
  const g = (x['{GPS}'] ?? {}) as Record<string, unknown>;
  const lat = Number(g.Latitude ?? x.GPSLatitude), lng = Number(g.Longitude ?? x.GPSLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const s = String(g.LatitudeRef ?? x.GPSLatitudeRef ?? 'N'), w = String(g.LongitudeRef ?? x.GPSLongitudeRef ?? 'E');
  return { lat: s === 'S' ? -Math.abs(lat) : Math.abs(lat), lng: w === 'W' ? -Math.abs(lng) : Math.abs(lng) };
}
