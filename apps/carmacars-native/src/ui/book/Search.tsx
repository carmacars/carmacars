import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { torontoDay } from '@/logic/format';
import { SEARCH as W } from '@/logic/book/web';
import { color, radius, shadow, space } from '@/theme';
import { Button } from '@/ui/kit';
import { DateRange, Seg, TimeSelect } from '@/ui/book/parts';

/** The home search (features/home/SearchForm.tsx): dates, times and pickup or delivery, carried to Cars. */
export function DateSearch() {
  const { config } = useApp();
  const router = useRouter();
  const [d, setD] = useState({ from: '', to: '' });
  const [tf, setTf] = useState('10:00');
  const [tt, setTt] = useState('10:00');
  const [mode, setMode] = useState<'pickup' | 'delivery'>('pickup');
  const [err, setErr] = useState('');
  const today = torontoDay();
  const go = () => {
    if (d.from && !d.to) { setErr(W.noReturn); return; }
    const q: Record<string, string> = {};
    if (d.from) Object.assign(q, { from: d.from, to: d.to, tf, tt });
    if (mode === 'delivery') q.mode = 'delivery';
    router.push({ pathname: '/cars', params: q } as never);
  };
  return (
    <View style={s.search} accessibilityLabel={W.label}>
      <DateRange from={d.from} to={d.to} min={today} maxDays={config?.rules.max_days ?? 30} onChange={(v) => { setD(v); setErr(''); }} error={err} testID="home-dates" />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <TimeSelect label={W.pickupTime} value={tf} onChange={setTf} />
        <TimeSelect label={W.returnTime} value={tt} onChange={setTt} />
      </View>
      <Seg label={W.mode} options={[['pickup', W.collect], ['delivery', W.deliver]] as const} value={mode} onChange={setMode} />
      <Button label={W.go} onPress={go} testID="home-search" />
    </View>
  );
}

const s = StyleSheet.create({
  search: { gap: space.lg, padding: space.lg, marginTop: space.md, backgroundColor: color.white, borderRadius: radius.lg, ...shadow }
});
