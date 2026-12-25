import { liveProps, type GlanceView, type LiveKind } from './model.ts';

// REQ-1191: the body of an Apple Live Activity push, sent through Firebase (lib/push/fcm.ts). expo-widgets keeps an activity's state as { name, props } where `props` is
// the JSON text of what the widget code reads (node_modules/expo-widgets/ios/Widgets/WidgetLiveActivity.swift ContentState).
// Pure: the server sender (server/live-activity-push.ts) and the unit test share it.
export const ACTIVITY_NAME: Record<LiveKind, string> = { trip: 'Trip', work: 'Work' };

export interface LivePush { hash: string; body: string }

/** When the card's clock runs out the phone draws it as due (REQ-1364: a pushed card had no such time and stood at 0:00). */
const stale = (until: unknown, nowSec: number): Record<string, number> => {
  const at = typeof until === 'string' ? Math.floor(Date.parse(until) / 1000) : NaN;
  return at > nowSec ? { 'stale-date': at } : {};
};

/** The push for one activity given the account's glance now: an update when it shows something, an end when it no longer does.
 *  The hash is of the shown state; a push is sent only when it changed since the last one. */
export function livePush(kind: LiveKind, v: GlanceView | null, lastHash: string | null, nowSec: number): LivePush | null {
  const props = liveProps(v, kind);
  const hash = props ? JSON.stringify(props) : 'end';
  if (hash === lastHash) return null;
  const aps: Record<string, unknown> = { timestamp: nowSec, event: props ? 'update' : 'end' };
  if (props) Object.assign(aps, stale(props.until, nowSec), { 'content-state': { name: ACTIVITY_NAME[kind], props: JSON.stringify(props) } });
  else { aps['dismissal-date'] = nowSec; aps['content-state'] = { name: ACTIVITY_NAME[kind], props: '{}' }; }
  return { hash, body: JSON.stringify({ aps }) };
}

/** What a card is about, not what it says: a card the person swiped away stays away while only its words change ("late", "2 jobs
 *  left"), and comes back once on its last day, when a clock starts (REQ-1364). */
function about(kind: LiveKind, v: GlanceView): string {
  const t = v.trip;
  if (kind === 'trip') return t ? `${t.number}|${t.label.slice(0, 6)}|${Date.parse(t.until) - Date.parse(v.at) <= 24 * 3600_000 ? 'day' : ''}` : '';
  return v.work ? `${v.work.kind}|${v.work.path}|${v.work.until ? 'clock' : ''}` : '';
}

/** REQ-1191 push-to-start (iOS 17.2): the push that starts an activity on a phone whose app is closed. Sent when the activity should
 *  show something, none is running, and this one was not started before (the hash: `about`). `null`: nothing to do. `'clear'`: nothing
 *  to show now, so forget the last start (the next one starts again). The alert text is public on a lock screen: a car and a
 *  number, never a name, a phone number or an address. */
export type LiveStart = { hash: string; body: string } | 'clear' | null;
export function livePushStart(kind: LiveKind, v: GlanceView | null, lastHash: string | null, nowSec: number, ownPage = false): LiveStart {
  const props = liveProps(v, kind);
  if (!props) return lastHash ? 'clear' : null;
  const hash = about(kind, v!);
  if (hash === lastHash) return null;
  const trip = kind === 'trip' ? v?.trip : null;
  const work = kind === 'work' ? v?.work : null;
  const url = `carmacars://${(trip?.path ?? work?.path ?? '').replace(/^\//, '')}`;
  const alert = trip ? { title: 'Your trip', body: `${trip.label}: ${trip.car}` } : { title: work?.title ?? 'CarmaCars', body: work?.detail ?? '' };
  const aps = { timestamp: nowSec, event: 'start', ...stale(props.until, nowSec), 'content-state': { name: ACTIVITY_NAME[kind], props: JSON.stringify(props) }, 'attributes-type': 'LiveActivityAttributes', attributes: kind === 'work' && ownPage ? {} : { url }, alert };
  return { hash, body: JSON.stringify({ aps }) };
}
