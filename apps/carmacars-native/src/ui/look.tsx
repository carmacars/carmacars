import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { color, font, lift, radius, space, textSize, type, tapRoom } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { useWindow } from '@/ui/layout';
import { DropIn } from '@/ui/moves';
import { img } from '@/ui/book/img';
import type { CarPic } from '../../../../web/src/features/phone/Phone.tsx';

// REQ-1323 (the owner, Dec 24: "there's still so many parts of the app that look unfinished and not polished", "Almost every
// screen is bothering me"): the parts every screen is built from. One idea holds them together, the same as on the
// widgets: a car stands on a lit stage, and what matters is raised from the page. Black, white, true greys, and red only
// for what needs the person.

const HAIR = color.hair, GREY = color.groupedText;
/** The space between the parts of a screen, the page's side space, and a card's inside. */
export const GAP = 12, EDGE = space.lg, PAD = 14;
/** A raised surface: a card, a tile, a chip. A tight contact shadow and a soft wide one, as the site's --shadow-1. */
export const RAISED: ViewStyle = { backgroundColor: color.white, borderRadius: 16, boxShadow: lift.card } as ViewStyle;

/** A small raised tile with a line icon: before a row, a number or a title. red: this one needs the person. */
export function IconTile({ icon, size = 36, tone = 'light', tint }: { icon: IconName; size?: number; tone?: 'light' | 'ink' | 'red' | 'ok'; /** the line's own colour */ tint?: string }) {
  const [a, b, t] = tone === 'ink' ? [color.nightTop, color.black, color.white] : tone === 'red' ? [color.redTop, color.red, color.white] : tone === 'ok' ? [color.okSoft, color.okSoft, color.okStrong] : [color.white, color.fill, color.ink];
  const id = `it-${tone}`;
  return (
    <View style={[{ width: size, height: size, borderRadius: size * 0.28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, tone === 'light' && { borderWidth: StyleSheet.hairlineWidth, borderColor: HAIR }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={a} /><Stop offset="1" stopColor={b} /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg>
      <View><Icon name={icon} size={Math.round(size * 0.56)} tint={tint ?? t} /></View>
    </View>
  );
}

/** A person: their first letters in a round grey gradient. */
export function Avatar({ name, size = 44, tone = 'light' }: { name: string; size?: number; tone?: 'light' | 'ink' }) {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase() || '?';
  const id = `av-${tone}`;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%"><Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={tone === 'ink' ? color.nightLine : color.wash} /><Stop offset="1" stopColor={tone === 'ink' ? color.black : color.fillLine} /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#${id})`} /></Svg>
      <Text allowFontScaling={false} style={{ fontFamily: font.display, fontSize: size * 0.36, color: tone === 'ink' ? color.white : color.nightLine }}>{letters}</Text>
    </View>
  );
}

/** A car's picture as the website names it (web/src/server/car-pics.ts), for CarStage. */
export const picOf = (p: CarPic | null | undefined) => ({ cutout: p?.cut ? img(p.cut) : null, photo: p?.photo ? img(p.photo) : null });
/** The height of a car's picture across a card or a page: the website's 3:2, so the photo is never cut at the roof or the wheels. */
export const carHeight = (width: number, most = 280) => Math.min(most, Math.round(width / 1.5));
/** A car's picture. REQ-1425 (the owner, Dec 26: "a mashup of different styles"): the photo of its card on the website, everywhere
 *  the car is shown; only a car with no photo stands as its side cutout on the lit stage (the widgets' look), and one with
 *  neither is a line car, never another customer's car (REQ-1425: a car with only sample drawings shows the drawing its website card shows). */
export function CarStage({ cutout, photo, alt, style, dark = false, icon = 30, children }: { cutout?: string | null; photo?: string | null; alt?: string; style?: StyleProp<ViewStyle>; dark?: boolean; icon?: number; children?: ReactNode }) {
  const id = dark ? 'stage-d' : 'stage-l';
  const [bad, setBad] = useState<string | null>(null); // a picture that does not load leaves the line car, never an empty stage
  if (cutout && cutout === bad) cutout = null;
  if (photo && photo === bad) photo = null;
  if (photo) cutout = null;
  return (
    <View accessible={!!alt} accessibilityLabel={alt} style={[{ borderRadius: 12, overflow: 'hidden', backgroundColor: dark ? color.night : color.fill }, style]}>
      {photo ? <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} onError={() => setBad(photo!)} /> : (
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 60" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={dark ? color.nightLine : color.white} /><Stop offset="0.7" stopColor={dark ? color.night : color.hair} /><Stop offset="1" stopColor={dark ? color.stage : color.fillLine} /></LinearGradient>
            <RadialGradient id={`${id}-s`} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor={color.black} stopOpacity={dark ? 0.6 : 0.3} /><Stop offset="1" stopColor={color.black} stopOpacity={0} /></RadialGradient>
          </Defs>
          <Rect width="100" height="60" fill={`url(#${id})`} />
          <Ellipse cx="50" cy="50" rx="44" ry="5" fill={`url(#${id}-s)`} />
        </Svg>
      )}
      {cutout ? <Image source={{ uri: cutout }} style={{ position: 'absolute', left: '6%', right: '6%', top: '10%', bottom: '13%' }} contentFit="contain" contentPosition="bottom" transition={200} onError={() => setBad(cutout!)} />
        : photo ? null : <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><Icon name="car" size={icon} tint={dark ? color.mark : color.onDark} /></View>}
      {children}
    </View>
  );
}

/** A section's title with how many it holds and one quiet action at the right. */
export function SectionHead({ title, count, action, onAction, actionID, style }: { title: string; count?: number | string | null; action?: string; onAction?: () => void; actionID?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20, marginBottom: 10 }, style]}>
      <Text accessibilityRole="header" style={[type.h3, { fontSize: textSize.title, lineHeight: 25, flexShrink: 1 }]}>{title}</Text>
      {count === undefined || count === null ? null : <View style={s.count}><Text allowFontScaling={false} style={s.countT}>{count}</Text></View>}
      <View style={{ flex: 1 }} />
      {action && onAction ? <Pressable testID={actionID} accessibilityRole="button" onPress={onAction} style={tapRoom(20)}><Text style={[type.label, { color: color.red, fontSize: textSize.sub }]}>{action}</Text></Pressable> : null}
    </View>
  );
}

/** At most four figures at the top of a screen (style guide, Density): an icon, the number, what it counts. A zero is quiet. */
export function Figures({ items, style }: { items: Array<{ key: string; icon: IconName; value: string | number; label: string; hint?: string | null; urgent?: boolean; onPress?: () => void }>; style?: StyleProp<ViewStyle> }) {
  const four = useWindow().width >= 640;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }, style]}>
      {items.map((f) => {
        const quiet = String(f.value) === '0';
        return (
          <Pressable key={f.key} disabled={!f.onPress} onPress={f.onPress} accessibilityRole={f.onPress ? 'button' : 'text'} accessibilityLabel={`${f.label}: ${f.value}${f.hint ? `, ${f.hint}` : ''}`}
            style={({ pressed }) => [RAISED, s.figure, { width: four ? '22%' : '46%' }, pressed && { backgroundColor: color.field }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[s.num, quiet && { color: color.quiet }, f.urgent && { color: color.red }]} numberOfLines={1} adjustsFontSizeToFit>{f.value}</Text>
              <IconTile icon={f.icon} size={32} tone={f.urgent ? 'red' : 'light'} />
            </View>
            <Text style={s.figLabel} numberOfLines={1}>{f.label}</Text>
            {f.hint ? <Text style={s.figHint} numberOfLines={1}>{f.hint}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** One thing in a list, raised: what it is (a car on its stage, a face or an icon), its name, one line about it, and at the
 *  right the one figure or word that matters. The rest opens on a tap. */
export function ItemRow({ lead, title, sub, right, rightSub, badge, foot, onPress, label, testID }: { lead?: ReactNode; title: string; sub?: string | null; right?: string | null; rightSub?: string | null; badge?: ReactNode; foot?: ReactNode; onPress?: () => void; label?: string; testID?: string }) {
  const lines = useWindow().fontScale > 1.2 ? undefined : 3; // large text is never cut
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={label ?? [title, sub, right, rightSub].filter(Boolean).join(', ')}
      style={({ pressed }) => [RAISED, { padding: 12, marginBottom: 10 }, pressed && { backgroundColor: color.field }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {lead}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={s.itemT} numberOfLines={lines && 4}>{title}</Text>
          {sub ? <Text style={s.itemS} numberOfLines={lines}>{sub}</Text> : null}
          {badge ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>{badge}</View> : null}
        </View>
        {right ? <View style={{ alignItems: 'flex-end', maxWidth: '36%' }}><Text style={s.itemR} numberOfLines={1}>{right}</Text>{rightSub ? <Text style={s.itemS} numberOfLines={1}>{rightSub}</Text> : null}</View> : null}
        {onPress ? <Icon name="next" size={16} tint={color.groupedMark} /> : null}
      </View>
      {foot ? <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR }}>{foot}</View> : null}
    </Pressable>
  );
}

/** A state as a word on its own soft colour, with a dot. */
export function Pill({ label, tone = 'grey' }: { label: string; tone?: 'grey' | 'red' | 'ok' | 'warn' | 'ink' }) {
  const [bg, fg] = { grey: [color.fill, color.nightLine], red: [color.redSoft, color.redPressed], ok: [color.okSoft, color.okStrong], warn: [color.warnSoft, color.warn], ink: [color.black, color.white] }[tone] as [string, string];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: bg, alignSelf: 'flex-start', maxWidth: '100%' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg }} /><Text style={{ fontFamily: font.semi, fontSize: textSize['2xs'], lineHeight: 15, color: fg, flexShrink: 1 }}>{label}</Text>
    </View>
  );
}

/** One line that opens on a tap: its icon, its name, a short line, and the rest under it when open. */
export function FoldCard({ icon, title, sub, children, start = false, testID, style }: { icon?: IconName; title: string; sub?: string | null; children: ReactNode; start?: boolean; testID?: string; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(start);
  // the page can ask for it after it is drawn (Edit at the top of a booking opens the edit form further down)
  useEffect(() => { if (start) setOpen(true); }, [start]);
  return (
    <View style={[RAISED, { marginBottom: 10 }, style]} testID={testID}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, padding: 12, paddingRight: PAD }}>
        {icon ? <IconTile icon={icon} /> : null}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={s.itemT}>{title}</Text>{sub ? <Text style={s.itemS}>{sub}</Text> : null}</View>
        <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}><Icon name="down" size={18} tint={color.onDark} /></View>
      </Pressable>
      {open ? start ? <View style={s.inside}>{children}</View> : <DropIn style={s.inside}>{children}</DropIn> : null}
    </View>
  );
}

/** Nothing here: its icon raised in the middle, one short sentence, and what to do about it. */
export function Nothing({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 36, paddingHorizontal: EDGE, gap: 10 }}>
      <View style={[RAISED, { borderRadius: radius.lg }]}><IconTile icon={icon} size={64} /></View>
      <Text style={[type.h3, { textAlign: 'center', marginTop: 4 }]}>{title}</Text>
      {body ? <Text style={[type.small, { fontSize: textSize.sub, lineHeight: 21, textAlign: 'center', maxWidth: 300 }]}>{body}</Text> : null}
      {action}
    </View>
  );
}

const s = StyleSheet.create({
  count: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, backgroundColor: color.hair, alignItems: 'center', justifyContent: 'center' },
  countT: { fontFamily: font.semi, fontSize: textSize.xs, color: color.nightLine, fontVariant: ['tabular-nums'] },
  figure: { flexGrow: 1, padding: PAD, gap: 2 },
  num: { fontFamily: font.displayHeavy, fontSize: textSize.big, lineHeight: 36, color: color.ink, letterSpacing: -0.6, fontVariant: ['tabular-nums'], flexShrink: 1 },
  figLabel: { fontFamily: font.semi, fontSize: textSize.sm, lineHeight: 18, color: color.ink },
  figHint: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: GREY },
  inside: { paddingHorizontal: PAD, paddingBottom: PAD },
  itemT: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  itemS: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: GREY },
  itemR: { fontFamily: font.display, fontSize: textSize.body, lineHeight: 21, color: color.ink, fontVariant: ['tabular-nums'] }
});
