import type { GlanceBoard } from '../shared';

// REQ-1123: what the app hands the widget. iOS keeps it as a property list, which cannot hold a null (Dec 13: builds
// 1.0.16 and 1.0.17 closed at launch on `card: null`). So the board goes as JSON text and every value is a string.
// state: 'new' until the app has handed over anything (never "Sign in": the person may well be signed in), 'out', 'in'.
// at: when the figures were read; the widget says so.
export type GlanceProps = { board: string; at: string; state: 'new' | 'out' | 'in' };

/** The widget's data: no null anywhere (a property list cannot hold one). Pure, for the tests. */
export function glanceProps(board: GlanceBoard | null, state: GlanceProps['state'], at = ''): GlanceProps {
  return { board: board ? JSON.stringify(board) : '', at, state };
}

/** When the widget draws again by itself: now, when its countdown ends, and once the figures are a day old (it then shows their
 *  date, not a time that reads as today). Pure, for the tests. */
export function glanceTimeline(p: GlanceProps, now: number): Array<{ date: Date; props: GlanceProps }> {
  const until = p.board ? Date.parse((JSON.parse(p.board) as GlanceBoard).lead.until ?? '') : NaN;
  const at = [now, until, p.at ? Date.parse(p.at) + 20 * 3600_000 + 1000 : NaN].filter((t) => t >= now).sort((a, b) => a - b);
  return at.map((t) => ({ date: new Date(t), props: p }));
}


/** REQ-1191: what the call timer Live Activity shows for the staff phone (null: no activity). Pure, for the tests. Never a name
 *  or a number: the lock screen is public. `since` is when the call connected (ms); a ringing call has no clock yet. */
export type CallLive = { title: string; detail: string; since: string; connected: boolean };
export function callProps(phase: string, since: number | undefined, now: number): CallLive | null {
  if (phase !== 'starting' && phase !== 'calling' && phase !== 'ringing_in' && phase !== 'in_call') return null;
  const connected = phase === 'in_call';
  return { title: connected ? 'On a call' : phase === 'ringing_in' ? 'Incoming call' : 'Calling', detail: 'CarmaCars line', since: new Date(connected && since ? since : now).toISOString(), connected };
}
