import { stop } from '@/logic/stop';
import { useEffect, useState } from 'react';
import { AppState, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/app-state';
import { ask, perms, sync } from '@/location';
import { policyBody, prefsBody, type Perms } from '@/logic/location';
import { stateLine, type MyLocation } from '@/shared';
import { color, space, type } from '@/theme';
import { Button, Card, Notice, Small } from '@/ui/kit';
import type { ClientComp } from '../types';

// web/src/features/location/LocationCard.tsx: Settings > Privacy, Location on the live map. Whether it is shared now and
// why, the switch (on by default; staff cannot turn it off during an active job) and Allow on this device (the phone's own
// question). Staff: the electronic monitoring policy (Ontario ESA Part XI.1), accepted once; their copy is emailed.
const when = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' });
const buzz = (ok: boolean) => void Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined);

export const LocationCard: ClientComp<{ initial: MyLocation | null; className?: string }> = ({ p: { initial } }) => {
  const { api } = useApp();
  const [s, setS] = useState<MyLocation | null>(initial);
  const [busy, setBusy] = useState<'' | 'policy' | 'switch' | 'allow'>('');
  const [done, setDone] = useState<'' | 'policy' | 'switch' | 'allow'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [perm, setPerm] = useState<Perms | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => void perms().then((x) => { if (live) setPerm(x); });
    read();
    if (!initial) void api.call('me.location').then((r) => { if (live && r.ok) setS(r.data); });
    // the person may come back from the phone's settings with another answer
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') read(); });
    return () => { live = false; sub.remove(); };
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(''), 1600); return () => clearTimeout(t); }, [done]);

  if (!s || !s.kind) return null;
  const staff = s.kind === 'staff';
  const accepted = !!s.policy?.accepted_at;
  const on = s.sharing_on !== false;

  const run = async (what: 'policy' | 'switch', body: ReturnType<typeof prefsBody>, ok: string) => {
    setBusy(what); setMsg(null);
    // the switch moves at once; put back on a refusal
    const before = s;
    if (what === 'switch') setS({ ...s, sharing_on: (body as { sharing_on?: boolean }).sharing_on !== false });
    const r = await api.call('me.locationAct', { body });
    setBusy('');
    if (!r.ok) { if (what === 'switch') setS(before); setMsg({ ok: false, text: r.message }); buzz(false); return; }
    setS({ ...s, ...r.data }); setDone(what); setMsg({ ok: true, text: ok }); buzz(true);
    void sync();
  };
  const allow = async () => {
    setBusy('allow'); setMsg(null);
    const got = await ask(s);
    setBusy('');
    if (!got) return;
    setPerm(got);
    if (got.foreground === 'granted') { setDone('allow'); setMsg({ ok: true, text: 'Allowed on this device.' }); buzz(true); void sync(); }
    else setMsg({ ok: false, text: 'Location is off for CarmaCars in the phone\'s settings. Allow it in the settings for this site or app, then try again.' });
  };

  return (
    <Card testID="location-card">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Location on the live map</Text>
      <Text accessibilityLiveRegion="polite" style={[type.small, { marginBottom: space.sm }]} testID="location-state">{stateLine(s)}</Text>
      {staff && s.policy && !accepted ? (
        <View testID="location-policy">
          <Text style={[type.body, { marginBottom: space.sm }]}>{s.policy.text}</Text>
          <Button label={busy === 'policy' ? 'Saving…' : 'I have read it and accept'} busy={busy === 'policy'} disabled={!!busy} testID="location-accept"
            onPress={() => void run('policy', policyBody(s.policy!.version), 'Accepted. Your copy of the policy is on its way by email.')} />
        </View>) : null}
      {staff && accepted ? <Text style={type.small} testID="location-policy-done">Electronic monitoring policy accepted on {stop(when(s.policy!.accepted_at!))} Your copy was emailed to you and is always sent (it cannot be turned off).</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.md }}>
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: color.ink }]}>Share my location</Text>
          <Small>{staff
            ? (s.locked ? 'On during an active job; you can turn it off once the job is done.' : 'Only while you are on shift or on a job, never off duty. Admins and Fleet see it.')
            : 'Only two hours either side of your pickup or return, so the team can meet you. Never otherwise.'}</Small>
        </View>
        <Switch style={{ alignSelf: 'center' }} value={on} disabled={!!busy || (!!s.locked && on)} testID="location-switch" accessibilityLabel="Share my location" accessibilityRole="switch"
          trackColor={{ false: color.line, true: color.red }} thumbColor={color.white} ios_backgroundColor={color.line}
          onValueChange={(v) => void run('switch', prefsBody(v), v ? 'On.' : 'Off. Nothing is shared.')} />
      </View>
      {perm && perm.foreground !== 'granted' && on ? (
        <Button label={busy === 'allow' ? 'Asking…' : done === 'allow' ? 'Allowed' : 'Allow on this device'} variant="outline" busy={busy === 'allow'} disabled={!!busy} onPress={() => void allow()} testID="location-allow" />
      ) : null}
      <Small>We keep only where you are now, plus the points of each job, pickup or return for 30 days. No history.</Small>
      {msg ? <View style={{ marginTop: space.sm }}>{msg.ok ? <Small>{msg.text}</Small> : <Notice tone="bad">{msg.text}</Notice>}</View> : null}
    </Card>
  );
};
