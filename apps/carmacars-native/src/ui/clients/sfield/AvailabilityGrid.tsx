import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, Field } from '@/ui/kit';
import type { ClientComp } from '../types';
import { PARTS, WEEKDAYS, WEEKDAYS_SHORT, availabilityWords, cell, dayCells, partCells, toggleCell, toggleMany, type Availability } from './model';
import { failed, Msg, useField } from './parts';

// web/src/features/field-portal/AvailabilityGrid.tsx: when a field person can usually work. A week of mornings, afternoons
// and evenings, each a big toggle, a weekday or a part toggled at once from its label, and a note. On Welcome (a required
// onboarding step), Profile and My shifts.
type Props = { value: Availability | null; testId?: string; submit?: string; onboarding?: boolean };

export const AvailabilityGrid: ClientComp<Props> = ({ p, ctx }) => {
  const { value, testId = 'availability', submit = 'Save my availability', onboarding = false } = p;
  const { fn } = useField();
  const [slots, setSlots] = useState<string[]>(value?.slots ?? []);
  const [note, setNote] = useState(value?.note ?? '');
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const tap = (next: string[]) => { void Haptics.selectionAsync().catch(() => undefined); setSlots(next); };
  const save = async () => {
    setMsg(null);
    if (!slots.length) { setMsg({ ok: false, text: 'Tick at least one time you can usually work.' }); return; }
    setPending(true);
    const r = await fn<{ onboarded: boolean }>('availability', { slots, note });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: failed(r) }); return; }
    setMsg({ ok: true, text: onboarding && r.data.onboarded ? 'Saved. Your portal is open.' : 'Saved. Fleet plans the shifts from it.' });
    ctx.reload();
  };
  const on = new Set(slots);
  return (
    <View testID={testId}>
      <View accessibilityLabel="When you can usually work">
        <View style={s.row}>
          <View style={s.lead} />
          {PARTS.map((pt) => (
            <Pressable key={pt.key} accessibilityRole="button" accessibilityLabel={`Every ${pt.label.toLowerCase()}`} onPress={() => tap(toggleMany(slots, partCells(pt.key)))} style={s.head}>
              <Text style={[type.label, { textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{pt.label}</Text>
              <Text style={[type.small, { fontSize: 11, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{pt.hours}</Text>
            </Pressable>))}
        </View>
        {WEEKDAYS.map((w, i) => (
          <View key={w} style={s.row}>
            <Pressable accessibilityRole="button" accessibilityLabel={`All of ${w}`} onPress={() => tap(toggleMany(slots, dayCells(i + 1)))} style={[s.lead, s.dayBtn]}>
              <Text style={type.label} maxFontSizeMultiplier={1.2}>{WEEKDAYS_SHORT[i]}</Text>
            </Pressable>
            {PARTS.map((pt) => {
              const c = cell(i + 1, pt.key);
              const yes = on.has(c);
              return (
                <Pressable key={c} testID={`avail-${c}`} accessibilityRole="checkbox" accessibilityState={{ checked: yes }} accessibilityLabel={`${w} ${pt.label.toLowerCase()}`}
                  onPress={() => tap(toggleCell(slots, c))} style={[s.cell, yes && s.cellOn]}>
                  <Text style={s.tickText}>{yes ? '✓' : ''}</Text>
                </Pressable>);
            })}
          </View>))}
      </View>
      <Text accessibilityLiveRegion="polite" style={[type.body, { marginVertical: space.sm }]}>{availabilityWords(slots)}</Text>
      <Field label="Anything else (optional)" value={note} maxLength={300} onChangeText={setNote} placeholder="For example: no Sundays before noon, exams in December" testID={`${testId}-note`} />
      <Button label={pending ? 'Saving' : submit} busy={pending} onPress={() => void save()} testID={`${testId}-save`} />
      <Msg m={msg} />
    </View>
  );
};

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.xs, marginBottom: space.xs },
  lead: { width: 48 },
  head: { flex: 1, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  dayBtn: { minHeight: TOUCH, justifyContent: 'center' },
  cell: { flex: 1, minHeight: TOUCH, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, alignItems: 'center', justifyContent: 'center' },
  cellOn: { backgroundColor: color.red, borderColor: color.red },
  tickText: { fontFamily: font.displayHeavy, fontSize: 18, color: color.white }
});
