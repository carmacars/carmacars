import { stop } from '@/logic/stop';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { stateLine, type MyLocation } from '@/shared';
import { canSwitchOff, needsPolicy, permissionLine, policyAccepted, policyBody, prefsBody, switchLine, type Perms } from '@/logic/location';
import { ask, perms, sync } from '@/location';
import * as Haptics from 'expo-haptics';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Card, Empty, Failed, Notice, Screen, Small } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { IconTile } from '@/ui/look';

// Profile > Location on the live map: the site's settings card (web/src/features/location/LocationCard.tsx) on the phone.
// Whether it is shared now and why, the switch (on by default; staff cannot turn it off during an active job), the
// phone's own permission, and for staff the electronic monitoring policy (Ontario ESA Part XI.1), accepted once.
const when = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' });

export default function LocationSettings() {
  const { api } = useApp();
  const load = useLoad<MyLocation>('me.location', () => api.call('me.location'));
  const [s, setS] = useState<MyLocation | null>(null);
  const [p, setP] = useState<Perms>({ foreground: 'undetermined', background: 'undetermined' });
  const [busy, setBusy] = useState<'' | 'policy' | 'switch' | 'allow'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (load.data) setS(load.data); }, [load.data]);
  const readPerms = useCallback(() => { void perms().then(setP); }, []);
  // the person may come back from the phone's settings with another answer
  useEffect(() => { readPerms(); const sub = AppState.addEventListener('change', (st) => { if (st === 'active') readPerms(); }); return () => sub.remove(); }, [readPerms]);

  if (!s) return load.error ? <Screen grouped><Failed message={load.error} onRetry={load.reload} /></Screen> : <Screen grouped><Busy rows={2} /></Screen>;
  if (!s.kind) return <Screen testID="location" grouped><Stack.Screen options={{ title: 'Location on the live map' }} /><Empty icon="map" title="Nothing is shared from this account." /></Screen>;
  const staff = s.kind === 'staff';
  const on = s.sharing_on !== false;
  const offLocked = on && !canSwitchOff(s);

  const run = async (what: 'policy' | 'switch', body: ReturnType<typeof prefsBody>, ok: string | null) => {
    setBusy(what); setMsg(null);
    const r = await api.call('me.locationAct', { body });
    setBusy('');
    if (!r.ok) { setMsg({ ok: false, text: r.message }); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined); return; }
    const next = { ...s, ...r.data };
    setS(next); if (ok) setMsg({ ok: true, text: ok }); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    // accepted, or turned back on: the phone's question now, then start (or stop) at once
    if ((what === 'policy' || (what === 'switch' && body.sharing_on === true)) && p.foreground === 'undetermined') setP((await ask(next)) ?? p);
    const fresh = await sync();
    if (fresh) setS(fresh);
  };
  const allow = async () => {
    setBusy('allow'); setMsg(null);
    const got = await ask(s);
    setBusy('');
    if (!got) return;
    setP(got);
    if (got.foreground === 'granted') { setMsg({ ok: true, text: 'Allowed on this phone.' }); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); const fresh = await sync(); if (fresh) setS(fresh); }
    else setMsg({ ok: false, text: 'Location is off for CarmaCars. Turn it on in the phone\'s settings, then come back.' });
  };
  const permLine = permissionLine(s, p);

  return (
    <Screen onRefresh={() => { load.reload(); readPerms(); }} refreshing={load.refreshing} testID="location" grouped>
      <Stack.Screen options={{ title: 'Location on the live map' }} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: staff ? space.sm : 0 }}>
          <IconTile icon="map" size={44} tone={on ? 'ink' : 'light'} />
          <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={[type.body, { flex: 1, color: color.ink, fontFamily: font.medium }]} testID="location-state">{stateLine(s)}</Text>
        </View>
        {staff && needsPolicy(s) ? (
          <View testID="location-policy">
            <Notice tone="info" title="Electronic monitoring policy">{s.policy!.text}</Notice>
            <Button label="I have read it and accept" busy={busy === 'policy'} disabled={!!busy && busy !== 'policy'} testID="location-accept"
              onPress={() => void run('policy', policyBody(s.policy!.version), 'Accepted. Your copy of the policy is on its way by email.')} />
          </View>
        ) : null}
        {staff && policyAccepted(s) ? <Small>Electronic monitoring policy accepted on {stop(when(s.policy!.accepted_at!))} Your copy was emailed to you and is always sent (it cannot be turned off).</Small> : null}
      </Card>

      <ListGroup foot={permLine ? undefined : 'We keep only where you are now, plus the points of each job, pickup or return for 30 days. No history.'}>
        <ListRow icon="pin" label="Share my location" hint={switchLine(s)} on={on} busy={!!busy || offLocked} still testID="location-switch"
          onToggle={(v) => void run('switch', prefsBody(v), null /* the card above says it */)} />
      </ListGroup>
        {permLine ? (
          <Card>
            <Text style={[type.body, { color: color.ink, marginBottom: space.md }]}>{permLine}</Text>
            {p.foreground === 'denied' || (p.foreground === 'granted' && p.background === 'denied')
              ? <Button label="Open the phone's settings" variant="outline" onPress={() => void Linking.openSettings()} testID="location-settings" />
              : <Button label={p.foreground === 'granted' ? 'Allow with the app closed' : 'Allow on this phone'} variant="outline" busy={busy === 'allow'} disabled={!!busy && busy !== 'allow'}
                  onPress={() => void allow()} testID="location-allow" />}
          </Card>
        ) : null}
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      {permLine ? <Small style={{ marginHorizontal: space.md }}>We keep only where you are now, plus the points of each job, pickup or return for 30 days. No history.</Small> : null}
    </Screen>
  );
}
