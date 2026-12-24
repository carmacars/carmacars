// The web preview has no widgets (glance.ios.tsx, glance.android.tsx are the phone's).
import type { GlanceCard } from '@/shared';
// The card travels as JSON text: iOS keeps widget data in the app group's settings, which crash the app on a null
// (Dec 13: 1.0.16/1.0.17 closed at launch on `card: null`). Only strings and booleans, never null.
export type GlanceProps = { card: string; state: 'new' | 'out' | 'in' };
const none = { updateSnapshot(_p: GlanceProps) { /* no widgets on the web */ } };
export default none;
