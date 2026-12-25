import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { space } from '@/theme';
import { Badge, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { heatWords, type HeatReason } from './model';

// web/src/features/sales-leads/LeadHeat.tsx (7556, REQ-1337). One line on a lead: Live or Hot, and why. The minutes move here; the
// list is read again by the live updates.
type Props = { hot: boolean; live: boolean; reasons: HeatReason[] };
export function LeadHeatLine({ hot, live, reasons }: Props) {
  const [now, setNow] = useState<number>();
  const timed = reasons.some((r) => r.since);
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => { if (AppState.currentState === 'active') setNow(Date.now()); }, 30_000);
    return () => clearInterval(t);
  }, [timed]);
  const words = heatWords({ hot, reasons }, now);
  if (!words) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs, marginTop: space.xs }} testID="lead-heat">
      {live ? <Badge label="Live" tone="red" /> : hot ? <Badge label="Hot" /> : null}
      <Small style={{ flexShrink: 1 }}>{words}</Small>
    </View>
  );
}
export const LeadHeat: ClientComp<Props> = ({ p }) => <LeadHeatLine hot={p.hot} live={p.live} reasons={p.reasons ?? []} />;
