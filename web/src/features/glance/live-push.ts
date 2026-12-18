import { liveProps, type GlanceView, type LiveKind } from './model.ts';

// REQ-1191: the body of an APNs Live Activity push. expo-widgets keeps an activity's state as { name, props } where `props` is
// the JSON text of what the widget code reads (node_modules/expo-widgets/ios/Widgets/WidgetLiveActivity.swift ContentState).
// Pure: the server sender (server/live-activity-push.ts) and the unit test share it.
export const ACTIVITY_NAME: Record<LiveKind, string> = { trip: 'Trip', work: 'Work' };

export interface LivePush { hash: string; body: string }

/** The push for one activity given the account's glance now: an update when it shows something, an end when it no longer does.
 *  The hash is of the shown state; a push is sent only when it changed since the last one. */
export function livePush(kind: LiveKind, v: GlanceView | null, lastHash: string | null, nowSec: number): LivePush | null {
  const props = liveProps(v, kind);
  const hash = props ? JSON.stringify(props) : 'end';
  if (hash === lastHash) return null;
  const aps: Record<string, unknown> = { timestamp: nowSec, event: props ? 'update' : 'end' };
  if (props) aps['content-state'] = { name: ACTIVITY_NAME[kind], props: JSON.stringify(props) };
  else { aps['dismissal-date'] = nowSec; aps['content-state'] = { name: ACTIVITY_NAME[kind], props: '{}' }; }
  return { hash, body: JSON.stringify({ aps }) };
}
