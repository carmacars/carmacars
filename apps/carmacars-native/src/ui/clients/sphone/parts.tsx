import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { color, font, textSize } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile } from '@/ui/look';

// Parts the staff phone and the caller pop-up share. Every portal page carries both; a page under another one in the
// stack stays mounted, so only the page on top draws them (one phone screen, one caller card).
export const useOnTop = (): boolean => useIsFocused();

/** The website's line icons (stroke 1.7, round ends). */
export const Ic = ({ d, c = color.ink, size = 24, w = 1.7, box = 24 }: { d: string; c?: string; size?: number; w?: number; box?: number }) => (
  <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"><Path d={d} /></Svg>
);
export const MINIMIZE = 'M3 12h10';
export const CROSS = 'm4 4 8 8M12 4l-8 8';

/** The website's role="status" line: read out by VoiceOver and TalkBack when it changes. */
export function useAnnounce(text: string): void {
  const [said, setSaid] = useState('');
  useEffect(() => { if (text && text !== said) { AccessibilityInfo.announceForAccessibility(text); setSaid(text); } }, [text, said]);
}

/** A link in a caller card. */
export const link = { color: color.ink, textDecorationLine: 'underline', fontFamily: font.semi } as const;
/** One thing to know about the caller: its picture, the answer, and under it what it is. */
export function Kv({ k, icon, children, testID, onPress, urgent }: { k: string; icon: IconName; children: ReactNode; testID: string; onPress?: () => void; urgent?: boolean }) {
  return (
    <Pressable disabled={!onPress} accessibilityRole={onPress ? 'link' : undefined} onPress={onPress} style={({ pressed }) => [s.kv, pressed && { opacity: 0.6 }]}>
      <IconTile icon={icon} size={36} tone={urgent ? 'red' : 'light'} />
      <View style={{ flex: 1, minWidth: 0 }}><View testID={testID}>{children}</View><Text style={s.k}>{k}</Text></View>
      {onPress ? <Icon name="next" size={16} tint={color.groupedMark} /> : null}
    </Pressable>);
}
const s = StyleSheet.create({
  kv: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.hair },
  k: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: color.groupedText }
});
