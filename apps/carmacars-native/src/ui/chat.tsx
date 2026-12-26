import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { color, font, lift, radius, textSize } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { useReducedMotion } from '@/ui/kit';

// REQ-1323 (the owner, Dec 24: "there's still so many parts of the app that look unfinished and not polished"): the parts of
// every conversation of the app, one look for all of them (REQ-791): Messages, a trip's messages, the live chat with
// CarmaCars and the staff assistant. Ours stands right in black, theirs left in white, and what one person writes in a
// row holds together: the corners between two bubbles are tight, the last one says when.
export const OUT = color.night, PAGE = color.grouped, GREY = color.groupedText, HAIR = color.hair;
const BIG = 20, TIGHT = 6;

export function BubbleBox({ mine, first = true, last = true, bare = false, tone, children, testID, label }: { mine: boolean; /** the first or last of what this person wrote in a row */ first?: boolean; last?: boolean; /** a picture fills the bubble to its edge */ bare?: boolean; tone?: 'note'; children: ReactNode; testID?: string; label?: string }) {
  const near = { [mine ? 'borderTopRightRadius' : 'borderTopLeftRadius']: first ? BIG : TIGHT, [mine ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: TIGHT };
  return (
    <View testID={testID} accessible={!!label} accessibilityLabel={label}
      style={[s.bubble, { alignSelf: mine ? 'flex-end' : 'flex-start', backgroundColor: mine ? OUT : color.white, marginTop: first ? 10 : 2 }, near, bare && { padding: 3 }, tone === 'note' && s.note, !last && { marginBottom: 0 }]}>
      {children}
    </View>
  );
}
export const said = (mine: boolean) => ({ fontFamily: font.text, fontSize: textSize.body, lineHeight: 22, color: mine ? color.white : color.ink }) as const;

/** Under the last bubble of a row: when, how it came, and whether it was read. */
export const Under = ({ mine, children, bad, testID }: { mine: boolean; children: ReactNode; bad?: boolean; testID?: string }) => (
  <Text testID={testID} style={[s.under, { alignSelf: mine ? 'flex-end' : 'flex-start' }, bad && { color: color.red, fontFamily: font.semi }]}>{children}</Text>
);
/** The day a stretch of messages was written. */
export const DayLine = ({ children }: { children: ReactNode }) => <View style={s.day}><Text accessibilityRole="header" style={s.dayT}>{children}</Text></View>;
/** What the system says between two people: joined, called, ended. */
export const SysLine = ({ children, icon, testID }: { children: ReactNode; icon?: IconName; testID?: string }) => (
  <View style={s.sys} testID={testID}>{icon ? <Icon name={icon} size={15} tint={GREY} /> : null}<Text style={s.sysT}>{children}</Text></View>
);

/** Somebody writes: three dots that breathe (still with Reduce Motion). */
export function Typing({ label, testID }: { label: string; testID?: string }) {
  const reduce = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    loop.start(); return () => loop.stop();
  }, [reduce, t]);
  return (
    <View testID={testID} accessible accessibilityLiveRegion="polite" accessibilityLabel={label}>
      <View style={[s.bubble, { alignSelf: 'flex-start', backgroundColor: color.white, marginTop: 10, borderBottomLeftRadius: TIGHT, flexDirection: 'row', gap: 5, paddingVertical: 14 }]}>
        {[0, 1, 2].map((i) => <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.mark, opacity: reduce ? 0.7 : t.interpolate({ inputRange: [0, 0.15 + i * 0.2, 0.35 + i * 0.2, 1], outputRange: [0.35, 1, 0.35, 0.35] }) }} />)}
      </View>
      <Under mine={false}>{label}</Under>
    </View>
  );
}

/** Where one writes: a round button for what goes with it, the words in a pill, and a round send button inside the pill. */
export function ChatBar({ value, onChange, onSend, canSend, busy = false, placeholder, label, left, right, sendLabel = 'Send', inputID, sendID, editable = true, max = 4000, tone, style }: {
  value: string; onChange: (v: string) => void; onSend: () => void; canSend: boolean; busy?: boolean; placeholder: string; label: string; left?: ReactNode; /** in the pill while there is nothing to send */ right?: ReactNode;
  sendLabel?: string; inputID?: string; sendID?: string; editable?: boolean; max?: number; tone?: 'note'; style?: StyleProp<ViewStyle>;
}) {
  const on = canSend && !busy;
  return (
    <View style={[s.bar, style]}>
      {left}
      <View style={[s.pill, tone === 'note' && { backgroundColor: color.warnSoft, borderColor: color.warnLine }]}>
        <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={color.mark} multiline maxLength={max} accessibilityLabel={label} editable={editable} testID={inputID}
          {...(Platform.OS === 'web' ? { rows: 1 } : null)} style={s.input} />
        {right && !value.trim() && !busy ? right : (
          <Pressable accessibilityRole="button" accessibilityLabel={sendLabel} accessibilityState={{ disabled: !on, busy }} disabled={!on} onPress={onSend} testID={sendID} style={s.sendTap}>
            {({ pressed }) => <View style={[s.send, { backgroundColor: on ? (pressed ? color.redPressed : color.red) : color.onDarkStrong }]}><Icon name={tone === 'note' ? 'tick' : 'send'} size={20} tint={color.white} stroke={2.4} /></View>}
          </Pressable>)}
      </View>
    </View>
  );
}
/** A round grey button beside or in the pill. */
export const RoundButton = ({ icon, label, onPress, on = false, disabled = false, testID, plain = false, size = 40 }: { icon: IconName; label: string; onPress: () => void; on?: boolean; disabled?: boolean; testID?: string; plain?: boolean; size?: number }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, expanded: on }} disabled={disabled} onPress={onPress} testID={testID} style={[s.sendTap, disabled && { opacity: 0.4 }]}>
    {({ pressed }) => <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }, !plain && { backgroundColor: on ? OUT : pressed ? color.fillLine : color.hair }]}><Icon name={icon} size={22} tint={on && !plain ? color.white : color.ink} /></View>}
  </Pressable>
);
/** A question to start with: one tap asks it. */
export const AskChip = ({ text, onPress, icon = 'chat', testID }: { text: string; onPress: () => void; icon?: IconName; testID?: string }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={text} onPress={onPress} testID={testID} style={({ pressed }) => [s.ask, pressed && { backgroundColor: color.wash }]}>
    <Icon name={icon} size={20} tint={color.red} /><Text style={s.askT}>{text}</Text><Icon name="next" size={16} tint={color.groupedMark} />
  </Pressable>
);

const s = StyleSheet.create({
  bubble: { maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: BIG, gap: 4, overflow: 'hidden', boxShadow: lift.bubble } as ViewStyle,
  note: { alignSelf: 'stretch', maxWidth: '100%', backgroundColor: color.warnSoft, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  under: { fontFamily: font.text, fontSize: textSize['2xs'], lineHeight: 16, color: GREY, marginTop: 4, marginHorizontal: 6, maxWidth: '82%' },
  day: { alignSelf: 'center', marginTop: 18, marginBottom: 6, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: color.hair },
  dayT: { fontFamily: font.semi, fontSize: textSize['2xs'], lineHeight: 16, color: color.nightMid },
  sys: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 6, marginTop: 10, maxWidth: '88%' },
  sysT: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: GREY, textAlign: 'center', flexShrink: 1 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingHorizontal: 12, paddingVertical: 8 },
  pill: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', minHeight: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: color.onDarkStrong, backgroundColor: PAGE },
  input: { flex: 1, minWidth: 0, minHeight: 42, maxHeight: 132, paddingLeft: 16, paddingRight: 4, paddingTop: 11, paddingBottom: 10, fontFamily: font.text, fontSize: textSize.body, lineHeight: 21, color: color.ink, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : null) },
  sendTap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: color.white, boxShadow: lift.bubble } as ViewStyle,
  askT: { flex: 1, minWidth: 0, fontFamily: font.medium, fontSize: textSize.body, lineHeight: 21, color: color.ink }
});
