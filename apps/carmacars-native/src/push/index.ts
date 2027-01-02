// Phone alerts. The site already queues one alert per device for every notice (its push outbox, migration 0300) and
// sends the app's through Firebase Cloud Messaging (APNs on iPhone); this registers the phone as one of those devices
// and opens the alert's page when it is tapped. Nothing here sends anything.
import { isQuiet, showAlert } from '@/push/quiet';
import { isBusy } from '@/push/busy';
import { AppState, Keyboard, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getInitialNotification, getMessaging, getToken, onMessage, onNotificationOpenedApp, onTokenRefresh, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import type { Client } from '../api/client.ts';
import { Msg, type Portal } from '../shared.ts';
import { alertData, alertUrl } from '../logic/alert-tap.ts';
import { askQueue, opensItself } from '../logic/ask-open.ts';
import { deviceLabel, getFlag, PLATFORM, setFlag } from '../native.ts';
import { color } from '@/theme';

const FLAG = 'push.token';
/** the alert's buttons; the site sends it as the alert's category (web lib/push/fcm.ts) */
export const CATEGORY = 'cc';
const REMIND_S = 3600;
/** r50 hotfix 2: alerts were on when the app signed out: they come back on after the next sign-in, without asking again. */
const WAS_ON = 'push.wasOn';
/** Firebase is part of the build only when its files were there (docs/apps/native-publish.md); without it alerts stay off. */
function messaging() { try { return getMessaging(); } catch { return null; } }

// REQ-1123: an alert that arrives while the app is closed or behind another app also wakes it for a moment (the site sends it
// with content-available), so the home screen widget shows the new figures. Registered as the app's code loads, as Firebase asks;
// the work to do comes from widgets/sync.ts once the app has its account.
let onAlert: (() => Promise<void>) | null = null;
{
  const m = messaging();
  if (m) setBackgroundMessageHandler(m, async () => { await onAlert?.().catch(() => undefined); });
}
export function onBackgroundAlert(work: () => Promise<void>): () => void {
  onAlert = work;
  return () => { if (onAlert === work) onAlert = null; };
}

export async function pushPermission(): Promise<'granted' | 'denied' | 'ask'> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied';
  } catch { return 'denied'; }
}

const tellSite = (api: Client, token: string, portal: Portal, auto?: true) => api.call('me.pushOn', { body: { token, platform: PLATFORM, portal, device: deviceLabel(), auto } });

/** Turns alerts on for this phone: the permission, the alerts channel (Android), the token, then the site keeps the device. */
export async function enablePush(api: Client, portal: Portal): Promise<{ ok: true } | { ok: false; message: string }> {
  const m = messaging();
  if (!m) return { ok: false, message: 'Alerts are not available in this build yet.' };
  const asked = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }).catch(() => null);
  if (!asked?.granted) return { ok: false, message: 'Alerts are blocked for CarmaCars. Allow notifications in the phone\'s Settings, then try again.' };
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('alerts', { name: 'CarmaCars alerts', importance: Notifications.AndroidImportance.HIGH, lightColor: color.red, vibrationPattern: [0, 200, 120, 200] }).catch(() => undefined);
  }
  let token: string;
  try { token = await getToken(m); } catch { return { ok: false, message: 'This phone gave no push address. Check the connection and try again.' }; }
  const r = await tellSite(api, token, portal);
  if (!r.ok) return { ok: false, message: r.message };
  await setFlag(FLAG, token);
  return { ok: true };
}

export async function disablePush(api: Client): Promise<void> {
  const token = await getFlag(FLAG);
  if (token) await api.call('me.pushOff', { body: { token, signout: undefined } });
  await setFlag(FLAG, null);
  await setFlag(WAS_ON, null);
}
/** Signing out: this phone stops being one of the account's devices (called before the session ends). r50 hotfix 2 (the
 *  owner: "alerts keep turning themselves off"): a sign-out was recorded as the person turning alerts off, so the site then
 *  refused to switch them back on by itself; now it is a sign-out, and the next sign-in turns alerts back on. */
export async function forgetPushOnSignOut(api: Client): Promise<void> {
  const token = await getFlag(FLAG);
  if (token) { await api.call('me.pushOff', { body: { token, signout: true } }); await setFlag(WAS_ON, '1'); }
  await setFlag(FLAG, null);
}
// REQ-1328: an alert tapped while the app was closed is opened after the app has put its first screen (app/_layout.tsx): that
// step replaces the page on screen, and took the alert's page away when it came second.
let started = false;
let waiting: (() => void) | null = null;
export function alertsMayOpen(): void { started = true; const w = waiting; waiting = null; w?.(); }
const whenStarted = (work: () => void) => { if (started) work(); else waiting = work; };
/** One tap reaches the app through both libraries, with two ids: the same page again this soon is the same tap. */
const SAME_TAP_MS = 3000;

export const pushIsOn = async () => (await getFlag(FLAG)) !== null;

/** Alerts are on here: the site gets this phone's address of today. `auto`: a phone its person turned off elsewhere stays off,
 *  and the switch then says so. The site knows it by the address it had, so a replaced one asks about the old one first. */
async function keepToken(api: Client, token: string, portal: Portal): Promise<void> {
  const had = await getFlag(FLAG);
  if (!had) return;
  for (const t of new Set([had, token])) {
    const r = await tellSite(api, t, portal, true);
    if (!r.ok) return;
    if ((r.data as { auto_refused?: boolean }).auto_refused) { await setFlag(FLAG, null); return; }
  }
  await setFlag(FLAG, token);
}

/** At each start, once the account is known (its portal goes with the phone). Signed in again after a sign-out with alerts on:
 *  back on, while the phone still allows them, never a new question. Alerts on: the site is told again, because it drops a
 *  phone Apple or Firebase refused, and the app went on saying "on" with nothing arriving (REQ-1364). */
export async function keepPushOn(api: Client, portal: Portal): Promise<void> {
  const m = messaging();
  if (!m || (await pushPermission()) !== 'granted') return;
  if (await getFlag(FLAG)) return keepToken(api, await getToken(m), portal);
  if ((await getFlag(WAS_ON)) !== '1') return;
  const r = await enablePush(api, portal);
  if (r.ok) await setFlag(WAS_ON, null);
}

/**
 * Listens for the app's whole life: a replaced token is sent to the site; an alert that arrives while the app is open is
 * shown as a banner; a tapped alert opens its page (data.url, a path of the site). Returns the function that stops it.
 */
export function watchPush(api: Client, portal: () => Portal, open: (url: string) => void): () => void {
  Notifications.setNotificationHandler({ handleNotification: showAlert });
  const stops: Array<() => void> = [];
  let last = '';
  let lastUrl = '';
  let at = 0;
  const go = (url: unknown, id: unknown) => {
    const key = `${String(id ?? '')}:${String(url ?? '')}`;
    if (typeof url !== 'string' || !url || key === last || (url === lastUrl && Date.now() - at < SAME_TAP_MS)) return;
    last = key; lastUrl = url; at = Date.now();
    whenStarted(() => open(url));
  };
  // REQ-1560: a question for this person opens its page by itself: as it arrives, or as the app is opened while its alert still
  // waits in the phone's list. Typing, signing, on a call or
  // at a handover: when that is over.
  const asks = askQueue((url) => go(url, 'ask'), () => ({ active: AppState.currentState === 'active', typing: Keyboard.isVisible(), busy: isBusy(), quiet: isQuiet(), at: Date.now() }));
  const ask = (r: Notifications.NotificationRequest): void => {
    const d = alertData(r);
    if (opensItself(d.code, d.url) && asks.add(d.url)) void Notifications.dismissNotificationAsync(r.identifier).catch(() => undefined);
  };
  const came = Notifications.addNotificationReceivedListener((n) => ask(n.request));
  const inList = () => void Notifications.getPresentedNotificationsAsync().then((l) => { for (const n of l) ask(n.request); }).catch(() => undefined);
  const woke = AppState.addEventListener('change', (st) => { if (st === 'active') { inList(); asks.look(); } });
  const typed = Keyboard.addListener('keyboardDidHide', () => { asks.look(); });
  const again = setInterval(() => { if (asks.waits()) asks.look(); }, 2000);   // a call or a signature that ends has no event here
  stops.push(() => came.remove(), () => woke.remove(), () => typed.remove(), () => clearInterval(again));
  inList();
  // REQ-1122: an alert's buttons (press and hold it): Open, and Remind me in an hour (the same alert again, from this phone)
  const buttons: Notifications.NotificationAction[] = [
    { identifier: 'open', buttonTitle: 'Open', options: { opensAppToForeground: true } },
    { identifier: 'later', buttonTitle: 'Remind me in an hour', options: { opensAppToForeground: false } }];
  void Notifications.setNotificationCategoryAsync(CATEGORY, buttons).catch(() => undefined);
  // REQ-778: an alert about a staff conversation also takes a reply typed in the alert (the site sends it with this category)
  void Notifications.setNotificationCategoryAsync(Msg.REPLY_CATEGORY, [
    { identifier: 'reply', buttonTitle: 'Reply', textInput: { submitButtonTitle: 'Send', placeholder: 'Your reply' }, options: { opensAppToForeground: false } },
    ...buttons]).catch(() => undefined);
  const taps = Notifications.addNotificationResponseReceivedListener((r) => {
    const c = r.notification.request.content;
    const url = alertUrl(r.notification.request);
    forgetTap();
    if (r.actionIdentifier === 'reply') {
      const key = Msg.alertConvo(url);
      const text = (r.userText ?? '').trim();
      if (key && text) void replyFromAlert(api, key, text, portal() === 'field', url);
      // a typed reply is never lost without a word (REQ-1529): no conversation to send it to, so the phone says so
      else if (text) notSent(text, 'Open Messages to reply.', url);
      return;
    }
    if (r.actionIdentifier === 'later') {
      void Notifications.scheduleNotificationAsync({ content: { title: c.title ?? 'CarmaCars', body: c.body ?? undefined, data: alertData(r.notification.request), categoryIdentifier: c.categoryIdentifier ?? CATEGORY },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: REMIND_S, ...(Platform.OS === 'android' ? { channelId: 'alerts' } : {}) } }).catch(() => undefined);
      return;
    }
    go(url, r.notification.request.identifier);
  });
  stops.push(() => taps.remove());
  // the tap that started the app can come before this listener (REQ-1529); a browser has neither call
  try {
    const first = Notifications.getLastNotificationResponse();
    if (first && first.actionIdentifier !== 'reply' && first.actionIdentifier !== 'later') go(alertUrl(first.notification.request), first.notification.request.identifier);
  } catch { /* the web preview */ }
  forgetTap();
  const m = messaging();
  if (m) {
    stops.push(onTokenRefresh(m, (token) => { void keepToken(api, token, portal()).catch(() => undefined); }));
    stops.push(onNotificationOpenedApp(m, (msg) => go(msg.data?.url, msg.messageId)));
    void getInitialNotification(m).then((msg) => { if (msg) go(msg.data?.url, msg.messageId); }).catch(() => undefined);
    // Android shows nothing by itself while the app is open: show the same alert through the alerts channel
    if (Platform.OS === 'android') {
      stops.push(onMessage(m, (msg) => {
        if (!msg.notification?.title) return;
        void Notifications.scheduleNotificationAsync({ content: { title: msg.notification.title, body: msg.notification.body ?? undefined, data: msg.data ?? {}, categoryIdentifier: Msg.alertConvo(typeof msg.data?.url === 'string' ? msg.data.url : null) ? Msg.REPLY_CATEGORY : CATEGORY }, trigger: { channelId: 'alerts' } as Notifications.NotificationTriggerInput }).catch(() => undefined);
      }));
    }
  }
  return () => { for (const stop of stops) stop(); };
}

/** A tap already opened is not opened again at the next sign-in. */
function forgetTap(): void { try { Notifications.clearLastNotificationResponse(); } catch { /* the web preview */ } }

/** REQ-778: a reply typed in a message alert goes the way the conversation screen would send it (the person's last channel,
 *  features/messenger/model replyBy); when it cannot be sent, the phone says so with the conversation one tap away. */
async function replyFromAlert(api: Client, key: string, body: string, field: boolean, url: string | null): Promise<void> {
  let why = 'Open Messages to reply.';
  try {
    const t = await api.call('msg.read', { body: { side: 'staff', what: 'thread', p: { key } } } as never);
    if (t.ok) {
      const th = t.data as unknown as Msg.Thread;
      const by = Msg.replyBy(th.kind, th.items, { textsStopped: !!(th.context?.texts_stopped || th.context?.opted_out), field });
      const r = await api.call('msg.do', { body: { side: 'staff', action: 'reply', p: { key, by, body, booking: th.context?.bookings?.[0]?.number } } } as never);
      if (r.ok) return;
      why = r.message;
    } else why = t.message;
  } catch { /* the phone is offline: said below */ }
  notSent(body, why, url);
}
function notSent(body: string, why: string, url: string | null): void {
  void Notifications.scheduleNotificationAsync({ content: { title: 'Your reply was not sent', body: `${why} It said: ${body}`.slice(0, 240), data: { url: url ?? '/' }, categoryIdentifier: CATEGORY },
    trigger: Platform.OS === 'android' ? ({ channelId: 'alerts' } as Notifications.NotificationTriggerInput) : null }).catch(() => undefined);
}
