// Native drawing of the website's PickupCountdown (features/portal/PickupCountdown.tsx), as the demo portals use it.
// The steps tracker is the shared Milestones counterpart (../booking/changes.tsx).
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Row } from '@/ui/kit';

const two = (n: number) => String(n).padStart(2, '0');
export function Countdown({ until, place, testID }: { until: string; place?: string | null; testID: string }) {
  const [left, setLeft] = useState(() => new Date(until).getTime() - Date.now());
  useEffect(() => {
    const at = new Date(until).getTime();
    const t = setInterval(() => setLeft(at - Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  const t = Math.max(0, Math.floor(left / 1000));
  const p = { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
  if (left <= 0) return <View testID={testID} style={{ padding: space.lg }}><Text style={type.h3}>It&apos;s pickup time</Text>{place ? <Text style={type.small}>{place}</Text> : null}</View>;
  const tiles: Array<[string, string]> = [[String(p.d), p.d === 1 ? 'day' : 'days'], [two(p.h), 'hours'], [two(p.m), 'min'], [two(p.s), 'sec']];
  return (
    <View testID={testID} accessibilityLabel={`Pickup in ${p.d} days ${p.h} hours ${p.m} minutes`} style={{ padding: space.lg, backgroundColor: color.field, borderRadius: 12, gap: space.sm }}>
      <Text style={type.label}>Pickup in</Text>
      <Row>{tiles.map(([v, w]) => <View key={w} style={{ flex: 1, alignItems: 'center', paddingVertical: space.sm, backgroundColor: color.white, borderRadius: 8 }}><Text style={[type.h2, { fontVariant: ['tabular-nums'], marginTop: 0, marginBottom: 0 }]}>{v}</Text><Text style={type.small}>{w}</Text></View>)}</Row>
      {place ? <Text style={type.small}>{place}</Text> : null}
    </View>
  );
}
