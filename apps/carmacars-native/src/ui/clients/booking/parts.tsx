import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { SearchList } from '@/ui/search-list';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import { photoProblem, takePhoto } from '@/native';
import { usePortalAct, type ActKind, type ActResult } from '@/api/portal';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Notice } from '@/ui/kit';
import { Icon } from '@/ui/icons';

// The parts the booking page's counterparts share (REQ-842 slice 2): the server call, the result line, a bottom sheet,
// a choice list, a switch, a fold, a photo picker, and the More tools of a card (the web's ToolsProvider and useTool).

export type Msg = { ok: boolean; text: string } | null;
/** The server's answer as the web reads it: { ok, data } or { ok: false, message }. */
export type Res<T = unknown> = ActResult<T>;

/** The portal call and a named one (web/src/server/mobile/portal/fns-booking.ts). */
export function useCall() {
  const act = usePortalAct();
  return {
    act: <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}) => act<T>(kind, action, p).catch((e: unknown) => ({ ok: false as const, code: 'network', message: e instanceof Error ? e.message : 'No connection. Try again.' })),
    fn: <T = unknown>(name: string, p: Record<string, unknown> = {}) => act<T>('fn', name, p).catch((e: unknown) => ({ ok: false as const, code: 'network', message: e instanceof Error ? e.message : 'No connection. Try again.' }))
  };
}

/** One step at a time: pending while it runs (the web's useTransition). */
export function useRun(): [boolean, (f: () => Promise<void>) => void] {
  const [pending, set] = useState(false);
  const busy = useRef(false);
  return [pending, (f) => { if (busy.current) return; busy.current = true; set(true); void f().finally(() => { busy.current = false; set(false); }); }];
}

/** The web's alert--ok / alert--error line. */
export const Said = ({ m }: { m: Msg }) => (m ? <Appear><Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice></Appear> : null);
/** The kit's Small with a test id. */
export const Small = ({ children, style, testID }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string }) => <Text testID={testID} style={[type.small, style]}>{children}</Text>;
export const Label = ({ children }: { children: ReactNode }) => <Text style={[type.label, { marginBottom: space.xs }]}>{children}</Text>;
export const Hint = ({ children, tone }: { children: ReactNode; tone?: 'bad' | 'muted' }) =>
  <Small style={{ marginBottom: space.sm, color: tone === 'bad' ? color.red : color.muted }}>{children}</Small>;
export const B = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.ink }}>{children}</Text>;

/** A bottom sheet (the web's dialog), sliding up; the phone's back gesture closes it. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={st.back} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.sheet}>
        <View style={st.grip} />
        {title ? <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>{title}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xxl }}>{children}</ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A choice from a list (the web's select), opened as a bottom sheet. */
export function Select<V extends string>({ label, value, options, onChange, disabled, testID }: { label: string; value: V; options: Array<[V, string]>; onChange: (v: V) => void; disabled?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1] ?? 'Choose';
  return (
    <View style={{ marginBottom: space.md }}>
      <Label>{label}</Label>
      <Pressable testID={testID} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityState={{ disabled: !!disabled, expanded: open }} onPress={() => setOpen(true)}
        style={[st.select, disabled && { opacity: 0.5 }]}>
        <Text style={[type.body, { color: color.ink, flexGrow: 1, flexShrink: 1 }]} numberOfLines={2}>{shown}</Text>
        <Icon name="down" size={18} tint={color.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <SearchList items={options} find={([, l]) => l}>{([v, l]) => (
          <Pressable accessibilityRole="radio" accessibilityState={{ selected: v === value }} accessibilityLabel={l} onPress={() => { onChange(v); setOpen(false); }}
            style={[st.option, v === value && { backgroundColor: color.field }]}>
            <Text style={[type.body, { color: color.ink, flex: 1, fontFamily: v === value ? font.semi : font.text }]}>{l}</Text>
            {v === value ? <Icon name="tick" size={16} tint={color.red} /> : null}
          </Pressable>
        )}</SearchList>
      </Sheet>
    </View>
  );
}

/** The web's switch: a labelled on and off. */
export function Toggle({ label, on, onChange, hint, disabled, testID }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean; testID?: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable testID={testID} disabled={disabled} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: !!disabled }} onPress={() => onChange(!on)} style={st.toggle}>
        <Text style={[type.body, { color: color.ink, flex: 1 }]}>{label}</Text>
        <Switch style={{ alignSelf: 'center' }} value={on} disabled={disabled} onValueChange={onChange} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} importantForAccessibility="no" />
      </Pressable>
      {hint ? <Small>{hint}</Small> : null}
    </View>
  );
}

/** One of several (the web's radio list). */
export function Radios<V extends string>({ label, value, options, onChange, testID }: { label?: string; value: V; options: Array<[V, string, string?]>; onChange: (v: V) => void; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
      {label ? <Label>{label}</Label> : null}
      {options.map(([v, l, d]) => (
        <Pressable key={v || '_'} accessibilityRole="radio" accessibilityState={{ checked: v === value }} accessibilityLabel={d ? `${l}. ${d}` : l} onPress={() => onChange(v)} style={[st.radio, v === value && { borderColor: color.ink }]}>
          <View style={[st.dot, v === value && { borderColor: color.red }]}>{v === value ? <View style={st.dotIn} /> : null}</View>
          <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{l}</Text>{d ? <Small>{d}</Small> : null}</View>
        </Pressable>
      ))}
    </View>
  );
}

/** The web's details and summary: a line that opens what is under it. */
export function Fold({ summary, open: open0 = false, children, testID, onOpen }: { summary: string; open?: boolean; children: ReactNode; testID?: string; /** it was opened: read what is in it */ onOpen?: () => void }) {
  const [open, setOpen] = useState(open0);
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={summary} onPress={() => { if (!open) onOpen?.(); setOpen(!open); }} style={st.fold}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1, textDecorationLine: 'underline' }]}>{summary}</Text>
        <Text style={{ color: color.muted, transform: [{ rotate: open ? '180deg' : '0deg' }] }} accessibilityElementsHidden>▾</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** A card's title row (the web's pt-card__head). */
export const Head = ({ title, aside }: { title: string; aside?: ReactNode }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm, flexWrap: 'wrap' }}>
    <Text accessibilityRole="header" style={[type.h3, { flexShrink: 1 }]}>{title}</Text>{aside}
  </View>
);

/** Opens an address outside the app (a city's ticket page, the 407 ETR account). */
export const openOut = (url: string) => { void Linking.openURL(url).catch(() => undefined); };

/** A photo from the camera or the photo library as the website's form sends it: a JPEG at most 2,000 px wide. */
export type Picked = { name: string; type: string; b64: string; uri: string; size: number };
export async function pickPhoto(o: { camera?: boolean; front?: boolean; name?: string } = {}): Promise<{ ok: true; file: Picked } | { ok: false; message: string | null }> {
  const r = await takePhoto({ front: o.front, library: !o.camera });
  if (!r.ok) return { ok: false, message: photoProblem(r) };
  const file = await readPicked(r.shot.uri, o.name ?? r.shot.name, r.shot.type);
  return file ? { ok: true, file } : { ok: false, message: 'The photo could not be read. Try again.' };
}
/** A photo on this phone as the server line takes it; null when it cannot be read. */
export async function readPicked(uri: string, name: string, mime = 'image/jpeg'): Promise<Picked | null> {
  try {
    const blob = await (await fetch(uri)).blob();
    const b64 = await new Promise<string>((done, fail) => { const fr = new FileReader(); fr.onload = () => done(String(fr.result).replace(/^data:[^,]*,/, '')); fr.onerror = () => fail(new Error('read')); fr.readAsDataURL(blob); });
    return { name, type: mime, b64, uri, size: blob.size };
  } catch { return null; }
}
/** The file as the server line takes it (without the phone's own address). */
export const wire = (f: Picked) => ({ name: f.name, type: f.type, b64: f.b64 });

/** Camera or library, as a row of two buttons; the chosen file is shown by name. */
export function PhotoField({ label, file, onFile, front, testID }: { label: string; file: Picked | null; onFile: (f: Picked | null, problem?: string | null) => void; front?: boolean; testID?: string }) {
  const take = async (camera: boolean) => { const r = await pickPhoto({ camera, front }); if (r.ok) onFile(r.file); else if (r.message) onFile(null, r.message); };
  return (
    <View style={{ marginBottom: space.md }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button label="Take a photo" variant="outline" onPress={() => void take(true)} style={{ flex: 1 }} testID={testID ? `${testID}-camera` : undefined} />
        <Button label="From photos" variant="outline" onPress={() => void take(false)} style={{ flex: 1 }} testID={testID ? `${testID}-library` : undefined} />
      </View>
      {file ? <Small>Chosen: {file.name}</Small> : null}
    </View>
  );
}

// ---------------------------------------------------------------- the More tools (web: features/admin/MoreMenu.tsx)
const Tools = createContext<{ mode: string | null; set: (m: string | null) => void } | null>(null);
export function ToolsProvider({ children }: { children?: ReactNode }) {
  const [mode, set] = useState<string | null>(null);
  return <Tools.Provider value={{ mode, set }}>{children}</Tools.Provider>;
}
/** The panel `id` as a component sees it; null outside a ToolsProvider (the component then keeps its own open state). */
export function useTool(id: string) {
  const c = useContext(Tools);
  return c ? { open: c.mode === id, show: () => c.set(id), hide: () => c.set(null) } : null;
}
export function ToolPane({ id, children }: { id: string; children?: ReactNode }) {
  const t = useTool(id);
  return t?.open ? <Appear>{children}</Appear> : null;
}
/** "More": the card's other actions in a bottom sheet. An item either opens a panel (tool) or runs (onPress). */
export type MoreItem = { label: string; tool?: string; onPress?: () => void; disabled?: boolean; testID?: string };
export function More({ items, label = 'More', testID }: { items: MoreItem[]; label?: string; testID?: string }) {
  const [open, setOpen] = useState(false);
  const c = useContext(Tools);
  return (
    <>
      <Button label={`${label} ▾`} variant="outline" onPress={() => setOpen(true)} testID={testID} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {items.map((x) => (
          <Pressable key={x.label} testID={x.testID} disabled={x.disabled} accessibilityRole="menuitem" accessibilityLabel={x.label} accessibilityState={{ disabled: !!x.disabled }}
            onPress={() => { setOpen(false); if (x.tool) c?.set(x.tool); else x.onPress?.(); }} style={[st.option, x.disabled && { opacity: 0.45 }]}>
            <Text style={[type.body, { color: color.ink }]}>{x.label}</Text>
          </Pressable>
        ))}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- words
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...o });
/** "Nov 20, 10:00 a.m." (the web's at() of BookingChanges) */
export const at = (iso: string | null | undefined) => (iso ? fmt({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '');
/** "$1,234.50" with cents always (the web's money(c, { cents: true })) */
export const cents$ = (c: number | null | undefined) => { const n = Number(c ?? 0); return `${n < 0 ? '-' : ''}$${(Math.abs(n) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
/** The Toronto wall-clock date and time of an instant, as the date and time pickers hold it: ["2026-11-20", "10:00"]. */
export function localParts(iso: string | null | undefined): [string, string] {
  if (!iso) return ['', ''];
  const p = Object.fromEntries(fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return [`${p.year}-${p.month}-${p.day}`, `${p.hour === '24' ? '00' : p.hour}:${p.minute}`];
}
/** The instant of a Toronto wall-clock date and time (the web's instantOfTorontoInput), or null. */
export function instantOf(day: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const guess = new Date(`${day}T${time}:00Z`);
  for (let i = 0; i < 2; i++) {
    const [d, t] = localParts(guess.toISOString());
    const diff = Date.parse(`${day}T${time}:00Z`) - Date.parse(`${d}T${t}:00Z`);
    if (!diff) break;
    guess.setTime(guess.getTime() + diff);
  }
  return guess.toISOString();
}

const st = StyleSheet.create({
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '88%', backgroundColor: color.white, padding: space.lg, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.line, marginBottom: space.md },
  select: { minHeight: TOUCH + 2, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md },
  option: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, borderRadius: radius.md, gap: space.sm },
  toggle: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md },
  radio: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, marginBottom: space.sm },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  dotIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  fold: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm }
});
