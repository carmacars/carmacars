// REQ-684 (5520): reuse the other side's photos on a check-in or check-out (a car not driven between bookings). Pure: the
// route, the one-screen form and the unit test share it.
import { pickDash, eighthsToPct, pctToEighths } from './reading.ts';

export interface ReusePhoto { bucket: string; path: string; shot: string; angle: string | null }
export interface ReuseSource {
  found: boolean; why?: string; report_id?: string; kind?: 'pickup' | 'return'; completed_at?: string; booking_number?: string | null;
  odometer_km?: number | null; fuel_pct?: number | null; photos?: ReusePhoto[];
}

/** The angle each reused photo carries: the source's dashboard photo becomes this report's dashboard photo; the rest keep theirs. */
export function reuseAngles(photos: ReadonlyArray<ReusePhoto>): Array<string | null> {
  const dash = pickDash(photos);
  return photos.map((p) => (p === dash ? 'dashboard' : p.angle === 'dashboard' ? null : p.angle));
}

/** The fuel on the form's eighths list (the form offers eighths; a report may hold any percentage). */
export const reuseFuel = (pct: number | null | undefined): string => (typeof pct === 'number' ? String(eighthsToPct(pctToEighths(pct))) : '');

/** The audit mark in the report's note: where the photos and readings came from. */
export function reuseNote(kind: 'pickup' | 'return', src: { booking_number?: string | null; completed_at?: string | null }, day: (iso: string) => string): string {
  const from = kind === 'return' ? 'this booking\'s check-in' : `the last check-out${src.booking_number ? ` (${src.booking_number})` : ''}`;
  return `Reused the photos, odometer and fuel from ${from}${src.completed_at ? ` of ${day(src.completed_at)}` : ''}: the car was not driven in between.`;
}
