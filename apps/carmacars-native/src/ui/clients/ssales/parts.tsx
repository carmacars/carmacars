import { useState, type ReactNode } from 'react';
import { SearchList } from '@/ui/search-list';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Notice, useReducedMotion } from '@/ui/kit';
import { usePortalAct, type ActResult } from '@/api/portal';
import { Icon } from '@/ui/icons';
import { Pop } from '@/ui/moves';

// Parts shared by this area's counterparts: the web's select as a sheet of options, a radio line, a dialog,
// the hint beside a greyed-out button (web WhyDisabled), the ok or error line, and the office action (vaAct).

/** vaAct(action, p) as the website calls it (fns-ssales.ts 'ssales.va'). */
export function useVa() {
  const act = usePortalAct();
  return <T = Record<string, unknown>>(action: string, p: Record<string, unknown> = {}) => act<T>('fn', 'ssales.va', { action, p });
}
export type Res<T = unknown> = ActResult<T>;

/** The web's alert line under a form: ok (role status) or error (role alert). */
export function Msg({ ok, text }: { ok: boolean; text: string }) {
  return <Appear><Notice tone={ok ? 'ok' : 'bad'}>{text}</Notice></Appear>;
}

/** web WhyDisabled: what to do first, shown only while there is a reason. */
export function Why({ why }: { why: string | null | false | undefined }) {
  return why ? <Text style={[type.small, { marginTop: space.xs }]}>{why}</Text> : null;
}

/** One radio choice, at least 48 high. */
export function Radio({ label, sub, on, onPress, testID }: { label: string; sub?: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={sub ? `${label}. ${sub}` : label} onPress={onPress} style={[s.radio, !!sub && { alignItems: 'flex-start' }]}>
      <View style={[s.dot, !!sub && { marginTop: 2 }, on && { borderColor: color.red }]}>{on ? <Pop style={s.dotIn} /> : null}</View>
      <View style={{ flex: 1, flexShrink: 1 }}>
        <Text style={[type.body, sub ? { fontFamily: font.semi, color: color.ink } : null]}>{label}</Text>
        {sub ? <Text style={type.small}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

/** The web's select: shows the chosen option, opens a sheet of options. */
export function Pick<V extends string>({ label, value, options, onChange, placeholder, error, testID }: { label: string; value: V | ''; options: Array<[V, string]>; onChange: (v: V) => void; placeholder?: string; error?: string | null; testID?: string }) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1] ?? placeholder ?? '';
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityHint="Opens the choices" onPress={() => setOpen(true)}
        style={[s.pick, !!error && { borderColor: color.red }]}>
        <Text style={[type.body, { flexGrow: 1, flexShrink: 1, color: options.some(([v]) => v === value) ? color.ink : color.muted }]} numberOfLines={2}>{shown}</Text>
        <Icon name="down" size={18} tint={color.muted} />
      </Pressable>
      {error ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red, marginTop: space.xs }]}>{error}</Text> : null}
      <Sheet open={open} title={label} close={() => setOpen(false)}>
        <SearchList items={options} find={([, l]) => l}>{([v, l]) => <Radio label={l} on={v === value} onPress={() => { onChange(v); setOpen(false); }} />}</SearchList>
      </Sheet>
    </View>
  );
}

/** A dialog as a bottom sheet: the web's <dialog> with its title. */
export function Sheet({ open, title, close, children }: { open: boolean; title: string; close: () => void; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <Modal visible={open} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={close}>
      <Pressable style={s.back} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.sheetWrap} pointerEvents="box-none">
        <View style={s.sheet} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>{title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Copy a link: the app has no clipboard module (expo-clipboard is not in package.json), so the phone's share sheet,
 *  which has Copy, takes the link. Resolves true when the person did not dismiss it. */
export async function shareLink(url: string): Promise<boolean> {
  try { const r = await Share.share(Platform.OS === 'ios' ? { url, message: url } : { message: url }); return r.action !== Share.dismissedAction; }
  catch { return false; }
}

const s = StyleSheet.create({
  radio: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.quiet, alignItems: 'center', justifyContent: 'center' },
  dotIn: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.red },
  pick: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, backgroundColor: color.white, paddingHorizontal: space.md },
  back: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.scrim },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: space.xxl, maxHeight: '90%' }
});
