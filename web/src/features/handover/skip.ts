// REQ-558 (Dec 2, owner: "checkin and checkouts should let u skip the photos"): a check-in or check-out is recorded without
// its photos, with the skip written down. It goes through the 0195 record-now path: the booking moves on at the actual time,
// the report keeps who skipped and why (recorded_now), and Fleet gets the task "Add the photos and readings".
// Pure: the form, the field checklist and the unit test share it.
export const SKIP_REASON = 'no time at the car, photos added later';

/** REQ-1300: the refusal of app.odometer_doubt, which a tick ("I checked the dash") answers. */
export const isOdometerDoubt = (message: string): boolean => /km more than at check-in/.test(message);

/** REQ-1546: the refusal of app.return_time_check (a day or more from the booked end), which a tick answers. */
export const isReturnDoubt = (message: string): boolean => /Confirm that the car is here and the time is right/.test(message);
export const RETURN_SURE = 'The car is here and the time is right';

/** The reason the database keeps (it asks for at least 5 characters). */
export const skipReason = (typed: string): string => `Photos skipped: ${typed.trim()}`;

/** What is wrong with the skip form, in words; null when it can be sent. */
export function skipProblem(typed: string, km: string, fuel: string): string | null {
  if (typed.trim().length < 3) return 'Say why the photos are skipped.';
  const k = km.replace(/[\s,]/g, '');
  if (k && !/^\d{1,7}$/.test(k)) return 'Type the odometer in whole kilometres, or leave it empty.';
  const f = fuel.trim();
  if (f && !(/^\d{1,3}$/.test(f) && Number(f) <= 100)) return 'Fuel or charge is 0 to 100 percent, or leave it empty.';
  return null;
}

/** The record-now request: the time, the readings when known, the skip's reason, and what the pickup also needs. */
export function skipPayload(o: { booking: string; kind: 'pickup' | 'return'; at?: string; typed: string; km: string; fuel: string; extra?: Record<string, unknown> }): Record<string, unknown> {
  const k = o.km.replace(/[\s,]/g, '');
  return { ...(o.extra ?? {}), booking: o.booking, kind: o.kind, at: o.at || null, odometer_km: k || null, fuel_pct: o.fuel.trim() || null, reason: skipReason(o.typed) };
}
