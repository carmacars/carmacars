import type { GlanceCard } from '../shared';

// REQ-1123: what the app hands the widget. iOS keeps it in the app group's settings (UserDefaults), which stop the app
// with an exception on a null anywhere inside (Dec 13: builds 1.0.16 and 1.0.17 closed at launch on `card: null`). So the
// card goes as JSON text and every value is a string or a boolean.
export type GlanceProps = { card: string; signedOut: boolean };

/** The widget's data: no null anywhere (iOS app group storage crashes on one). Pure, for the tests. */
export function glanceProps(card: GlanceCard | null, signedOut: boolean): GlanceProps {
  return { card: card ? JSON.stringify(card) : '', signedOut };
}

