import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { type } from '@/theme';
import type { ClientComp } from '../types';
import { claimPaceWords } from './model';

// web/src/features/sales-leads/ClaimPace.tsx. The two limits on claiming (1152): how many leads the person holds of their cap
// (and the wins to the next slot), and the next claim in mm:ss, counting down each second.
type Props = { held: number; max: number; nextAt: string | null; cooldown: number; paced: boolean; winsToNext?: number | null };
export const ClaimPace: ClientComp<Props> = ({ p }) => {
  const { held, max, nextAt, cooldown, paced, winsToNext = null } = p;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!nextAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [nextAt]);
  return <Text style={type.small} testID="lead-pace">{claimPaceWords({ held, max, nextAt, cooldown, paced, winsToNext }, now)}</Text>;
};
