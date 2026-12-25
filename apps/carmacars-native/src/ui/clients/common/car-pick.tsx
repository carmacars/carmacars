import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { filterCars, NO_CAR_CHOICE, type CarFacts } from '@/shared';
import { space, type } from '@/theme';
import { Field } from '@/ui/kit';
import { CarFilterFields, loadIndex } from './car-filter';
import { Picker } from './parts';

// REQ-1078: the website's CarPicker (web/src/features/car-picker/CarPicker.tsx) on the phone: a search box (make, model, year,
// plate, car ID, owner), the car filter (REQ-1356: whose car, make, model, class) and the car list. Same rules as the website:
// they come from the one model file. Takes the same props as the old Pick and Select, so every car picker swaps in place.
export function CarPick({ label = 'Car', value, onChange, options, none, placeholder, disabled, testID, error }: {
  label?: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]>; none?: string; placeholder?: string;
  disabled?: boolean; testID?: string; error?: string | null; hideLabel?: boolean; help?: string }) {
  const act = usePortalAct();
  const [index, setIndex] = useState<ReadonlyMap<string, CarFacts>>(new Map());
  useEffect(() => { let on = true; void loadIndex(act).then((m) => { if (on) setIndex(m); }); return () => { on = false; }; }, [act]);
  const [q, setQ] = useState(''); const [choice, setChoice] = useState(NO_CAR_CHOICE);
  const first = options.find(([v]) => v === '');
  const cars = useMemo(() => options.filter(([v]) => v !== '').map(([id, l]) => ({ id, label: l })), [options]);
  const facts = useMemo(() => cars.map((c) => index.get(c.id)), [cars, index]);
  const shown = useMemo(() => filterCars(cars, index, q, choice, value), [cars, index, q, choice, value]);
  return (
    <View style={{ marginBottom: space.md }}>
      {cars.length > 6 ? <>
        <Field label={`Find ${label.toLowerCase()}`} value={q} onChangeText={setQ} placeholder="Make, model, year, plate or car ID" autoCapitalize="none" autoCorrect={false} editable={!disabled} testID={testID ? `${testID}-search` : undefined} />
        <CarFilterFields facts={facts} value={choice} onChange={setChoice} testID={testID ?? 'car'} />
      </> : null}
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Picker label={label} value={value} onChange={onChange} error={error} placeholder={none ?? first?.[1] ?? placeholder ?? 'Choose the car'} testID={testID}
        options={[['', none ?? first?.[1] ?? placeholder ?? 'Choose the car'], ...shown.map((c): [string, string] => [c.id, c.label])]} />
    </View>
  );
}
