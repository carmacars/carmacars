// Mirrors web/src/features/alerts/AlertSettings.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Check, H3, Notice, Row, Small } from '@/ui/kit';
import { hhmm, Step, useCall } from './_ui';
import type { ClientComp } from '../types';

interface Prefs { custom: boolean; quiet_on: boolean; quiet_from: number; quiet_until: number; focus_until: string | null }
const clock = (min: number) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const HALF: Array<[number, string]> = Array.from({ length: 48 }, (_, i) => [i * 30, clock(i * 30)]);

export const AlertSettings: ClientComp<{ initial: Prefs }> = ({ p }) => {
  const [s, setS] = useState(p.initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const { busy, fn } = useCall();
  const save = async (change: Record<string, unknown>, done: string) => {
    const before = s;
    setS((x) => ({ ...x, ...(change as Partial<Prefs>) }));
    setMsg(null); setErr(null);
    const r = await fn<Prefs>('settings.saveAlertPrefs', { change });
    if (!r.ok) { setS(before); setErr(r.message); return; }
    setS(r.data); setMsg(done); setNow(Date.now());
  };
  const focus = s.focus_until && new Date(s.focus_until).getTime() > now ? s.focus_until : null;
  return (
    <Card testID="alert-settings">
      <H3>When alerts reach my phone</H3>
      <View testID="alert-quiet">
        <Check sw label="Quiet hours. Non-urgent alerts wait until the quiet hours end. Urgent ones always come at once." on={s.quiet_on} onChange={(v) => { if (!busy) void save({ quiet_on: v, quiet_from: s.quiet_from, quiet_until: s.quiet_until }, v ? 'Quiet hours on.' : 'Quiet hours off.'); }} testID="alert-quiet-on" />
        <Step label="From" value={s.quiet_from} options={HALF} disabled={busy || !s.quiet_on} onChange={(v) => void save({ quiet_on: true, quiet_from: v, quiet_until: s.quiet_until }, 'Saved.')} testID="alert-quiet-from" />
        <Step label="Until" value={s.quiet_until} options={HALF} disabled={busy || !s.quiet_on} onChange={(v) => void save({ quiet_on: true, quiet_from: s.quiet_from, quiet_until: v }, 'Saved.')} testID="alert-quiet-until" />
      </View>
      <View testID="alert-focus">
        <Row><H3>Focus mode</H3><Badge label={focus ? `On until ${hhmm(focus)}` : 'Off'} tone={focus ? 'red' : 'muted'} /></Row>
        <Small>Only urgent alerts reach your phone; the rest wait in Alerts.</Small>
        <View style={{ height: 8 }} />
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label="1 hour" variant="outline" disabled={busy} onPress={() => void save({ focus_minutes: 60 }, 'Focus mode on for 1 hour.')} testID="alert-focus-60" />
          <Button label="3 hours" variant="outline" disabled={busy} onPress={() => void save({ focus_minutes: 180 }, 'Focus mode on for 3 hours.')} testID="alert-focus-180" />
          {focus ? <Button label="Turn off" variant="outline" disabled={busy} onPress={() => void save({ focus_minutes: 0 }, 'Focus mode off.')} testID="alert-focus-off" /> : null}
        </Row>
      </View>
      {err ? <Notice tone="bad">{err}</Notice> : msg ? <Notice tone="ok">{msg}</Notice> : null}
    </Card>
  );
};
