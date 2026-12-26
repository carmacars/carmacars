import { createContext, useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { usePortalAct } from '@/api/portal';
import { IconTile } from '@/ui/look';
import type { IconName } from '@/ui/icons';
import { useBarAct } from '@/ui/head';
import type { BarKey } from '@/logic/bar-map';

// The frame's header buttons (the website's hd-act buttons: Guide, Assistant, Report a bug): a small icon and its word,
// drawn where the header puts them. Shared by GuideMe, AssistantLauncher and BugReportButton.
export type Glyph = 'guide' | 'book' | 'chat' | 'bug' | 'bell' | 'person' | 'cap' | 'people' | 'live' | 'new';
export function Icon({ g, size = 18, tint = color.ink }: { g: Glyph; size?: number; tint?: string }) {
  const p = { fill: 'none', stroke: tint, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...p}>
      {g === 'guide' ? <><Circle cx={12} cy={12} r={8.5} /><Path d="M15.5 8.5l-2 5-5 2 2-5z" /></> : null}
      {g === 'book' ? <><Path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><Path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z" /></> : null}
      {g === 'person' ? <><Circle cx={12} cy={8} r={4} /><Path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></> : null}
      {g === 'cap' ? <><Path d="M12 4.5L2.5 9.5 12 14.5l9.5-5z" /><Path d="M6.5 11.8V16.5c3 2.6 8 2.6 11 0v-4.7M21.5 9.5v5.5" /></> : null}
      {g === 'people' ? <><Circle cx={9} cy={8.5} r={3.5} /><Path d="M2.5 20a6.5 6.5 0 0 1 13 0M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 14.6a6.5 6.5 0 0 1 3.5 5.4" /></> : null}
      {g === 'live' ? <><Circle cx={12} cy={12} r={2} /><Path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></> : null}
      {g === 'new' ? <><Path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><Path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" /></> : null}
      {g === 'chat' ? <Path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" /> : null}
      {g === 'bell' ? <><Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><Path d="M10 20.5a2 2 0 0 0 4 0" /></> : null}
      {g === 'bug' ? <><Path d="M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" /><Path d="M12 9v9M4 13h4M16 13h4M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2M10 5l-1-2M14 5l1-2" /></> : null}
    </Svg>
  );
}

/** The same glyphs as the app's line icons, for the raised tiles of the More tab. */
const TILE: Record<Glyph, IconName> = { guide: 'compass', book: 'book', chat: 'chat', bug: 'bug', bell: 'bell', person: 'user', cap: 'cap', people: 'users', live: 'live', new: 'spark' };
const BAR_KEY: Partial<Record<Glyph, BarKey>> = { guide: 'guide', book: 'guide', chat: 'assistant', bug: 'bug', bell: 'alerts' };
/** Where the frame's buttons are drawn: 'quiet' = in the screen's bar (each tells it with useBarAct) and what the part
 *  shows over the page (Guide me's coach and offer), 'row' = rows of the More tab, false = an ordinary page part. */
export type HeadMode = false | 'row' | 'quiet';
export const HeadCompact = createContext<HeadMode>(false);

export function HeadButton({ g, label, onPress, on = false, disabled = false, hint, testID, expanded, count }: { g: Glyph; label: string; /** unread, on the bell */ count?: number; onPress: () => void; on?: boolean; disabled?: boolean; hint?: string; testID?: string; expanded?: boolean }) {
  const compact = useContext(HeadCompact);
  const key = BAR_KEY[g];
  useBarAct(key ?? 'page', compact === 'quiet' && key ? { label: g === 'bell' ? 'Alerts' : label, onPress, disabled, badge: g === 'bell' ? count : undefined } : null);
  if (compact === 'quiet') return null;
  if (compact === 'row') return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={onPress} testID={testID}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }, disabled && { opacity: 0.5 }]}>
      <IconTile icon={TILE[g]} size={32} />
      <Text style={[type.body, { color: color.ink, fontFamily: font.text, fontSize: 17, flex: 1 }]} numberOfLines={2}>{label}</Text>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color.groupedMark} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d="M9 6l6 6-6 6" /></Svg>
    </Pressable>
  );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={onPress} testID={testID} hitSlop={4}
      style={({ pressed }) => [s.head, on && s.on, pressed && { backgroundColor: color.field }, disabled && { opacity: 0.5 }]}>
      <Icon g={g} />
      <Text style={[type.label, { color: color.ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** A quiet button on the black cards (the coach card, the Stuck? prompt): white words, a thin white edge. */
export function DarkButton({ label, onPress, disabled = false, hint, testID }: { label: string; onPress: () => void; disabled?: boolean; hint?: string; testID?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} testID={testID} hitSlop={4}
      style={({ pressed }) => [s.dark, pressed && { backgroundColor: color.ink }, disabled && { opacity: 0.45 }]}>
      <Text style={[type.button, { color: color.white }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** A named portal step of this area (web/src/server/mobile/portal/fns-sframe.ts). */
export function useFn() {
  const act = usePortalAct();
  return <T = unknown>(name: string, p: Record<string, unknown> = {}) => act<T>('fn', `sframe.${name}`, p);
}

/** The words of a guide chapter (its HTML) as headings, paragraphs and list items. */
export function HtmlText({ html }: { html: string }): ReactNode {
  const words = (t: string) => t.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, '\'').replace(/\s+/g, ' ').trim();
  const blocks = [...html.matchAll(/<(h[1-6]|p|li|dt|dd|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => ({ tag: m[1]!.toLowerCase(), text: words(m[2] ?? '') })).filter((b) => b.text);
  if (!blocks.length) { const t = words(html); return t ? <Text style={type.body}>{t}</Text> : null; }
  return blocks.map((b, i) => (
    <Text key={i} accessibilityRole={b.tag.startsWith('h') ? 'header' : 'text'} style={[b.tag.startsWith('h') ? type.h3 : type.body, { marginBottom: space.sm }, b.tag.startsWith('h') && { marginTop: space.md }]}>
      {b.tag === 'li' ? `•  ${b.text}` : b.text}
    </Text>
  ));
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.groupedLine },
  compact: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: TOUCH, paddingHorizontal: space.md, borderRadius: radius.pill, alignSelf: 'flex-start', flexShrink: 1 },
  dark: { minHeight: TOUCH, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: color.white, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  on: { backgroundColor: color.track, borderBottomWidth: 2, borderBottomColor: color.red }
});
