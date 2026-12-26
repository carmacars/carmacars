import { Children, isValidElement, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { color, font, space, textSize } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile } from '@/ui/look';

// REQ-998 (Dec 12 design pass): the app's grouped list, as iOS Settings draws one: a small grey heading, then white rows
// in one rounded group with hairlines between them. One component for every list of rows (More, Account, the portals'
// settings), never rebuilt per screen (REQ-791).
const SEP = color.groupedLine, HEAD = color.groupedText, QUIET = color.groupedMark;

export function ListGroup({ title, foot, children, testID }: { title?: string; foot?: string; children: ReactNode; testID?: string }) {
  const rows = Children.toArray(children).filter((c) => isValidElement(c));
  if (!rows.length) return null;
  return (
    <View style={s.group} testID={testID}>
      {title ? <Text accessibilityRole="header" style={s.head}>{title}</Text> : null}
      <View style={s.box}>{rows.map((r, i) => <View key={i}>{r}{i > 0 ? <View pointerEvents="none" style={[s.sep, isValidElement<{ icon?: IconName }>(r) && r.props.icon ? { left: space.md + 32 + space.md } : null]} /> : null}</View>)}</View>
      {foot ? <Text style={s.foot}>{foot}</Text> : null}
    </View>
  );
}

/** One row: a label (and a grey line under it), then a value, a switch, or a chevron when it opens something. */
export function ListRow({ label, hint, value, onPress, on, onToggle, tone, busy, testID, role = 'button', icon, picked, still, bare }: {
  /** a raised tile before the words */ icon?: IconName; /** one of a list of choices: the chosen one has a red tick */ picked?: boolean; /** busy keeps the grey line's own words (a switch that is locked) */ still?: boolean; /** inside a card that has its own padding */ bare?: boolean; label: string; hint?: string | null; value?: string | null; onPress?: () => void; on?: boolean; onToggle?: (v: boolean) => void;
  tone?: 'red'; busy?: boolean; testID?: string; role?: 'button' | 'link';
}) {
  const body = (
    <>
      {icon ? <IconTile icon={icon} size={32} tone="light" tint={tone === 'red' ? color.red : undefined} /> : null}
      <View style={{ flex: 1, minWidth: 0, paddingVertical: hint ? 10 : 8 }}>
        <Text style={[s.label, tone === 'red' && { color: color.red }]}>{label}</Text>
        {hint ? <Text style={s.hint}>{busy && !still ? 'One moment...' : hint}</Text> : null}
      </View>
      {value ? <Text style={s.value} numberOfLines={1}>{value}</Text> : null}
      {onToggle ? <Switch style={{ alignSelf: 'center' }} value={!!on} onValueChange={onToggle} disabled={busy} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} {...(Platform.OS === 'web' ? { activeThumbColor: color.white } : null)} accessibilityLabel={label} testID={testID} /> : null}
      {picked ? <Icon name="tick" size={22} tint={color.red} stroke={2.4} /> : null}
      {onPress && !onToggle && tone !== 'red' && picked === undefined ? <Icon name="next" size={18} tint={QUIET} /> : null}
    </>
  );
  if (!onPress || onToggle) return <View style={[s.row, bare && { paddingHorizontal: 0 }]}>{body}</View>;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint ?? undefined} accessibilityState={picked === undefined ? undefined : { selected: picked }} disabled={busy} onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]} testID={testID}>{body}</Pressable>
  );
}

const s = StyleSheet.create({
  group: { marginBottom: space.lg },
  head: { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: color.ink, marginBottom: 8, marginLeft: 4 },
  foot: { fontFamily: font.text, fontSize: 13, color: HEAD, marginTop: 6, marginHorizontal: space.md },
  box: { backgroundColor: color.white, borderRadius: 16, overflow: 'hidden' },
  // the hairline starts under the words, as on iOS; the row itself keeps the full width (a margin moved the row too)
  sep: { position: 'absolute', top: 0, right: 0, left: space.md, height: StyleSheet.hairlineWidth, backgroundColor: SEP },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingHorizontal: space.md, gap: space.md },
  label: { fontFamily: font.text, fontSize: 17, lineHeight: 22, color: color.ink },
  hint: { fontFamily: font.text, fontSize: 13, lineHeight: 17, color: HEAD, marginTop: 1 },
  value: { fontFamily: font.text, fontSize: 17, color: HEAD, maxWidth: '55%' }
});
