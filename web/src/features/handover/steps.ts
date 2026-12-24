// The steps of the guided check-in (REQ-955): the standard list, and the Admin's own (program_settings.guided_photo_steps,
// 7591). The database keeps the same shape (app.guided_steps_ok). Pure: the renter's screen, the Admin editor, the app and the
// unit test share it.
export type Outline = '' | 'front' | 'left' | 'rear' | 'right' | 'wheel' | 'interior_front' | 'interior_rear' | 'dashboard' | 'trunk';
export interface GuidedStep { /** tags the photo; a standard angle keeps its key when it is renamed */ key: string; label: string; how: string; outline: Outline }
export const OUTLINES: ReadonlyArray<readonly [Outline, string]> = [['', 'Frame only'], ['front', 'Front'], ['left', 'Driver side'], ['rear', 'Rear'], ['right', 'Passenger side'],
  ['wheel', 'Wheel'], ['interior_front', 'Interior front'], ['interior_rear', 'Interior back'], ['dashboard', 'Dashboard'], ['trunk', 'Trunk']];

const step = (key: string, label: string, how: string, outline: Outline = ''): GuidedStep => ({ key, label, how, outline });
export const STANDARD_STEPS: readonly GuidedStep[] = [
  step('front', 'Front', 'Stand about 3 steps in front of the car. The whole front, plate in view.', 'front'),
  step('front_left', 'Front left', 'Stand at the front left corner so the front and the driver side show.'),
  step('left', 'Left', 'Stand back from the driver side. The whole side, both wheels.', 'left'),
  step('rear_left', 'Rear left', 'The rear left corner: the back and the driver side.'),
  step('rear', 'Rear', 'Stand behind the car. The whole back, plate in view.', 'rear'),
  step('rear_right', 'Rear right', 'The rear right corner: the back and the passenger side.'),
  step('right', 'Right', 'Stand back from the passenger side. The whole side, both wheels.', 'right'),
  step('front_right', 'Front right', 'The front right corner: the front and the passenger side.'),
  step('wheels', 'Wheels', 'Each wheel in turn, close enough to see the rim and the tire.', 'wheel'),
  step('interior_front', 'Interior front', 'The front seats and the dashboard from the open door.', 'interior_front'),
  step('interior_rear', 'Interior rear', 'The back seats from the open rear door.', 'interior_rear'),
  step('odometer', 'Odometer', 'The dashboard with the car on: the odometer.', 'dashboard'),
  step('fuel', 'Fuel gauge', 'The fuel gauge or battery level.', 'dashboard'),
  step('trunk', 'Trunk', 'The open trunk, empty or as it is.', 'trunk'),
  step('damage', 'Any damage', 'Any scratch, dent or crack, close up. Skip if there is none.')
];
export const MAX_STEPS = 30;

/** What stops the list being saved, or null. */
export function stepsProblem(list: readonly GuidedStep[]): string | null {
  if (!list.length) return 'Keep at least one step.';
  if (list.length > MAX_STEPS) return `At most ${MAX_STEPS} steps.`;
  for (const [i, s] of list.entries()) {
    if (!/^[a-z_]{2,30}$/.test(s.key)) return `Step ${i + 1} cannot be saved: remove it and add it again.`;
    if (!s.label.trim() || s.label.trim().length > 60) return `Step ${i + 1} needs a name of up to 60 characters.`;
    if (s.how.length > 200) return `Step ${i + 1}: keep the instruction under 200 characters.`;
    if (!OUTLINES.some(([k]) => k === s.outline)) return `Step ${i + 1}: choose an outline.`;
  }
  return new Set(list.map((s) => s.key)).size === list.length ? null : 'Two steps are the same: remove one.';
}

/** The steps to show: the Admin's list, or the standard one when there is none or it cannot be read. */
export function stepsOf(saved: unknown): readonly GuidedStep[] {
  if (!Array.isArray(saved)) return STANDARD_STEPS;
  const list = saved.map((x: Partial<GuidedStep> | null) => ({ key: String(x?.key ?? ''), label: String(x?.label ?? ''), how: String(x?.how ?? ''), outline: (x?.outline ?? '') as Outline }));
  return stepsProblem(list) ? STANDARD_STEPS : list;
}

/** A key no step of the list has, for a step the Admin adds (letters only, as the database keeps an angle). */
export function newStepKey(list: readonly GuidedStep[]): string {
  for (let n = 0; ; n++) {
    const k = `step_${String.fromCharCode(97 + Math.floor(n / 26))}${String.fromCharCode(97 + (n % 26))}`;
    if (!list.some((s) => s.key === k)) return k;
  }
}
