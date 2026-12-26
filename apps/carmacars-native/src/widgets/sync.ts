import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { report } from '@/ui/problem';
import { useApp } from '@/app-state';
import { liveProps, type GlanceView } from '@/shared';
import Glance, { newWidget } from './glance';
import { onBackgroundAlert } from '@/push';
import { forgetChoices, onWidgetChoice, widgetChoices } from './choice';
import { forgetPictures, widgetPictures } from './pictures';
import { callProps, choicesOf, glanceProps, glanceTimeline, keepWidget, sheetOf, type CallLive, type GlanceProps } from './props';
import { subscribeVoice, voiceState } from '@/ui/clients/sphone/voice';
import Trip, { type TripProps } from './trip';
import Work, { type WorkProps } from './work';
import Call from './call';
import * as ExpoWidgets from 'expo-widgets';

// REQ-1123: keeps the home and lock screen widget and the trip's Live Activity up to date. The app reads the server's
// glance (web server/mobile/glance.ts) when it opens, comes back to the front, the account changes, or an alert reaches the
// phone while the app is closed, and hands its faces and their pictures to the widget (REQ-1369). A trip due within a day gets its Live Activity; once it has no trip due, the activity ends. Signed out,
// the widget says so and no activity stays. An Admin's preview of another account never reaches the widget.
const MIN_GAP_MS = 60_000;

type Tok = { getPushToken(): Promise<string | null>; addPushTokenListener(l: (e: { pushToken: string }) => void): { remove(): void } };
type Live = Tok & { getId(): string; update(p: TripProps, stale?: Date): Promise<void>; end(policy?: 'default' | 'immediate'): Promise<void> };
type Factory = { start(p: TripProps, url?: string, stale?: Date): Live; getInstances(): Live[] };

/** What the Live Activity should show for a glance (null: no activity). Pure, for the tests. */
export function tripProps(v: GlanceView | null): TripProps | null {
  return liveProps(v, 'trip') as TripProps | null;
}

/** REQ-1191: what the work Live Activity shows for a glance (null: none). An empty `until` means no clock. Pure, for the tests. */
export function workProps(v: GlanceView | null): WorkProps | null {
  return liveProps(v, 'work') as WorkProps | null;
}

type LiveW = Tok & { getId(): string; update(p: WorkProps, stale?: Date): Promise<void>; end(policy?: 'default' | 'immediate'): Promise<void> };
type FactoryW = { start(p: WorkProps, url?: string, stale?: Date): LiveW; getInstances(): LiveW[] };
/** REQ-1191: hands the activity's push token to the server (once per token), so it can update the Dynamic Island while the app is closed. */
type SendToken = (kind: 'trip' | 'work', activity: string, token: string) => void;
const sentTokens = new Set<string>();
async function register(kind: 'trip' | 'work', a: Tok & { getId(): string }, send: SendToken) {
  const post = (t: string | null) => { if (t && !sentTokens.has(t)) { sentTokens.add(t); send(kind, a.getId(), t); } };
  post(await a.getPushToken().catch(() => null));
  a.addPushTokenListener((e) => post(e.pushToken));
}

/** When the card's clock runs out, only while that is still ahead: a card already past its time has no such moment. */
const ahead = (until: string | undefined): Date | undefined => (until && Date.parse(until) > Date.now() ? new Date(until) : undefined);

async function showWork(p: WorkProps | null, send: SendToken) {
  const stale = ahead(p?.until);
  const f = Work as unknown as FactoryW | null;
  if (!f) return;
  try {
    const all = f.getInstances();
    if (!p) { await Promise.all(all.map((a) => a.end('immediate').catch(() => undefined))); return; }
    const [first, ...rest] = all;
    await Promise.all(rest.map((a) => a.end('immediate').catch(() => undefined)));
    const live = first ? (await first.update(p, stale), first) : f.start(p, undefined, stale);
    await register('work', live, send);
  } catch { /* Live Activities turned off in Settings, or an iPhone without them */ }
}

async function showTrip(p: TripProps | null, url: string | null, send: SendToken) {
  const f = Trip as unknown as Factory | null;
  if (!f) return;
  try {
    const all = f.getInstances();
    if (!p) { await Promise.all(all.map((a) => a.end('immediate').catch(() => undefined))); return; }
    const [first, ...rest] = all;
    await Promise.all(rest.map((a) => a.end('immediate').catch(() => undefined)));
    const live = first ? (await first.update(p, ahead(p.until)), first) : f.start(p, url ?? undefined, ahead(p.until));
    await register('trip', live, send);
  } catch { /* Live Activities turned off in Settings, or an iPhone without them */ }
}

type LiveC = { getId(): string; update(p: CallLive): Promise<void>; end(policy?: 'default' | 'immediate'): Promise<void> };
type FactoryC = { start(p: CallLive, url?: string): LiveC; getInstances(): LiveC[] };
/** REQ-1191: the call timer: shown while the staff phone rings or is on a call, ended when it is not. Local to the phone. */
async function showCall(want: CallLive | null) {
  const p = drawable ? want : null;
  const f = Call as unknown as FactoryC | null;
  if (!f) return;
  try {
    const all = f.getInstances();
    if (!p) { await Promise.all(all.map((a) => a.end('immediate').catch(() => undefined))); return; }
    const [first, ...rest] = all;
    await Promise.all(rest.map((a) => a.end('immediate').catch(() => undefined)));
    if (first) await first.update(p); else f.start(p, 'carmacars://staff');
  } catch { /* Live Activities turned off in Settings, or an iPhone without them */ }
}

/** Follows the staff phone (sphone/voice.ts) with the call timer activity. */
function useCallActivity() {
  useEffect(() => {
    // null, not '': the first run also ends a call timer the app left behind when it was closed during a call
    let last: string | null = null;
    const run = () => {
      const s = voiceState();
      const p = callProps(s.phase, s.since, Date.now());
      const key = p ? `${p.title}|${p.connected}` : '';
      if (key === last) return;
      last = key;
      void showCall(p);
    };
    run();
    return subscribeVoice(run);
  }, []);
}

/** REQ-1123: false once the phone refused to keep the widget's data. A Live Activity would then have nothing to draw and show as
 *  an empty black box on the Lock Screen (the owner Dec 23), so none is started and any standing one is ended. */
let drawable = true;
async function hand(p: GlanceProps) {
  drawable = await keepWidget(async (w) => {
    if (Platform.OS !== 'ios') { w.updateSnapshot(p); return true; }
    w.updateTimeline(glanceTimeline(p, Date.now()));
    // the phone says nothing when it did not keep the data: read back what was just written
    return (await w.getTimeline()).length > 0;
  }, () => Glance, newWidget, (e) => report(e, 'widget'));
}

/** REQ-1369: the list of Edit Widget > Show: the signed-in person's own choices; none leaves only Automatic. iPhone only. */
function offer(options?: Array<{ name: string; value: string }>) {
  if (Platform.OS === 'ios') try { Glance.setConfigurationParameterEnum('show', options && sheetOf(options)); } catch { /* only Automatic in the list */ }
}

export function useWidgetSync() {
  useCallActivity();
  const { api, ready, me, preview } = useApp();
  const last = useRef(0);
  const who = me?.user.id ?? null;
  useEffect(() => {
    if (!ready || preview) return;
    let gone = false;
    // REQ-1369: the same figures again with another choice (Settings > Widget)
    let draw: (() => Promise<void>) | null = null;
    const chosen = onWidgetChoice(() => { void draw?.(); });
    const send: SendToken = (kind, activity, token) => { void api.call('live.token', { body: { kind, activity, token } }).catch(() => undefined); };
    const run = async (force: boolean) => {
      if (!force && Date.now() - last.current < MIN_GAP_MS) return;
      last.current = Date.now();
      if (!who) { offer(); forgetPictures(); await forgetChoices(); await hand(glanceProps(null, 'out')); await showTrip(null, null, send); await showWork(null, send); return; }
      const r = await api.call('glance').catch(() => null);
      if (gone || !r || !r.ok) return;
      const v = r.data as GlanceView;
      // a website older than the faces: the widget keeps its starting words
      if (!v.faces) await hand(glanceProps(null, 'new'));
      else {
        const faces = v.faces;
        const choices = choicesOf(faces);
        const pics = await widgetPictures(faces);
        if (gone) return;
        offer(choices);
        draw = async () => { const show = await widgetChoices(who, choices); if (!gone) await hand(glanceProps(faces, 'in', v.at, show, pics)); };
        await draw();
      }
      if (gone) return;
      await showTrip(drawable ? tripProps(v) : null, v.trip ? `carmacars://${v.trip.path.replace(/^\//, '')}` : null, send);
      await showWork(drawable ? workProps(v) : null, send);
    };
    void run(true);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void run(false); });
    // a new request, payment or booking is an alert: the widget's figures are read again with it, the app still closed
    const alerts = onBackgroundAlert(() => run(false));
    // REQ-1191 push-to-start (iOS 17.2): the phone's token, so the server can start the trip or work activity with the app closed
    const add = (ExpoWidgets as unknown as { addPushToStartTokenListener?: (l: (e: { activityPushToStartToken: string }) => void) => { remove(): void } }).addPushToStartTokenListener;
    let start: { remove(): void } | null = null;
    try { start = add ? add((e) => { if (who && e.activityPushToStartToken) void api.call('live.start', { body: { token: e.activityPushToStartToken } }).catch(() => undefined); }) : null; } catch { /* iOS before 17.2, or Android */ }
    return () => { gone = true; chosen(); sub.remove(); alerts(); start?.remove(); };
  }, [api, ready, who, preview]);
}
