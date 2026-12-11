import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApp } from '@/app-state';
import { space } from '@/theme';
import { Chip, Field, Wrap } from '@/ui/kit';
import { MAKES, yearChoices } from '../../../../web/src/features/vin/vin.ts';

export interface Ymm { year: string; make: string; model: string }
/** Year, make and model from lists (the site's YearMakeModel, features/vin/VinEntry.tsx): the models of a make and year come
 *  from the server. The application and the earnings calculator draw it. */
export function YearMakeModel({ value, onChange, errs = {}, prefix = 'apply' }: { value: Ymm; onChange: (v: Ymm) => void; errs?: { year?: string; make?: string; model?: string }; prefix?: string }) {
  const { api } = useApp();
  const [models, setModels] = useState<string[] | null>(null);
  const years = yearChoices();
  useEffect(() => {
    setModels(null);
    const y = Number(value.year);
    if (!value.make || !(y >= 1980)) return;
    void api.call('apply.models', { body: { make: value.make, year: y } }).then((r) => setModels(r.ok ? (r.data as string[]) : []));
  }, [api, value.make, value.year]);
  const makeMatches = value.make && !MAKES.includes(value.make) ? MAKES.filter((m) => m.toLowerCase().startsWith(value.make.toLowerCase())).slice(0, 8) : [];
  return (
    <View testID={`${prefix}-ymm`}>
      <Field label="Year" value={value.year} onChangeText={(t) => onChange({ ...value, year: t.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" error={errs.year} help={`${years[years.length - 1]} to ${years[0]}`} testID={`${prefix}-year`} />
      <Field label="Make" value={value.make} onChangeText={(t) => onChange({ ...value, make: t, model: '' })} error={errs.make} autoCorrect={false} testID={`${prefix}-make`} />
      {makeMatches.length ? <Wrap style={{ marginBottom: space.md }}>{makeMatches.map((m) => <Chip key={m} label={m} on={false} onPress={() => onChange({ ...value, make: m, model: '' })} />)}</Wrap> : null}
      <Field label="Model" value={value.model} onChangeText={(t) => onChange({ ...value, model: t })} error={errs.model} autoCorrect={false} testID={`${prefix}-model`} />
      {models && models.length ? <Wrap style={{ marginBottom: space.md }}>{models.filter((m) => !value.model || m.toLowerCase().includes(value.model.toLowerCase())).slice(0, 12).map((m) => <Chip key={m} label={m} on={m === value.model} onPress={() => onChange({ ...value, model: m })} />)}</Wrap> : null}
    </View>
  );
}
