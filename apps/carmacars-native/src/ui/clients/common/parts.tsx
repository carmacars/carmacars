import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { SearchList } from '@/ui/search-list';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import * as Haptics from 'expo-haptics';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { RowPlace, rowLook, useButtonPlace, useOnDark, type ButtonPlace } from '@/ui/screen/place';
import { Icon } from '@/ui/icons';
import { Button, FIELD_BOX, useReducedMotion } from '@/ui/kit';
import type { ClientCtx, ClientProps } from '../types';

// Parts the common counterparts share: the button with the website's success morph and error nudge, the bottom sheet
// that stands for the website's dialogs, the select as a sheet of choices, and the GET form's field registry.

const haptic = (ok: boolean) => { if (Platform.OS !== 'web') void Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined); };

/** The website's error nudge (portable/motion: 4 oscillations in 280 ms); with Reduce Motion it holds still. */
export function useShake() {
  const reduce = useReducedMotion();
  const x = useRef(new Animated.Value(0)).current;
  const shake = () => {
    if (reduce) return;
    const step = (v: number) => Animated.timing(x, { toValue: v, duration: 56, useNativeDriver: true });
    Animated.sequence([step(-6), step(4.8), step(-3.3), step(1.8), step(0)]).start();
  };
  return { x, shake };
}

export type Morph = { ok: boolean; word?: string | null; at: number } | null;
/** A button's answer, as the website's moResult: ok shows the done word with a tick for 1.2 s and the success haptic;
 *  not ok nudges the button and gives the error haptic. */
export function useMorph() {
  const [m, setM] = useState<Morph>(null);
  useEffect(() => { if (!m) return; const t = setTimeout(() => setM(null), 1200); return () => clearTimeout(t); }, [m]);
  return { morph: m, result: (ok: boolean, word?: string | null) => { haptic(ok); setM({ ok, word, at: Date.now() }); } };
}

export type Look = 'primary' | 'ghost' | 'quiet' | 'danger';
const variantOf = (v: Look) => (v === 'primary' ? 'primary' : v === 'danger' ? 'primary' : v === 'quiet' ? 'ghost' : 'outline') as 'primary' | 'ghost' | 'outline';

/** A pill button that shows its result: the done word ("Saved") or the nudge. */
export function MorphButton({ label, onPress, look = 'primary', busy, busyLabel, disabled, why, morph, testID, style, place = null }: {
  label: string; onPress: () => void; look?: Look; busy?: boolean; busyLabel?: string; disabled?: boolean; why?: string | null; morph: Morph; testID?: string; style?: StyleProp<ViewStyle>;
  /** where a page's control sits (src/ui/screen/place.ts): in a card it is a red text action, in a head row a small one */ place?: ButtonPlace;
}) {
  const { x, shake } = useShake();
  // on the app's black or red panels (app-skin.ts) an outline or text action is white, a red button on red is white
  const onDark = useOnDark();
  const dark = place ? onDark : null;
  const lite = dark && look !== 'primary' && look !== 'danger';
  const row = place === 'row' || place === 'hero' ? rowLook(place, look === 'primary') : null;
  useEffect(() => { if (morph && !morph.ok) shake(); }, [morph]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = morph?.ok ? `✓ ${(morph.word ?? 'Done').replace(/\.$/, '')}` : null;
  return (
    <Animated.View style={[{ transform: [{ translateX: x }] }, style]}>
      {row ? <Button label={busy ? (busyLabel ?? 'Working') : done ?? label} onPress={onPress} {...row} size="sm" flat busy={busy} disabled={disabled || !!done} hint={disabled ? why ?? undefined : undefined} testID={testID} style={[row.style, morph && !morph.ok && { borderWidth: 1.5, borderColor: color.red }]} /> : <Button label={busy ? (busyLabel ?? 'Working') : done ?? label} onPress={onPress} variant={place === 'card' && look !== 'danger' && look !== 'ghost' ? 'text' : variantOf(look)} busy={busy} disabled={disabled || !!done}
        flat={!!place} size={place === 'head' || (place === 'card' && look === 'ghost') ? 'sm' : 'md'}
        hint={disabled ? (why ?? 'Fill in what is marked as needed on this screen first') : undefined} testID={testID}
        textStyle={lite || (dark && place === 'card') ? { color: color.white } : dark === 'red' && look === 'primary' ? { color: color.black } : undefined}
        style={[look === 'danger' && { backgroundColor: color.redPressed }, lite ? { borderColor: 'rgba(255,255,255,0.7)' } : null, dark === 'red' && look === 'primary' ? { backgroundColor: color.white } : null, morph && !morph.ok && { borderWidth: 1.5, borderColor: color.red }]} />}
      {disabled && why ? <Text style={[type.small, { marginTop: -space.xs, marginBottom: space.sm }]}>{why}</Text> : null}
    </Animated.View>
  );
}

/** The kit's button in the look of its place: a quiet chip among a row's own buttons, itself elsewhere. */
export function RowButton({ variant = 'primary', ...p }: Parameters<typeof Button>[0]) {
  const place = useButtonPlace();
  return place === 'row' || place === 'hero' ? <Button {...p} {...rowLook(place, variant === 'primary')} size="sm" flat /> : <Button variant={variant} {...p} />;
}

/** A bottom sheet: the website's dialog on a phone. The title is its heading; a tap outside or Close shuts it. */
export function Sheet({ open, title, onClose, children, testID, grouped }: { /** cards of rows on the grey page, as the iPhone's own settings */ grouped?: boolean; open: boolean; title: string; onClose: () => void; children: ReactNode; testID?: string }) {
  const reduce = useReducedMotion();
  return (
    <Modal visible={open} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={s.back} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[s.sheet, grouped && { backgroundColor: color.grouped }]} testID={testID} accessibilityViewIsModal>
          <View style={s.head}>
            <Text accessibilityRole="header" style={[type.h3, { flex: 1, flexShrink: 1 }]}>{title}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={s.x} hitSlop={6}><View style={s.xIn}><Icon name="close" size={16} tint={color.ink} stroke={2.2} /></View></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}><RowPlace.Provider value={null}>{children}</RowPlace.Provider></ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** The website's select: the chosen option's words in a box; a tap opens the choices in a sheet. */
export function Picker({ label, value, options, onChange, error, placeholder, testID, compact }: {
  label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; error?: string | null; placeholder?: string; testID?: string; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1] ?? placeholder ?? 'Choose';
  return (
    <>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityHint={error ?? undefined} onPress={() => setOpen(true)}
        style={[s.box, compact && { minHeight: TOUCH }, !!error && { borderColor: color.red }]}>
        {/* as wide as its words in a row of filters (flex: 1 gave them no width there), the whole line in a column */}
        <Text style={[type.body, { flexGrow: 1, flexShrink: 1, color: color.ink }]} numberOfLines={1}>{shown}</Text>
        <Icon name="down" size={18} tint={color.ink} />
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <SearchList items={options} find={([, l]) => l}>{([v, l]) => (
          <Pressable accessibilityRole="radio" accessibilityState={{ selected: v === value }} accessibilityLabel={l} onPress={() => { onChange(v); setOpen(false); }}
            style={[s.opt, v === value && { backgroundColor: color.field }]}>
            <Text style={[type.body, { flex: 1, color: color.ink, fontFamily: v === value ? font.semi : font.text }]}>{l}</Text>
            {v === value ? <Text style={[type.body, { color: color.red }]}>{'✓'}</Text> : null}
          </Pressable>
        )}</SearchList>
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- the screen
/** The screen a counterpart sits on, for parts drawn inside another counterpart without its ctx (Act inside a list).
 *  The screen renderer provides it. */
export const ScreenCtx = createContext<ClientCtx | null>(null);
const NO_SCREEN: ClientCtx = { open: () => undefined, reload: () => undefined, path: '' };
/** The ctx a part was given, else the screen's. Takes either form: { p, ctx } as the renderer calls it, or the web props. */
export function useProps<P extends object>(props: P | ClientProps<P>): { p: P; ctx: ClientCtx } {
  const screen = useContext(ScreenCtx);
  const given = props as Partial<ClientProps<P>> & P;
  if ('p' in props && given.p && typeof given.p === 'object') return { p: given.p, ctx: given.ctx ?? screen ?? NO_SCREEN };
  return { p: props as P, ctx: given.ctx ?? screen ?? NO_SCREEN };
}

// ---------------------------------------------------------------- the GET form (components/GetForm.tsx)
/** What a field inside a GET form gives the form: its name and value; and the form's submit (its "Show" button). The
 *  screen renderer's own inputs and submit buttons use it too. */
export interface FormValues { set: (name: string, value: string) => void; submit: () => void }
export const FormCtx = createContext<FormValues | null>(null);
export const useFormValues = () => useContext(FormCtx);

const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '88%', backgroundColor: color.white, paddingHorizontal: space.lg, paddingTop: space.md, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  xIn: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.pressSoft, alignItems: 'center', justifyContent: 'center' },
  x: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  box: { ...FIELD_BOX, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  opt: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, borderRadius: radius.sm }
});
