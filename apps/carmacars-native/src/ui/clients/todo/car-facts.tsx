import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Notice, P } from '@/ui/kit';
import type { ClientComp } from '../types';
import { PopBox } from './areas';
import { Buttons, CountChip, useCall, Why, type Prompt } from './parts';

// Admin > Today (migration 0094; web features/admin/todo/CarFacts.tsx): a car whose VIN fits several trims, and a car
// whose gearbox or seats nobody confirmed. One step each. The car's title, description and search text are made again.
// The gearboxes are copied from web features/vin/vin.ts GEARBOXES.
const GEARBOXES = ['Automatic', 'Automatic (CVT)', 'Automatic (dual-clutch)', 'Manual'] as const;
const SEATS = [2, 4, 5, 6, 7, 8, 9];

function useSave(reload: () => void) {
  const { pending, run } = useCall();
  const [err, setErr] = useState<string | null>(null);
  const save = async (action: string, payload: Record<string, unknown>) => {
    setErr(null);
    const r = await run((act) => act('ops', action, payload));
    if (!r.ok) { setErr(r.message); return; }
    reload();
  };
  return { pending, err, save };
}

export const TrimPick: ClientComp<{ p: Prompt; testId: string }> = ({ p: { p, testId }, ctx }) => {
  const { pending, err, save } = useSave(ctx.reload);
  return (
    <PopBox label="Pick the trim" title={p.title} testId={testId}>
      <P style={type.small}>The VIN fits each of these. Press the one on the car&apos;s papers or its badge.</P>
      <View accessibilityLabel="Trims">
        {(p.candidates ?? []).map((t) => <Button key={t} label={t} disabled={pending} onPress={() => void save('vehicle_pick_trim', { vehicle_id: p.vehicle_id, trim: t })} testID={`${testId}-pick`} />)}
        <Button label="None of these" variant="outline" disabled={pending} onPress={() => void save('vehicle_pick_trim', { vehicle_id: p.vehicle_id, trim: null })} testID={`${testId}-none`} />
      </View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </PopBox>
  );
};

export const SpecsConfirm: ClientComp<{ p: Prompt; testId: string }> = ({ p: { p, testId }, ctx }) => {
  const { pending, err, save } = useSave(ctx.reload);
  const [gear, setGear] = useState<string | null>(GEARBOXES.find((g) => g === p.transmission) ?? null);
  const [seats, setSeats] = useState<number | null>(p.seats ?? null);
  return (
    <PopBox label="Confirm" title={p.title} testId={testId}>
      <P style={type.small}>Check the car or its papers. The listing shows these to renters.</P>
      <Text style={[type.label, { marginBottom: space.xs }]}>Gearbox</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel="Gearbox">
        {GEARBOXES.map((g) => <CountChip key={g} label={g} on={gear === g} onPress={() => setGear(g)} testID={`${testId}-gear`} />)}
      </View>
      <Text style={[type.label, { marginBottom: space.xs }]}>Seats{p.seats_default ? ' (the usual number for its body: check it)' : ''}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel="Seats">
        {SEATS.map((n) => <CountChip key={n} label={String(n)} on={seats === n} onPress={() => setSeats(n)} testID={`${testId}-seats`} />)}
      </View>
      <Buttons>
        <Button label={pending ? 'Saving' : 'Save'} busy={pending} disabled={!gear || !seats} onPress={() => void save('vehicle_confirm_specs', { vehicle_id: p.vehicle_id, transmission: gear, seats })} testID={`${testId}-save`} />
      </Buttons>
      <Why why={!gear || !seats ? 'Choose the gear and seats first' : null} />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </PopBox>
  );
};
