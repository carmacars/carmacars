import { mayUseAi } from '@/ai-permission';
import { useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { DashReadAnswer } from '@/logic/renter/shared';
import type { ReadingState } from '@/shared';
import { confirmQuestion } from '../../../../web/src/features/handover/reading.ts';
import { space, type } from '@/theme';
import { Button, Small, Wrap } from '@/ui/kit';

// The dashboard photo read by the website's reader (features/handover/DashReading.tsx, 0910): "Odometer 45,210 km, fuel 3/4:
// correct?" with one tap for yes; what cannot be read, or is not right, is typed. Shared by the renter's check-in, the
// return link and the staff one-screen check-in.
type Ask = () => Promise<{ ok: true; data: DashReadAnswer } | { ok: false }>;
const WAIT_MS = 20_000;

/** The photo is saved at `at`: ask the reader, and keep its answer while this is still the photo on the form. */
export async function readDash(set: (f: (s: ReadingState) => ReadingState) => void, at: { bucket: string; path: string }, ask: Ask, o: { askFirst?: boolean } = {}): Promise<void> {
  set((s) => ({ ...s, dash: at, ai: null, confirmed: false }));
  // a renter is asked first (App Store rule 5.1.2(i)); with Not now the boxes to type it stay
  if (o.askFirst && !(await mayUseAi('dash'))) return;
  const r = await Promise.race([ask().catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS))]);
  if (!r?.ok || r.data.odometer_km === null || r.data.fuel_eighths === null) return;
  const ai = { odometer_km: r.data.odometer_km, fuel_eighths: r.data.fuel_eighths, model: r.data.model };
  set((s) => (s.dash?.path === at.path ? { ...s, ai, confirmed: false } : s));
}

/** The question about what was read, or the boxes to type it (children). */
export function DashAnswer({ reading, onChange, children, testID }: { reading: ReadingState; onChange: (r: ReadingState) => void; children: ReactNode; testID: string }) {
  const [typing, setTyping] = useState(false);
  const path = reading.dash?.path;
  useEffect(() => { setTyping(false); }, [path]);
  const ai = reading.ai;
  const typeIt = () => { setTyping(true); onChange({ ...reading, confirmed: false }); };
  if (!ai || typing) return <>{children}</>;
  if (reading.confirmed) return (
    <View testID={`${testID}-confirmed`}>
      <Small>{`Odometer ${ai.odometer_km?.toLocaleString('en-CA')} km, fuel confirmed.`}</Small>
      <Button label="Change" variant="text" onPress={typeIt} />
    </View>
  );
  return (
    <View testID={`${testID}-ask`} style={{ marginVertical: space.sm }}>
      <Text style={[type.h3, { marginBottom: space.sm }]}>{confirmQuestion(ai.odometer_km ?? 0, ai.fuel_eighths ?? 0)}</Text>
      <Wrap><Button label="Yes, correct" onPress={() => onChange({ ...reading, confirmed: true })} testID={`${testID}-yes`} /><Button label="No, I will type it" variant="outline" onPress={typeIt} testID={`${testID}-no`} /></Wrap>
    </View>
  );
}
