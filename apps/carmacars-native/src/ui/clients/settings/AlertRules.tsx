// Mirrors web/src/features/alerts/AlertRules.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Card, H3, Notice, Small, Check } from '@/ui/kit';
import { Disc, Pick, useCall } from './_ui';
import type { ClientComp } from '../types';

type Tier = 'urgent' | 'normal' | 'digest';
interface Rule { rule: string; label: string; grp: string; who: string[]; tier: Tier; topic: string; enabled: boolean; fixed: boolean; hint: string | null }
const WHO: Record<string, string> = { admin: 'Admins', assigned: 'the person assigned', 'on_duty:cs': 'customer service on duty', 'on_duty:sales': 'Sales on duty',
  'on_duty:fleet': 'fleet on duty', 'unassigned_on_duty:cs': 'customer service on duty if nobody is assigned', 'unassigned_on_duty:sales': 'Sales on duty if nobody is assigned' };
const who = (w: string[]) => w.map((x) => WHO[x] ?? x.replace(/_/g, ' ')).join(', ');

export const AlertRules: ClientComp<{ initial: Rule[] }> = ({ p }) => {
  const [rules, setRules] = useState(p.initial);
  const [err, setErr] = useState<string | null>(null);
  const { busy, fn } = useCall();
  const groups = [...new Set(rules.map((r) => r.grp))];
  const change = async (r: Rule, c: { enabled?: boolean; tier?: Tier }) => {
    const was = rules;
    setRules((xs) => xs.map((x) => (x.rule === r.rule ? { ...x, ...c } : x))); setErr(null);
    const res = await fn('settings.saveAlertRule', { rule: r.rule, c });
    if (!res.ok) { setRules(was); setErr(res.message); }
  };
  return (
    <Card testID="alert-rules">
      <H3>Which alerts staff get</H3>
      <Small>All on by default. Urgent: on the phone at once, at any hour. Normal: on the phone after the quiet hours. Digest: in Alerts only. Never to test accounts.</Small>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {groups.map((g) => {
        const rows = rules.filter((r) => r.grp === g);
        const on = rows.filter((r) => r.enabled).length;
        return (
          <Disc key={g} title={g} note={`${on} of ${rows.length} on`} testID="alert-rule-group">
            {rows.map((r) => (
              <View key={r.rule} testID={`alert-rule-${r.rule}`}>
                <Check sw label={`${r.label}. To ${who(r.who)}.${r.hint ? ` ${r.hint}` : ''}`} on={r.enabled} onChange={(v) => { if (!busy) void change(r, { enabled: v }); }} />
                <Pick label={`Tier of ${r.label}`} value={r.tier} disabled={busy || r.fixed || !r.enabled} options={[['urgent', 'Urgent'], ['normal', 'Normal'], ['digest', 'Digest']]} onChange={(v) => void change(r, { tier: v })} />
              </View>
            ))}
          </Disc>
        );
      })}
    </Card>
  );
};
