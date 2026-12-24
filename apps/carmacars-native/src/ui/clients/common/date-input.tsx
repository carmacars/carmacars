import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { torontoToday } from './rules';
import { useFormValues } from './parts';

// components/DateInput.tsx: the one date field of the portals. On the phone: the system date picker, and for a date and
// time a second picker for the time in 15-minute steps (the website's time list). The value keeps the website's form:
// YYYY-MM-DD, YYYY-MM-DDTHH:MM or HH:MM, Toronto wall-clock time. Clear empties it, as the website's popover does.
export type DateKind = 'date' | 'datetime-local' | 'time';

export function DateBox({ kind, value, onChange, label, min, error, required, testID, hideLabel }: {
  kind: DateKind; value: string; onChange: (v: string) => void; label: string; hideLabel?: boolean; min?: string; error?: string | null; required?: boolean; testID?: string;
}) {
  const [day = '', time = ''] = kind === 'datetime-local' ? value.split('T') : kind === 'time' ? ['', value] : [value, ''];
  const clear = !required && !!value ? <Button label="Clear" variant="text" onPress={() => onChange('')} testID={testID ? `${testID}-clear` : undefined} /> : null;
  if (kind === 'date') return <View><WhenField label={label} mode="date" value={day} onChange={onChange} min={min?.slice(0, 10)} error={error} testID={testID} hideLabel={hideLabel} />{clear}</View>;
  if (kind === 'time') return <View><WhenField label={label} mode="time" value={time} onChange={onChange} error={error} testID={testID} hideLabel={hideLabel} />{clear}</View>;
  // a date and time: the day first; a time without a day takes today's (the website's setTime)
  return (
    <View>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label={label} mode="date" value={day} onChange={(d) => onChange(`${d}T${time || '09:00'}`)} min={min?.slice(0, 10)} error={error} testID={testID} />
        <WhenField label="Time" mode="time" value={time} onChange={(t) => onChange(`${day || torontoToday()}T${t}`)} testID={testID ? `${testID}-time` : undefined} />
      </Row>
      {clear}
    </View>
  );
}

type P = { type?: DateKind; value?: string; defaultValue?: string; min?: string; max?: string; name?: string; id?: string; placeholder?: string; required?: boolean; disabled?: boolean; 'aria-label'?: string; 'data-testid'?: string };
/** The counterpart of the website's DateInput as a page places it: inside a GET form, by its name. */
export const DateInput: ClientComp<P> = ({ p }) => {
  const kind = p.type ?? 'date';
  const [v, setV] = useState(p.value ?? p.defaultValue ?? '');
  const form = useFormValues();
  useEffect(() => { if (p.name) form?.set(p.name, v); }, [p.name, v, form]);
  const label = p['aria-label'] ?? p.placeholder ?? (kind === 'time' ? 'Time' : kind === 'date' ? 'Date' : 'Date and time');
  // a field with no words of its own stands under the page's label: "Date" over it would say it twice
  return <DateBox kind={kind} value={v} onChange={setV} label={label} hideLabel={kind !== 'datetime-local' && !p['aria-label'] && !p.placeholder} min={p.min} required={p.required} testID={p['data-testid'] ?? p.id} />;
};
