import type { GlanceCard } from '../shared';

// REQ-1123: what the app hands the widget. iOS keeps it in the app group's settings (UserDefaults), which stop the app
// with an exception on a null anywhere inside (Dec 13: builds 1.0.16 and 1.0.17 closed at launch on `card: null`). So the
// card goes as JSON text and every value is a string or a boolean.
export type GlanceProps = { card: string; signedOut: boolean };

/** The widget's data: no null anywhere (iOS app group storage crashes on one). Pure, for the tests. */
export function glanceProps(card: GlanceCard | null, signedOut: boolean): GlanceProps {
  return { card: card ? JSON.stringify(card) : '', signedOut };
}


/** REQ-1191: what the call timer Live Activity shows for the staff phone (null: no activity). Pure, for the tests. Never a name
 *  or a number: the lock screen is public. `since` is when the call connected (ms); a ringing call has no clock yet. */
export type CallLive = { title: string; detail: string; since: string; connected: boolean };
export function callProps(phase: string, since: number | undefined, now: number): CallLive | null {
  if (phase !== 'starting' && phase !== 'calling' && phase !== 'ringing_in' && phase !== 'in_call') return null;
  const connected = phase === 'in_call';
  return { title: connected ? 'On a call' : phase === 'ringing_in' ? 'Incoming call' : 'Calling', detail: 'CarmaCars line', since: new Date(connected && since ? since : now).toISOString(), connected };
}
