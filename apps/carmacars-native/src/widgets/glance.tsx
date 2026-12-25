// The web preview has no widgets (glance.ios.tsx, glance.android.tsx are the phone's).
import type { GlanceProps } from './props';
const none = { updateTimeline(_e: Array<{ date: Date; props: GlanceProps }>) { /* none */ }, updateSnapshot(_p: GlanceProps) { /* none */ }, getTimeline: async (): Promise<unknown[]> => [],
  setConfigurationParameterEnum(_name: 'show', _options?: Array<{ name: string; value: string }>) { /* none */ } };
export const newWidget = () => none;
export default none;
