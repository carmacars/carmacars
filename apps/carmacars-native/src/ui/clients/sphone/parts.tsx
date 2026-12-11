import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useIsFocused } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { color } from '@/theme';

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
