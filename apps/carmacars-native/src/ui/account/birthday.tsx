import { useState } from 'react';
import { Text, View } from 'react-native';
import { useApp, useAct } from '@/app-state';
import { birthdayProblem, MONTH_OPTIONS, type RewardBirthday } from '@/logic/account/shared';
import { color, font, space, type } from '@/theme';
import { Button, Chip, Field, Small, Wrap } from '@/ui/kit';

// The birthday of the Rewards birthday reward (web features/rewards/BirthdayForm.tsx), on Account > Profile and Rewards.
// From the licence when we have it (shown, not asked); otherwise a month and a day, the year optional.
export function BirthdayForm({ b, idp = 'bd', onSaved }: { b: RewardBirthday | null | undefined; idp?: string; onSaved?: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [m, setM] = useState(b?.month ? String(b.month) : '');
  const [d, setD] = useState(b?.day ? String(b.day) : '');
  const [y, setY] = useState(b?.year ? String(b.year) : '');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  if (b?.from_licence) return <View testID={`${idp}-licence`}><Text style={type.small}>Your birthday, <Text style={{ fontFamily: font.semi, color: color.ink }}>{b.label}</Text>, comes from your driver&apos;s licence.</Text></View>;
  const touch = () => { setOk(false); a.setError(null); };
  const save = async () => {
    const p = birthdayProblem(m, d, y);
    setErr(p); setOk(false);
    if (p) return;
    const r = await a.act('bd', () => api.call('account.profileAct', { body: { action: 'birthday', p: { month: m || null, day: d || null, year: y || null } } }));
    if (r.ok) { setOk(true); onSaved?.(); }
  };
  return (
    <View testID={`${idp}-form`}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Month</Text>
      <Wrap style={{ marginBottom: space.md }}>{MONTH_OPTIONS.map(([v, l]) => <Chip key={v} label={l.slice(0, 3)} on={m === String(v)} onPress={() => { setM(m === String(v) ? '' : String(v)); touch(); }} testID={`${idp}-m-${v}`} />)}</Wrap>
      <Wrap>
        <View style={{ flex: 1 }}><Field label="Day" keyboardType="number-pad" maxLength={2} value={d} onChangeText={(t) => { setD(t.replace(/\D/g, '')); touch(); }} autoComplete="birthdate-day" testID={`${idp}-d`} /></View>
        <View style={{ flex: 1 }}><Field label="Year (optional)" keyboardType="number-pad" maxLength={4} value={y} onChangeText={(t) => { setY(t.replace(/\D/g, '')); touch(); }} autoComplete="birthdate-year" testID={`${idp}-y`} /></View>
      </Wrap>
      {err ?? a.error ? <Small style={{ color: color.red, marginBottom: space.sm }}>{err ?? a.error}</Small> : null}
      {ok ? <Small style={{ marginBottom: space.sm }}>Saved.</Small> : null}
      <Button variant="outline" label={a.busy ? 'Saving' : 'Save my birthday'} busy={!!a.busy} onPress={() => void save()} testID={`${idp}-save`} />
    </View>
  );
}
