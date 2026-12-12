// The web preview has no widgets (glance.ios.tsx, glance.android.tsx are the phone's).
import type { GlanceCard } from '@/shared';
export type GlanceProps = { card: GlanceCard | null; signedOut?: boolean };
const none = { updateSnapshot(_p: GlanceProps) { /* no widgets on the web */ } };
export default none;
