import type { PillTone } from '@/features/phone/Phone';
import type { Board } from './model';

// REQ-1323: the words the app's Bookings screens open with, and the website's chip tones as the app's pills.
export const PILL: Record<'red' | 'dark' | 'amber' | 'ok' | 'quiet', PillTone> = { red: 'red', dark: 'ink', amber: 'warn', ok: 'ok', quiet: 'grey' };

/** Now in one line: what is late first, else what comes back today, else how many cars are out. */
export function nowWords(b: Board | null): string {
  if (!b) return 'Now';
  const s = b.summary;
  const out = `${s.out} ${s.out === 1 ? 'car' : 'cars'} out`;
  return s.overdue ? `${out}, ${s.overdue} overdue` : s.due_today ? `${out}, ${s.due_today} back today` : s.out ? out : 'No car is out';
}
