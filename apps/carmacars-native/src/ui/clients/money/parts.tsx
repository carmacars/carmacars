import { isValidElement, useContext, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { SafeAreaView } from '@/ui/safe';
import { usePortalAct, type ActResult } from '@/api/portal';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { useAnchor } from '@/ui/screen/anchors';
import { Appear, Button, Notice } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Icon } from '@/ui/icons';
import { RAISED } from '@/ui/look';
import { RowPlace, rowLook } from '@/ui/screen/place';
import { Tip } from '../common/info-tip';

// REQ-842 slice 2: the parts the money counterparts share: the server calls, a busy flag, the website's alert line, a card
// with its head, radios, a select, a switch, a date box, a dialog as a sheet and a "details" disclosure.

/** The website's server actions by their kind (src/server/mobile/portal): fn names live in web/src/server/mobile/portal/fns-money.ts. */
export function useMoneyAct() {
  const act = usePortalAct();
  return {
    fn: <T = Record<string, unknown>>(name: string, p: Record<string, unknown>) => act<T>('fn', name, p),
    ops: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('ops', action, p),
    admin: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('admin', action, p),
    opsread: <T = Record<string, unknown>>(what: string, p: Record<string, unknown>) => act<T>('opsread', what, p),
    /** offersDo(action, p) */
    offers: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('fn', 'money.offersDo', { action, p })
  };
}
export type { ActResult };
/** The server's refusal, as written (fieldErrors joined when there is no message). */
export const refusal = (r: ActResult) => (r.ok ? '' : r.message || Object.values(r.fieldErrors ?? {}).join(' '));

/** One action at a time: the web's useTransition pending flag. */
export function useRun(): [boolean, (f: () => Promise<void>) => void] {
  const [pending, setPending] = useState(false);
  const run = (f: () => Promise<void>) => {
    if (pending) return;
    setPending(true);
    void f().catch(() => undefined).finally(() => setPending(false));
  };
  return [pending, run];
}

export type MsgState = { ok: boolean; text: string } | null;
/** alert--ok / alert--error */
export const Msg = ({ msg }: { msg: MsgState }) => (msg ? <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null);

/** A server-rendered piece passed as a prop (rentalExtras and the like): drawn when the screen renderer sent it drawn. */
export const slot = (x: unknown): ReactNode => (isValidElement(x) || typeof x === 'string' ? (x as ReactNode) : null);

/** pt-card adm-card with its head: the title and what sits beside it. */
export function Panel({ id = '', title, aside, children, testID }: { /** a #id link of the page comes here */ id?: string; title: string; aside?: ReactNode; children?: ReactNode; testID?: string }) {
  return (
    <View ref={useAnchor(id)} collapsable={false} style={st.card} testID={testID}>
      <View style={st.head}>
        <Text accessibilityRole="header" style={[type.h3, { flexShrink: 1 }]}>{title}</Text>
        {typeof aside === 'string' ? <Text style={[type.small, { flexShrink: 1, textAlign: 'right' }]}>{aside}</Text> : aside}
      </View>
      {children}
    </View>
  );
}

/** The site's button sizes and kinds: primary, ghost (outline), quiet (text), danger. */
export function Btn({ label, onPress, kind = 'primary', busy, disabled, why, testID }: { label: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'quiet' | 'danger'; busy?: boolean; disabled?: boolean;
  /** WhyDisabled: said under a greyed button */ why?: string | null; testID?: string }) {
  // REQ-1323: beside a red button the others are quiet grey chips on one line, not a wall of outlined ones
  const row = useContext(RowPlace) === 'row', chip = row && (kind === 'ghost' || kind === 'quiet');
  return (
    <View style={chip ? { alignSelf: 'flex-start', maxWidth: '100%' } : row ? { width: '100%' } : undefined}>
      <Button {...(chip ? rowLook('row', false) : null)} label={label} onPress={onPress} busy={busy} disabled={disabled} testID={testID} hint={disabled && why ? why : undefined}
        variant={chip ? 'light' : kind === 'primary' ? 'primary' : kind === 'ghost' ? 'outline' : kind === 'danger' ? 'danger' : 'ghost'} />
      {disabled && why ? <Text style={[type.small, { marginTop: -space.xs, marginBottom: space.sm }]}>{why}</Text> : null}
    </View>
  );
}

export const Small = ({ children, muted, strong }: { children: ReactNode; muted?: boolean; strong?: boolean }) =>
  <Text style={[type.small, { color: muted ? color.muted : color.body, marginBottom: space.sm }, strong && { fontFamily: font.semi, color: color.ink }]}>{children}</Text>;
export const B = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.ink }}>{children}</Text>;

/** A key and its value (the site's dl rows); the value may wrap. */
export function Kv({ k, v, strong, testID }: { k: string; v: ReactNode; strong?: boolean; testID?: string }) {
  return (
    <View style={st.kv} testID={testID}>
      <Text style={[type.body, { color: color.muted, flexShrink: 1 }, strong && { fontFamily: font.semi, color: color.ink }]}>{k}</Text>
      {typeof v === 'string' || typeof v === 'number'
        ? <Text style={[type.body, { color: color.ink, textAlign: 'right', flexShrink: 1, fontVariant: ['tabular-nums'] }, strong && { fontFamily: font.displayHeavy }]}>{v}</Text>
        : <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>{v}</View>}
    </View>
  );
}

/** Radios: one of a list (the site's radio group). */
export function Radios({ label, options, value, onChange, disabled = [], testID }: { label: string; options: Array<[string, string]>; value: string; onChange: (v: string) => void; disabled?: string[]; testID?: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      {options.map(([v, l]) => {
        const on = value === v; const off = disabled.includes(v);
        return (
          <Pressable key={v} testID={testID ? `${testID}-${v}` : undefined} accessibilityRole="radio" accessibilityLabel={l} accessibilityState={{ checked: on, disabled: off }} disabled={off}
            onPress={() => onChange(v)} style={[st.radio, off && { opacity: 0.45 }]}>
            <View style={[st.dot, on && { borderColor: color.red }]}>{on ? <View style={st.dotIn} /> : null}</View>
            <Text style={[type.body, { flex: 1, color: color.ink }]}>{l}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A select: the chosen option, and the list in a sheet. */
export function Pick({ label, options, value, onChange, placeholder = 'Choose', disabled, testID, error }: { label: string; options: Array<[string, string]>; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; testID?: string; error?: string | null }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const long = options.length > 15;
  const close = () => { setOpen(false); setFind(''); };
  const shown = options.find(([v]) => v === value)?.[1] ?? placeholder;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityState={{ disabled: !!disabled, expanded: open }} disabled={disabled}
        onPress={() => setOpen(true)} style={[st.select, !!error && { borderColor: color.red }, disabled && { opacity: 0.45 }]}>
        <Text style={[type.body, { flex: 1, color: value || options.some(([v]) => v === value) ? color.ink : color.muted }]} numberOfLines={2}>{shown}</Text>
        <Icon name="down" size={18} tint={color.muted} />
      </Pressable>
      {error ? <Text style={[type.small, { color: color.red, marginTop: space.xs }]}>{error}</Text> : null}
      <Sheet open={open} onClose={close} title={label}>
        {long ? <TextInput accessibilityLabel="Find" placeholder="Find" placeholderTextColor={color.muted} value={find} onChangeText={setFind} autoCorrect={false} clearButtonMode="while-editing" style={[type.body, st.select, { marginBottom: space.sm }]} /> : null}
        {(find.trim() ? options.filter(([, l]) => l.toLowerCase().includes(find.trim().toLowerCase())) : options).map(([v, l]) => (
          <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} accessibilityLabel={l} onPress={() => { onChange(v); close(); }}
            style={[st.option, v === value && { backgroundColor: color.field }]}>
            <Text style={[type.body, { color: color.ink, flex: 1 }, v === value && { fontFamily: font.semi }]}>{l}</Text>
            {v === value ? <Icon name="tick" size={16} tint={color.red} /> : null}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}

/** Dec 24: more choices than this fill the page as pills (91 cars, 25 categories), so every chip Pick hands them to this list. */
export const MANY = 8;
export function LongPick<V extends string | number>({ options, value, onChange, ...p }: { label?: string; options: ReadonlyArray<readonly [V, string]>; value: V; onChange: (v: V) => void; disabled?: boolean; testID?: string; error?: string | null }) {
  return <Pick {...p} label={p.label ?? 'Choose'} value={String(value)} options={options.map(([v, l]) => [String(v), l] as [string, string])}
    onChange={(v) => { const o = options.find(([x]) => String(x) === v); if (o) onChange(o[0]); }} />;
}

/** A switch with its words (input role="switch"); `box` draws the site's plain checkbox the same way. */
export function Toggle({ label, on, onChange, disabled, testID }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: !!disabled }} disabled={disabled}
      onPress={() => onChange(!on)} style={st.toggle}>
      <Text style={[type.body, { flex: 1, color: color.ink }]}>{label}</Text>
      <Switch style={{ alignSelf: 'center' }} value={on} onValueChange={onChange} disabled={disabled} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} importantForAccessibility="no" />
    </Pressable>
  );
}

/** A date box ("YYYY-MM-DD"), the phone's own picker. */
export const DateBox = ({ label, value, onChange, testID }: { label: string; value: string; onChange: (v: string) => void; testID?: string }) =>
  <View style={{ flexDirection: 'row' }}><WhenField label={label} mode="date" value={value} onChange={onChange} testID={testID} /></View>;

/** A date and time box ("YYYY-MM-DDTHH:MM", Toronto wall-clock time): a date and a time picker side by side. */
export function DateTimeBox({ label, value, onChange, testID }: { label: string; value: string; onChange: (v: string) => void; testID?: string }) {
  const [d, t] = [value.slice(0, 10), value.slice(11, 16)];
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <WhenField label={label} mode="date" value={d} onChange={(x) => onChange(`${x}T${t || '10:00'}`)} testID={testID ? `${testID}-date` : undefined} />
      <WhenField label="Time" mode="time" value={t} onChange={(x) => onChange(`${d}T${x}`)} testID={testID ? `${testID}-time` : undefined} />
    </View>
  );
}

/** The site's dialog: a sheet from the bottom of the phone with its title. */
export function Sheet({ open, onClose, title, children, testID }: { open: boolean; onClose: () => void; title: string; children: ReactNode; testID?: string }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: color.white }} edges={['top', 'bottom', 'left', 'right']} testID={testID}>
        <View style={st.sheetHead}>
          <Text accessibilityRole="header" style={[type.h3, { flex: 1 }]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={st.close}><Icon name="close" size={18} tint={color.muted} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/** <details>: a line that opens what is under it. */
export function More({ label, children, testID }: { label: string; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={label} onPress={() => setOpen(!open)} style={st.more}>
        <Text style={[type.small, { color: color.ink, textDecorationLine: 'underline' }]}>{open ? '▾' : '▸'} {label}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** A bullet list of lines (ul.stack.small). */
export const Lines = ({ items }: { items: string[] }) => <View style={{ gap: space.xs, marginBottom: space.sm }}>{items.map((x, i) => <Text key={i} style={type.small}>{`• ${x}`}</Text>)}</View>;

export const st = StyleSheet.create({
  card: { ...RAISED, padding: space.lg, marginBottom: space.md, gap: space.sm },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginBottom: space.xs },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  radio: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH, paddingVertical: space.xs },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  dotIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  select: { minHeight: TOUCH + 2, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  option: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, borderRadius: radius.sm, gap: space.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH, paddingVertical: space.xs, marginBottom: space.sm },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  close: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  more: { minHeight: TOUCH, justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill }
});

/** The admin badge tones (adm-b--amber, --light, --dark). */
export function Tone({ label, tone = 'light', testID }: { label: string; tone?: 'amber' | 'light' | 'dark'; testID?: string }) {
  const bg = tone === 'amber' ? color.warnSoft : tone === 'dark' ? color.black : color.track;
  const fg = tone === 'amber' ? color.warn : tone === 'dark' ? color.white : color.ink;
  return <View style={[st.badge, { backgroundColor: bg }]} testID={testID}><Text style={{ fontSize: 12, fontFamily: font.semi, color: fg }}>{label}</Text></View>;
}

/** The "i" beside a line (features/forms/Info.tsx, the InfoTip): a press shows its text under the line. */
export function Info({ text, label, children }: { text: string; label: string; children: ReactNode }) {
  return <Tip text={text} label={label}>{children}</Tip>;
}
