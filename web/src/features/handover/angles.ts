// The suggested angles of a check-in, a check-out and a pickup from or return to an owner (migration 0545): guidance,
// never one upload per angle. A photo may be tagged with an angle; the list itself is only shown (REQ-1033). Pure: the photo
// picker, the database (app.angle_shot maps each to the report's shot) and the unit test share the keys.
export const ANGLES: ReadonlyArray<readonly [string, string]> = [
  ['front', 'Front'], ['front_left', 'Front left'], ['left', 'Left'], ['rear_left', 'Rear left'], ['rear', 'Rear'], ['rear_right', 'Rear right'],
  ['right', 'Right'], ['front_right', 'Front right'], ['odometer', 'Odometer'], ['fuel', 'Fuel gauge'], ['interior_front', 'Interior front'],
  ['interior_rear', 'Interior rear'], ['trunk', 'Trunk'], ['wheels', 'Wheels'], ['damage', 'Any damage']
];
export const ANGLE_KEYS = new Set(ANGLES.map(([k]) => k));
// 0910: the dashboard photo of the reading and the selfie at the car have their own tags (not in the checklist)
const EXTRA: Record<string, string> = { dashboard: 'Dashboard (odometer and fuel)', selfie: 'Selfie at the car' };

export const angleLabel = (k: string | null | undefined) => ANGLES.find(([x]) => x === k)?.[1] ?? (k ? EXTRA[k] : undefined) ?? 'Other';

export interface PickedPhoto { bucket: string; path: string; angle: string | null; name: string }

/** Where an uploaded photo is kept, by what it is for (the database accepts only these shapes). */
/** r50 (4000): 'checkin', a monthly check-in visit's photos, kept under the booking */
/** 7591 (REQ-953): 'field-tray', a photo with no booking yet: under no booking and no person; `id` is the shot's own key */
export type PhotoScope = 'return-claim' | 'self-pickup' | 'one-screen' | 'owner-handoff' | 'checkin' | 'field-tray';
export function photoKey(scope: PhotoScope, id: string, uuid: string, png: boolean): string {
  if (scope === 'field-tray') return `field-tray/${uuid}.${png ? 'png' : 'jpg'}`;
  return `${scope === 'owner-handoff' ? 'vehicles' : 'bookings'}/${id}/${scope}/${uuid}.${png ? 'png' : 'jpg'}`;
}

/** REQ-1359: a field photo's file has a name of its own (uuid), so an upload the database refuses never replaces a kept one. */
export function reportPhotoKey(owner: string, leg: string, shot: string, seq: number | null, uuid: string, png: boolean): string {
  return `${owner}/${leg}/${seq === null ? '' : `${seq}-`}${shot}-${uuid.slice(0, 8)}.${png ? 'png' : 'jpg'}`;
}
