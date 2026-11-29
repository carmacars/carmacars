// REQ-179: the additional-drivers stepper. Plus adds a blank driver card (name, email, date of birth) and minus removes the last one.
// The hint sits below the control, never inside it.
export type DriverRow = { first: string; last: string; email: string; licClass: string; dobY: string; dobM: string; dobD: string };

export const blankDriver = (): DriverRow => ({ first: '', last: '', email: '', licClass: '', dobY: '', dobM: '', dobD: '' });

export const addDriver = (rows: DriverRow[], max: number): DriverRow[] => (rows.length >= max ? rows : [...rows, blankDriver()]);
export const removeLastDriver = (rows: DriverRow[]): DriverRow[] => rows.slice(0, -1);

export function stepperHint(count: number, max: number): string {
  if (count >= max) return 'That is the most additional drivers for this booking.';
  if (count === 0) return 'Tap + to add a driver, then enter their name, email and date of birth.';
  return 'Fill in each driver below. Tap + for another, or − to remove the last one.';
}
