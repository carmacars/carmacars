import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, LayoutAnimation, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile } from '@/ui/look';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { color, font, motion, radius, space, type } from '@/theme';
import { Appear, Button, Card, Chip, useReducedMotion, Words, Wrap } from '@/ui/kit';
import { Pop } from '@/ui/moves';

// The account and link screens' own parts (REQ-844 slice 1), in the kit's design: the portal page head, a titled card,
// the definition rows, the one-of choices, a copy button and the site's moments (paid, signed, a new tier).

/** The portal page head (PageHeader): one purpose line, an action under it. The title only where the title bar does not say it. */
export function Head({ title, purpose, kicker, action }: { title?: string; purpose?: string | null; kicker?: string | null; action?: ReactNode }) {
  return (
    <Appear style={{ marginBottom: space.md }}>
      {kicker ? <Text style={[type.eyebrow, { color: color.red, marginBottom: space.xs }]}>{kicker}</Text> : null}
      {title ? <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{title}</Text> : null}
      {purpose ? <Text style={[type.body, { color: color.muted }]}>{purpose}</Text> : null}
      {action ? <View style={{ marginTop: space.sm, alignSelf: 'flex-start' }}>{action}</View> : null}
    </Appear>
  );
}

/** The head of a guide (renter, owner, investor): the dark panel with the red line under the title. */
export function GuideHead({ kicker, title, promise, foot }: { kicker: string; title: string; promise?: string | null; foot?: string | null }) {
  return (
    <Appear style={{ backgroundColor: color.black, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg }}>
      <Text style={[type.eyebrow, { marginBottom: space.xs }]}>{kicker}</Text>
      <Text accessibilityRole="header" style={[type.h1, { color: color.white }]}>{title}</Text>
      <View style={{ width: 48, height: 3, backgroundColor: color.red, marginVertical: space.sm }} />
      {promise ? <Text style={[type.body, { color: color.white }]}>{promise}</Text> : null}
      {foot ? <Text style={[type.small, { color: color.quiet, marginTop: space.md }]}>{foot}</Text> : null}
    </Appear>
  );
}

/** A portal card with its title (display face) and an optional aside. */
export function Section({ title, aside, children, testID, delay = 0, tint, icon, fold }: { title?: string | null; aside?: ReactNode; children?: ReactNode; testID?: string; delay?: number; tint?: boolean; /** a raised tile before the title */ icon?: IconName; /** closed until its title is tapped */ fold?: boolean }) {
  const [open, setOpen] = useState(!fold);
  const head = title ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1, flexGrow: 1 }}>
      {icon ? <IconTile icon={icon} size={36} /> : null}
      <Text accessibilityRole="header" style={[type.h3, { flexShrink: 1 }]}>{title}</Text>
    </View>
  ) : <View />;
  if (fold) return (
    <Appear delay={delay}>
      <Card testID={testID}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title ?? undefined} hitSlop={12} onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity')); setOpen(!open); }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>{head}<View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={18} tint={color.onDark} /></View></Pressable>
        {open ? <View style={{ marginTop: space.lg }}>{children}</View> : null}
      </Card>
    </Appear>
  );
  return (
    <Appear delay={delay}>
      <Card testID={testID} style={tint ? { backgroundColor: color.field } : undefined}>
        {title || aside ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: icon ? 'center' : 'flex-start', gap: space.sm, marginBottom: icon ? space.md : space.sm }}>
            {head}
            {aside}
          </View>
        ) : null}
        {children}
      </Card>
    </Appear>
  );
}

/** Lets an email or a link wrap after "@" or "/" and not mid word. For shown words only, never a copied value. */
export const breakable = (s: string) => s.replace(/[@/]/g, '$&\u200B');

/** Label and value rows (the portals' pt-dl): the label quiet above, the value below. */
export function Dl({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <View style={{ gap: space.sm, marginBottom: space.sm }}>
      {rows.map(([k, v], i) => (
        <View key={`${k}-${i}`}>
          <Text style={[type.small, { color: color.muted }]}>{k}</Text>
          {/* REQ-1323: a changed text is not selectable, so the break mark is never copied */}
          {typeof v === 'string' || typeof v === 'number' ? <Text style={[type.body, { color: color.ink }]} selectable={breakable(String(v)) === String(v)}>{breakable(String(v))}</Text> : v}
        </View>
      ))}
    </View>
  );
}

/** One choice of a group (a radio): a round mark, the title and an optional line under it. */
export function Radio({ label, body, on, onPress, disabled, testID }: { label: string; body?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={[s.radio, on && { borderColor: color.ink }, disabled && { opacity: 0.5 }]}>
      <View style={[s.dot, on && { borderColor: color.red }]}>{on ? <Pop style={s.dotIn} /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{label}</Text>
        {body ? <Text style={type.small}>{body}</Text> : null}
      </View>
    </Pressable>
  );
}

/** "Copy": the phone's share sheet with the text (Copy is its first action), and the word Copied after. */
export function CopyButton({ text, label = 'Copy', done = 'Copied', testID, outline }: { text: string; label?: string; done?: string; testID?: string; outline?: boolean }) {
  const [ok, setOk] = useState(false);
  return <Button label={ok ? done : label} variant={outline ? 'outline' : 'text'} testID={testID} style={[{ alignSelf: 'flex-start', minHeight: 40 }, outline && { paddingHorizontal: space.lg }]}
    onPress={() => { void Share.share({ message: text }).then((r) => { if (r.action !== Share.dismissedAction) setOk(true); }).catch(() => undefined); }} />;
}

/** A line saying what happened (the alerts of the site: ok, error, warning). */
export function Say({ tone, children, testID }: { tone: 'ok' | 'bad' | 'warn' | 'info'; children: ReactNode; testID?: string }) {
  const bg = tone === 'ok' ? color.okSoft : tone === 'warn' ? color.warnSoft : tone === 'bad' ? color.redSoft : color.field;
  const fg = tone === 'ok' ? color.okStrong : tone === 'warn' ? color.warn : tone === 'bad' ? color.red : color.ink;
  return (
    <Appear>
      <View testID={testID} accessibilityRole={tone === 'bad' ? 'alert' : undefined} accessibilityLiveRegion="polite" style={{ backgroundColor: bg, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
        <Words style={[type.body, { color: fg }]}>{children}</Words>
      </View>
    </Appear>
  );
}

export type MomentKind = 'receipt' | 'signed' | 'tier' | 'sent';
const MOMENT_WORDS: Record<MomentKind, string> = { receipt: 'Paid', signed: 'Signed', tier: 'New tier', sent: 'Sent' };
/** The site's moments (features/motion/moment.ts): over a dim scrim, a 300 ms pop of the mark, a hold, then a fade; about
 *  1.6 s in all, with the phone's success haptic. With Reduce Motion only the haptic. */
export function Moment({ kind, play, label }: { kind: MomentKind; play: boolean; label?: string }) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const scrim = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const was = useRef(false);
  useEffect(() => {
    if (!play || was.current) return;
    was.current = true;
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (reduce) return;
    setOpen(true);
    scrim.setValue(0); pop.setValue(0);
    const a = Animated.sequence([
      Animated.parallel([Animated.timing(scrim, { toValue: 1, duration: motion.fast, useNativeDriver: true }), Animated.spring(pop, { toValue: 1, speed: 14, bounciness: 10, useNativeDriver: true })]),
      Animated.delay(900),
      Animated.timing(scrim, { toValue: 0, duration: motion.slow, useNativeDriver: true })
    ]);
    a.start(() => setOpen(false));
    return () => a.stop();
  }, [play, reduce, scrim, pop]);
  if (!open) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={() => setOpen(false)}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: scrim }]} accessibilityViewIsModal accessibilityLabel={label ?? MOMENT_WORDS[kind]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.black, opacity: 0.6 }]} />
        <Animated.View style={[s.mark, { transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
          <Text style={s.tick}>{kind === 'tier' ? '★' : '✓'}</Text>
        </Animated.View>
        <Text style={[type.h2, { color: color.white, marginTop: space.lg, textAlign: 'center' }]}>{label ?? MOMENT_WORDS[kind]}</Text>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  radio: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.md, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, marginBottom: space.sm, backgroundColor: color.white },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  dotIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  scrim: { alignItems: 'center', justifyContent: 'center', padding: space.xl },
  mark: { width: 112, height: 112, borderRadius: 56, borderWidth: 4, borderColor: color.white, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  tick: { color: color.white, fontSize: 56, lineHeight: 64, fontFamily: font.displayHeavy }
});

/** Account's two tabs (the site's PortalTabs on /account/profile): Profile and Notifications. */
export function AccountTabs({ on }: { on: 'profile' | 'notifications' }) {
  const router = useRouter();
  return (
    <Wrap style={{ marginBottom: space.md }}>
      <Chip label="Profile" on={on === 'profile'} onPress={() => { if (on !== 'profile') router.replace('/account/profile' as never); }} testID="tab-profile" />
      <Chip label="Notifications" on={on === 'notifications'} onPress={() => { if (on !== 'notifications') router.replace('/account/notifications' as never); }} testID="tab-notifications" />
    </Wrap>
  );
}
