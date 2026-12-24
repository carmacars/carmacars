import { Children, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { color, font, space } from '@/theme';
import { Icon } from '@/ui/icons';

// REQ-998 (Dec 12 design pass): the app's grouped list, as iOS Settings draws one: a small grey heading, then white rows
// in one rounded group with hairlines between them. One component for every list of rows (More, Account, the portals'
// settings), never rebuilt per screen (REQ-791).
const SEP = '#C6C6C8', HEAD = '#6E6E73', QUIET = '#C4C4C7';

export function ListGroup({ title, foot, children, testID }: { title?: string; foot?: string; children: ReactNode; testID?: string }) {
  const rows = Children.toArray(children).filter((c) => isValidElement(c));
  if (!rows.length) return null;
  return (
    <View style={s.group} testID={testID}>
      {title ? <Text accessibilityRole="header" style={s.head}>{title}</Text> : null}
      <View style={s.box}>{rows.map((r, i) => <View key={i}>{r}{i > 0 ? <View pointerEvents="none" style={s.sep} /> : null}</View>)}</View>
      {foot ? <Text style={s.foot}>{foot}</Text> : null}
    </View>
  );
}

/** One row: a label (and a grey line under it), then a value, a switch, or a chevron when it opens something. */
export function ListRow({ label, hint, value, onPress, on, onToggle, tone, busy, testID, role = 'button' }: {
  label: string; hint?: string | null; value?: string | null; onPress?: () => void; on?: boolean; onToggle?: (v: boolean) => void;
  tone?: 'red'; busy?: boolean; testID?: string; role?: 'button' | 'link';
}) {
  const body = (
    <>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: hint ? 8 : 0 }}>
        <Text style={[s.label, tone === 'red' && { color: color.red }]} numberOfLines={2}>{label}</Text>
        {hint ? <Text style={s.hint}>{busy ? 'One moment...' : hint}</Text> : null}
      </View>
      {value ? <Text style={s.value} numberOfLines={1}>{value}</Text> : null}
      {onToggle ? <Switch value={!!on} onValueChange={onToggle} disabled={busy} trackColor={{ true: '#34C759', false: '#E9E9EA' }} thumbColor={color.white} accessibilityLabel={label} testID={testID} /> : null}
      {onPress && !onToggle && tone !== 'red' ? <Icon name="next" size={18} tint={QUIET} /> : null}
    </>
  );
  if (!onPress || onToggle) return <View style={s.row}>{body}</View>;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint ?? undefined} disabled={busy} onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]} testID={testID}>{body}</Pressable>
  );
}

const s = StyleSheet.create({
  group: { marginBottom: space.lg },
  head: { fontFamily: font.medium, fontSize: 13, color: HEAD, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6, marginLeft: space.md },
  foot: { fontFamily: font.text, fontSize: 13, color: HEAD, marginTop: 6, marginHorizontal: space.md },
  box: { backgroundColor: color.white, borderRadius: 12, overflow: 'hidden' },
  // the hairline starts under the words, as on iOS; the row itself keeps the full width (a margin moved the row too)
  sep: { position: 'absolute', top: 0, right: 0, left: space.md, height: StyleSheet.hairlineWidth, backgroundColor: SEP },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.md, gap: space.sm },
  label: { fontFamily: font.text, fontSize: 17, color: color.ink },
  hint: { fontFamily: font.text, fontSize: 13, color: HEAD, marginTop: 1 },
  value: { fontFamily: font.text, fontSize: 17, color: HEAD, maxWidth: '55%' }
});
