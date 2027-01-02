// REQ-1371: check-in and check-out side by side, angle by angle. A photo sits under the angle it was filed as; one taken
// under the old numbered boxes (or not sorted yet) goes by its shot. Pure: the screen, the sorter and the test share it.
import { angleLabel } from './angles.ts';

export const SORT_ANGLES = ['front', 'front_left', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right', 'wheels', 'interior_front', 'interior_rear', 'trunk', 'dashboard', 'damage', 'other'] as const;
/** The angles worth a line when one is missing. */
const KEY_ANGLES = ['front', 'left', 'rear', 'right'] as const;
const FROM_SHOT: Record<string, string> = { front: 'front', front_left: 'front_left', left: 'left', rear_left: 'rear_left', rear: 'rear', rear_right: 'rear_right', right: 'right', front_right: 'front_right',
  instrument_cluster: 'dashboard', front_seats: 'interior_front', rear_seats: 'interior_rear', trunk: 'trunk', wheel_front_left: 'wheels', wheel_front_right: 'wheels', wheel_rear_left: 'wheels', wheel_rear_right: 'wheels', damage_closeup: 'damage' };
const SAME: Record<string, string> = { odometer: 'dashboard', fuel: 'dashboard' };

export const angleOfPhoto = (p: { angle?: string | null; shot: string }): string => (p.angle ? SAME[p.angle] ?? p.angle : FROM_SHOT[p.shot] ?? 'other');

export interface Row<T> { angle: string; label: string; before: T[]; after: T[] }
export function compareRows<T extends { angle?: string | null; shot: string }>(before: T[], after: T[]): Array<Row<T>> {
  return SORT_ANGLES.map((angle: string) => ({ angle, label: angle === 'other' ? 'Other' : angleLabel(angle),
    before: before.filter((p) => angleOfPhoto(p) === angle && p.angle !== 'selfie'), after: after.filter((p) => angleOfPhoto(p) === angle && p.angle !== 'selfie') }))
    .filter((r) => r.before.length || r.after.length);
}
/** "No photo of the left side or rear", or nothing. A side counts when its corner photo shows it. */
export function missingLine(photos: Array<{ angle?: string | null; shot: string }>): string | null {
  const have = new Set(photos.map(angleOfPhoto));
  const missing = KEY_ANGLES.filter((a) => ![...have].some((h) => h === a || h.split('_').includes(a)));
  return missing.length && photos.length ? `No photo of the ${missing.map((a) => (a === 'left' || a === 'right' ? `${a} side` : a)).join(' or the ')}.` : null;
}

export const SORT_SYSTEM = 'You sort photos of a car taken at a rental check-in or check-out. Answer with JSON only.';
export const SORT_PROMPT = [
  'Which view of the car is this photo? Choose exactly one "angle":',
  'front, front_left (front corner on the driver side), left (the driver side), rear_left, rear, rear_right, right (the passenger side), front_right,',
  'wheels (close-up of a wheel), interior_front (front seats), interior_rear (back seats), trunk (open trunk), dashboard (instrument cluster, odometer, fuel gauge),',
  'damage (close-up of a scratch, dent or crack), other.',
  'If you are not sure, answer "other". Answer as {"angle": "<one of the codes>"}.'
].join(' ');
export function parseAngle(data: unknown): string {
  const a = (data as { angle?: unknown } | null)?.angle;
  const k = typeof a === 'string' ? a.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  return (SORT_ANGLES as readonly string[]).includes(k) ? k : 'other';
}

export interface SortSteps<P, I> {
  /** The picture, small; null: it cannot be opened. */ open(p: P): Promise<I | null>;
  /** False: the day's questions are used up. */ take(): Promise<boolean>;
  /** Counts the try before the question, so a photo that always fails stops after a few. */ tried(p: P): Promise<unknown>;
  ask(img: I): Promise<{ ok: true; data: unknown } | { ok: false; reason: string; usage?: unknown }>;
  file(p: P, angle: string): Promise<unknown>;
}
/** One run over the photos: one that fails is left for a later run and the next one is asked. It ends when the allowance is used up,
 *  or after 3 failures in a row (the AI is down: the rest is not spent on it). */
export async function sortEach<P, I>(photos: P[], s: SortSteps<P, I>): Promise<number> {
  let sorted = 0; let failures = 0;
  for (const p of photos) {
    if (failures >= 3) break;
    const img = await s.open(p).catch(() => null);
    if (!img) { await s.tried(p); continue; }
    if (!(await s.take())) break;
    await s.tried(p);
    const r = await s.ask(img).catch(() => ({ ok: false as const, reason: 'error', usage: undefined }));
    if (r.ok) { await s.file(p, parseAngle(r.data)); sorted++; failures = 0; }
    // REQ-931: a photo the AI read (and billed) without a usable answer stays under Other, never asked again
    else if (r.reason === 'invalid_output' && 'usage' in r && r.usage) { await s.file(p, parseAngle(null)); failures = 0; } else if (r.reason === 'quota') break; else failures++;
  }
  return sorted;
}

export const DAMAGE_SYSTEM = 'You compare two photos of the same car. Answer with JSON only.';
export const DAMAGE_PROMPT = 'The left half was taken at check-in and the right half at check-out, from about the same angle. List damage (scratch, dent, crack, scuff, stain, missing part) that shows on the right and not on the left. Ignore light, reflections, dirt and water. Answer as {"new": [{"what": "<a few words>", "where": "<a few words>"}]}; an empty list when you see none or cannot tell.';
export function parseDamage(data: unknown): string[] {
  const list = (data as { new?: unknown } | null)?.new;
  return Array.isArray(list) ? list.slice(0, 8).flatMap((x) => { const d = x as { what?: unknown; where?: unknown }; return typeof d?.what === 'string' && d.what ? [`${d.what.slice(0, 80)}${typeof d.where === 'string' && d.where ? `, ${d.where.slice(0, 80)}` : ''}`] : []; }) : [];
}
