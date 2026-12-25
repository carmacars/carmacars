import { Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Small } from '@/ui/kit';
import type { ClientComp } from '../types';

// Mirrors web/src/features/ads/ChannelChart.tsx: a bar per channel, requests in grey with the bookings inside them.
type ChannelRow = { channel: string; label: string; requests: number; bookings: number };
const GREY = color.groupedMark;
const Key = ({ tint, label }: { tint: string; label: string }) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 12, height: 12, borderRadius: radius.badge, backgroundColor: tint }} /><Small>{label}</Small></View>;

export const ChannelChart: ClientComp<{ rows: ChannelRow[] }> = ({ p }) => {
  if (!p.rows.length) return <Small testID="ads-chart-empty" style={{ marginBottom: space.md }}>No requests in these dates yet.</Small>;
  const max = Math.max(1, ...p.rows.map((r) => r.requests));
  const bar = (n: number, tint: string) => ({ position: 'absolute' as const, left: 0, top: 0, bottom: 0, width: `${(n / max) * 100}%` as const, backgroundColor: tint, borderRadius: radius.badge });
  return (
    <View testID="ads-chart" style={{ gap: space.md, marginBottom: space.lg }}>
      {p.rows.map((r) => (
        <View key={r.channel} accessible accessibilityLabel={`${r.label}: ${r.bookings} bookings of ${r.requests} requests`} style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
            <Text style={[type.small, { color: color.ink, flex: 1 }]}>{r.label}</Text><Text style={[type.small, { fontVariant: ['tabular-nums'] }]}>{r.bookings} of {r.requests}</Text>
          </View>
          <View style={{ height: 14, borderRadius: radius.badge, backgroundColor: color.track, overflow: 'hidden' }}><View style={bar(r.requests, GREY)} /><View style={bar(r.bookings, color.black)} /></View>
        </View>))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}><Key tint={GREY} label="Requests" /><Key tint={color.black} label="Bookings" /></View>
    </View>
  );
};
