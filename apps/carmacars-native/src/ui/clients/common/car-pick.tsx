import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { filterCars, whoseChoices, type CarFacts } from '@/shared';
import { space, type } from '@/theme';
import { Field } from '@/ui/kit';
import { Picker } from './parts';

// REQ-1078: the website's CarPicker (web/src/features/car-picker/CarPicker.tsx) on the phone: a search box (make, model, year,
// plate, car ID, owner), a "whose car" choice (company cars, a partner, an owner) and the car list. Same rules as the website:
// they come from the one model file. Takes the same props as the old Pick and Select, so every car picker swaps in place.
let loaded: Promise<Map<string, CarFacts>> | null = null;
type Act = ReturnType<typeof usePortalAct>;
function loadIndex(act: Act): Promise<Map<string, CarFacts>> {
  loaded ??= act<{ status: number; body: { cars?: CarFacts[] } }>('fn', 'common.carIndex', {})
    .then((r) => new Map(((r.ok ? r.data.body.cars : null) ?? []).map((c) => [c.id, c] as const))).catch(() => { loaded = null; return new Map<string, CarFacts>(); });
  return loaded;
}

export function CarPick({ label = 'Car', value, onChange, options, none, placeholder, disabled, testID, error }: {
  label?: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]>; none?: string; placeholder?: string;
  disabled?: boolean; testID?: string; error?: string | null; hideLabel?: boolean; help?: string }) {
  const act = usePortalAct();
  const [index, setIndex] = useState<ReadonlyMap<string, CarFacts>>(new Map());
  useEffect(() => { let on = true; void loadIndex(act).then((m) => { if (on) setIndex(m); }); return () => { on = false; }; }, [act]);
  const [q, setQ] = useState(''); const [whose, setWhose] = useState('');
  const first = options.find(([v]) => v === '');
  const cars = useMemo(() => options.filter(([v]) => v !== '').map(([id, l]) => ({ id, label: l })), [options]);
  const choices = useMemo(() => whoseChoices(cars, index), [cars, index]);
  const shown = useMemo(() => filterCars(cars, index, q, whose, value), [cars, index, q, whose, value]);
  return (
    <View style={{ marginBottom: space.md }}>
      {cars.length > 6 ? <>
        <Field label={`Find ${label.toLowerCase()}`} value={q} onChangeText={setQ} placeholder="Make, model, year, plate or car ID" autoCapitalize="none" autoCorrect={false} editable={!disabled} testID={testID ? `${testID}-search` : undefined} />
        {choices.length > 1 ? <View style={{ marginBottom: space.md }}><Picker label="Whose car" value={whose} options={choices.map((c) => [c.key, c.label])} onChange={setWhose} testID={testID ? `${testID}-whose` : undefined} compact /></View> : null}
      </> : null}
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Picker label={label} value={value} onChange={onChange} error={error} placeholder={none ?? first?.[1] ?? placeholder ?? 'Choose the car'} testID={testID}
        options={[['', none ?? first?.[1] ?? placeholder ?? 'Choose the car'], ...shown.map((c): [string, string] => [c.id, c.label])]} />
    </View>
  );
}
