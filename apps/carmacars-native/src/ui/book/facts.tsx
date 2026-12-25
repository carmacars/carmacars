import { StyleSheet, Text, View } from 'react-native';
import { color, font } from '@/theme';
import { useWindow } from '@/ui/layout';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile } from '@/ui/look';

// REQ-1323: a car's facts with a picture before each, in place of tables of labels and values (the car page, Admin's car).
const WORDS: Array<[RegExp, IconName]> = [[/seat/i, 'seat'], [/gearbox|transmission/i, 'gearbox'], [/electric|charge|range/i, 'bolt'], [/fuel|tank/i, 'fuel'], [/km|kilomet|odometer/i, 'speed'], [/year|date|within|hour|before pickup/i, 'calendar'],
  [/door|lock/i, 'lock'], [/trim|colour|class/i, 'tag'], [/drive\b|wheel/i, 'gear'], [/age|driver/i, 'user'], [/licen|permit/i, 'file'], [/card|deposit|fee|pay/i, 'wallet'], [/airport/i, 'plane'], [/deliver|picked up/i, 'truck'], [/collect|pickup|location/i, 'pin']];
export const factIcon = (k: string): IconName => WORDS.find(([re]) => re.test(k))?.[1] ?? 'car';

export type Fact = { icon?: string; value: string; label: string };
export function IconFacts({ facts, dark = false }: { facts: Fact[]; dark?: boolean }) {
  const { width, fontScale } = useWindow();
  const each = width >= 640 ? '22%' : fontScale > 1.2 || width < 340 ? '100%' : '46%';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {facts.map((f) => (
        <View key={f.label} accessible accessibilityLabel={`${f.label}: ${f.value}`} style={[s.fact, { flexBasis: each, backgroundColor: dark ? '#1C1C1E' : '#F4F4F7' }]}>
          <Icon name={(f.icon as IconName | undefined) ?? factIcon(f.label)} size={22} tint={dark ? color.white : color.ink} />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={[s.v, dark && { color: color.white }]}>{f.value}</Text><Text style={[s.l, dark && { color: '#A1A1A8' }]}>{f.label}</Text></View>
        </View>))}
    </View>
  );
}

/** Sentences that need a line each: an icon, the point in bold, and what it means. */
export function FactRows({ rows, flip = false }: { rows: Array<[string, string]>; /** the second part is the point (a refund's share) */ flip?: boolean }) {
  return (
    <View style={s.rows}>
      {rows.map(([k, v], i) => (
        <View key={k} style={[s.row, i > 0 && s.hair]} accessible accessibilityLabel={`${k}: ${v}`}>
          <IconTile icon={flip ? 'clock' : factIcon(k)} size={36} />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}><Text style={s.t}>{flip ? v : k}</Text><Text style={s.d}>{flip ? k : v}</Text></View>
        </View>))}
    </View>
  );
}

const s = StyleSheet.create({
  fact: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, minHeight: 58 },
  v: { fontFamily: font.semi, fontSize: 15, lineHeight: 19, color: color.ink }, l: { fontFamily: font.text, fontSize: 13, lineHeight: 17, color: '#6E6E73' },
  rows: { borderRadius: 16, backgroundColor: '#F4F4F7', paddingHorizontal: 14 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12, alignItems: 'center' }, hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#D9D9E0' },
  t: { fontFamily: font.semi, fontSize: 16, lineHeight: 21, color: color.ink }, d: { fontFamily: font.text, fontSize: 14, lineHeight: 20, color: '#55555B' }
});
