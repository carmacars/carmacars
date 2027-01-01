import { newestFirst } from '@/ui/clients/common/rules';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { color, font, space, TOUCH, type } from '@/theme';
import { Badge, Button, Card, Notice, Small } from '@/ui/kit';
import { useApp } from '@/app-state';
import { getFlag } from '@/native';
import { disablePush, enablePush, pushIsOn, pushPermission } from '@/push';
import type { ClientComp } from '../types';
import { useFn } from './parts';
import { topicLabel, topicsFor, type PushRole, type PushState, type Topic } from './web';

// features/push/PushAlertsCard.tsx: Phone alerts on a portal's profile (Admin: Settings > My phone alerts), with the
// website's words for the store app (native). The phone's own alerts (src/push: the permission, Firebase's token, the
// site keeps the device as fcm:<token>) turn them on and off; the choices and the devices are the website's actions
// (me.pushTopics, me.pushTest, and sframe.pushState, sframe.pushDeviceTopics, sframe.pushRemove). The website's
// download-the-app and Home Screen steps are for browsers: never shown in the app.
type Status = 'loading' | 'ready' | 'blocked' | 'unsupported' | 'on';
/** The key src/push keeps this phone's push token under. */
const TOKEN_FLAG = 'push.token';
const since = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' });

export const PushAlertsCard: ClientComp<{ publicKey: string | null; portal: PushRole; initial: PushState; className?: string; native?: boolean }> = ({ p }) => {
  const app = useApp();
  const fn = useFn();
  const [status, setStatus] = useState<Status>('loading');
  const [state, setState] = useState<PushState>(p.initial);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [topics, setTopics] = useState<Topic[]>(p.initial.topics);
  const [ownEdit, setOwn] = useState<Topic[] | null | undefined>(undefined);
  const own = ownEdit === undefined ? (state.device_topics ?? null) : ownEdit;

  const read = useCallback(async (ep: string | null) => {
    const r = await fn<PushState>('pushState', { endpoint: ep });
    if (r.ok) setState(r.data);
    return r.ok ? r.data : null;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // this phone: alerts not in this build, blocked in the phone's Settings, on, or ready to turn on
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!app.me?.push_available) { if (live) setStatus('unsupported'); return; }
      const perm = await pushPermission();
      if (perm === 'denied') { await read(null); if (live) setStatus('blocked'); return; }
      const token = perm === 'granted' && (await pushIsOn()) ? await getFlag(TOKEN_FLAG) : null;
      const ep = token ? `fcm:${token}` : null;
      const st = await read(ep);
      if (!live) return;
      if (ep && st?.this_device) { setEndpoint(ep); setStatus('on'); } else setStatus('ready');
    })();
    return () => { live = false; };
  }, [app.me?.push_available, read]);

  const turnOn = async () => {
    setBusy(true); setError(null);
    const r = await enablePush(app.api, app.portal);
    if (!r.ok) {
      setError(r.message);
      if ((await pushPermission()) === 'denied') setStatus('blocked');
      setBusy(false);
      return;
    }
    const token = await getFlag(TOKEN_FLAG);
    const ep = token ? `fcm:${token}` : null;
    await read(ep);
    setEndpoint(ep); setStatus('on'); setBusy(false);
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  };
  const turnOff = async () => {
    setBusy(true); setError(null);
    await disablePush(app.api);
    await read(null);
    setEndpoint(null); setStatus('ready'); setBusy(false);
  };
  const removeDevice = async (id: string) => {
    setBusy(true); setError(null);
    const r = await fn<PushState>('pushRemove', { id });
    if (r.ok) setState(r.data); else setError(r.message);
    setBusy(false);
  };

  const on = status === 'on';
  const deviceOnly = on && !!endpoint && own !== null;
  const saveDevice = async (next: Topic[] | null, was: Topic[] | null) => {
    setOwn(next); setSaved(null); setPending(true);
    const r = await fn<PushState>('pushDeviceTopics', { endpoint, topics: next });
    setPending(false);
    if (!r.ok) { setOwn(was); setError(r.message); return; }
    setState(r.data); setSaved('Saved.');
  };
  const toggle = async (t: Topic, checked: boolean) => {
    if (deviceOnly) { await saveDevice(checked ? [...(own ?? []), t] : (own ?? []).filter((x) => x !== t), own); return; }
    const was = topics;
    const next = checked ? [...topics, t] : topics.filter((x) => x !== t);
    setTopics(next); setSaved(null); setPending(true);
    const r = await app.api.call('me.pushTopics', { body: { topics: next } });
    setPending(false);
    if (!r.ok) { setTopics(was); setError(r.message); return; }
    setState(r.data as unknown as PushState); setSaved('Saved.');
  };
  const test = async () => {
    setSaved(null); setPending(true);
    const r = await app.api.call('me.pushTest');
    setPending(false);
    if (!r.ok) { setError(r.message); return; }
    setSaved(r.data.queued ? 'Test alert sent. It should arrive in a few seconds.' : 'No device has alerts on yet.');
  };

  const shown = topicsFor(state.role, state.defaults);
  const others = state.devices.filter((x) => x.device && x.id && !(on && x.this));
  return (
    <Card testID="push-card">
      <View style={s.head}>
        <Text accessibilityRole="header" style={[type.h3, { flex: 1, flexShrink: 1 }]}>Phone alerts</Text>
        {status !== 'loading' ? <Badge label={`${on ? 'On' : 'Off'} on this device`} tone={on ? 'red' : 'muted'} /> : null}
      </View>
      <Small style={{ marginBottom: space.sm }}>Get an alert on this phone the moment something needs you, even with the app closed.</Small>
      {status === 'loading' ? <Text style={type.small} accessibilityLiveRegion="polite">Checking this phone…</Text> : null}
      {status === 'blocked' ? <View testID="push-blocked"><Notice tone="warn">Notifications are off for CarmaCars on this phone. Open your phone&apos;s Settings, then Notifications, then CarmaCars, and allow them.</Notice></View> : null}
      {status === 'unsupported' ? <View testID="push-unsupported"><Notice tone="warn">This version of the app cannot show alerts. Update CarmaCars to the newest version.</Notice></View> : null}
      {status === 'ready' ? (
        <View style={{ marginTop: space.sm }}>
          <Button label={busy ? 'Turning on…' : 'Turn on alerts'} busy={busy} onPress={() => void turnOn()} testID="push-on" />
          <Small>Your phone asks once. You can turn them off at any time.</Small>
        </View>
      ) : null}
      {on ? (
        <View style={[s.row, { marginTop: space.sm }]}>
          <Button label="Send a test alert" variant="outline" disabled={pending || busy} onPress={() => void test()} testID="push-test" style={s.btn} />
          <Button label="Turn off on this device" variant="outline" disabled={busy} onPress={() => void turnOff()} testID="push-off" style={s.btn} />
        </View>
      ) : null}

      <View style={{ marginTop: space.md }} testID="push-topics" accessibilityState={{ disabled: pending }}>
        <View style={s.head}>
          <Text style={[type.label, { flex: 1 }]}>What to alert me about</Text>
          {saved === 'Saved.' ? <Text style={[type.small, { color: color.okStrong, fontFamily: font.semi }]} accessibilityLiveRegion="polite" testID="push-saved">Saved</Text> : null}
        </View>
        {shown.map((t) => {
          const w = topicLabel(state.role, t);
          const v = (deviceOnly ? own ?? [] : topics).includes(t);
          return (
            <View key={t} style={s.opt}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={[type.body, { fontFamily: font.semi }]}>{w.label}</Text>
                <Small>{w.hint}</Small>
              </View>
              <Switch style={{ alignSelf: 'center' }} value={v} disabled={pending} onValueChange={(x) => void toggle(t, x)} accessibilityLabel={w.label} accessibilityHint={w.hint} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} testID={`push-topic-${t}`} />
            </View>
          );
        })}
        {on && endpoint ? (
          <View style={s.opt}>
            <Text style={[type.small, { flex: 1, flexShrink: 1, color: color.ink }]}>A different choice on this device only</Text>
            <Switch style={{ alignSelf: 'center' }} value={deviceOnly} disabled={pending} onValueChange={(yes) => void saveDevice(yes ? [...topics] : null, own)} accessibilityLabel="A different choice on this device only"
              trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} testID="push-device-only" />
          </View>
        ) : null}
        <Small style={{ marginTop: space.sm }}>{deviceOnly ? 'This device keeps its own choice; your other devices keep theirs.' : state.chosen ? 'Your choice applies to all your devices.' : 'Set for your role. Your choice applies to all your devices.'} Sign-in links and codes never come as alerts.</Small>
      </View>

      {others.length ? (
        <View style={{ marginTop: space.md }} testID="push-devices">
          <Text style={[type.label, { marginBottom: space.xs }]}>{on ? 'Your other devices' : 'Your devices with alerts on'}</Text>
          {newestFirst(others, 'created_at').map((x) => (
            <View key={x.id} style={s.opt}>
              <View style={{ flex: 1, flexShrink: 1, gap: 2 }}>
                <Text style={[type.body, { fontFamily: font.semi }]}>{x.device}</Text>
                {x.this ? <Badge label="This device" tone="muted" /> : null}
                <Small>Since {since(x.created_at)}</Small>
              </View>
              <Button label="Remove" variant="outline" disabled={busy} onPress={() => void removeDevice(x.id)} testID={`push-remove-${x.id}`} style={{ marginBottom: 0 }} />
            </View>
          ))}
        </View>
      ) : null}

      {(saved && saved !== 'Saved.') || error ? <View style={{ marginTop: space.sm }} testID="push-msg"><Notice tone={error ? 'bad' : 'ok'}>{error ?? saved ?? ''}</Notice></View> : null}
    </Card>
  );
};

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  btn: { flexGrow: 1, marginBottom: 0 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line }
});
