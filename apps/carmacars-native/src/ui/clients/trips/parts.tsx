import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { usePortalAct } from '@/api/portal';
import { API_URL } from '@/native';
import { SLICE2_CLIENTS } from '../index';
import type { ClientCtx } from '../types';
import { initial, phoneHref, photoPath, type Car, type CarPhoto } from './pure/now-model';

// The small parts the trips screens share (Bookings > Now, Add a rental, Past trips, the Calendar): the website's select,
// switch, radio, date and time box, (i) tip, <details>, address lookup and car photo, drawn for a phone.

/** A select (the web's <select>): the chosen option's words; a tap opens the options in a bottom sheet. */
export function Pick({ label, value, options, onChange, hint, testID, hideLabel, style }: {
  label: string; value: string; options: Array<[string, string, boolean?]>; onChange: (v: string) => void; hint?: string; testID?: string; hideLabel?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1] ?? options[0]?.[1] ?? '';
  return (
    <View style={[{ marginBottom: space.md }, style]}>
      {hideLabel ? null : <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>}
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityHint="Opens the choices" onPress={() => setOpen(true)} style={s.box}>
        <Text style={[type.body, { color: color.ink, flexShrink: 1 }]} numberOfLines={2}>{shown}</Text>
        <Text style={[type.body, { color: color.muted }]} accessibilityElementsHidden importantForAccessibility="no">{'▾'}</Text>
      </Pressable>
      {hint ? <Small style={{ marginTop: space.xs }}>{hint}</Small> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {options.map(([v, l, off]) => (
          <Pressable key={v} accessibilityRole="radio" accessibilityState={{ selected: v === value, disabled: !!off }} accessibilityLabel={l} disabled={!!off}
            onPress={() => { onChange(v); setOpen(false); }} style={[s.option, v === value && { backgroundColor: color.field }]}>
            <Text style={[type.body, { color: off ? color.quiet : color.ink, flex: 1, fontFamily: v === value ? font.semi : font.text }]}>{l}</Text>
            {v === value ? <Text style={{ color: color.red, fontFamily: font.displayHeavy }}>{'✓'}</Text> : null}
          </Pressable>))}
      </Sheet>
    </View>
  );
}

/** A bottom sheet (the web's dialog on a phone). */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.back} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={s.sheet} accessibilityViewIsModal>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm }}>
          <Text accessibilityRole="header" style={[type.h3, { flex: 1 }]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><Text style={type.label}>Close</Text></Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** The web's role="switch" checkbox. */
export function Toggle({ label, on, onChange, disabled, testID, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID?: string; hint?: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: !!disabled }} disabled={disabled} onPress={() => onChange(!on)} style={s.toggle}>
        <Text style={[type.body, { flex: 1, color: disabled ? color.muted : color.ink }]}>{label}</Text>
        <Switch value={on} disabled={disabled} onValueChange={onChange} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} accessibilityElementsHidden importantForAccessibility="no" />
      </Pressable>
      {hint ? <Small>{hint}</Small> : null}
    </View>
  );
}

/** Radio rows, each a title and a line under it. */
export function Radio<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; label: string; options: Array<{ v: T; title: string; body?: string; testID?: string }> }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.sm, marginBottom: space.md }}>
      {options.map((o) => (
        <Pressable key={o.v} testID={o.testID} accessibilityRole="radio" accessibilityState={{ checked: value === o.v }} accessibilityLabel={o.title} onPress={() => onChange(o.v)}
          style={[s.radio, value === o.v && { borderColor: color.ink }]}>
          <View style={[s.dot, value === o.v && { borderColor: color.red }]}>{value === o.v ? <View style={s.dotIn} /> : null}</View>
          <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{o.title}</Text>{o.body ? <Small>{o.body}</Small> : null}</View>
        </Pressable>))}
    </View>
  );
}

/** The web's datetime-local box ("YYYY-MM-DDTHH:MM"): the phone's date picker and time picker side by side. */
export function DateTime({ label, value, onChange, hint, min, testID }: { label: string; value: string; onChange: (v: string) => void; hint?: string; min?: string; testID?: string }) {
  const day = value.slice(0, 10), time = value.slice(11, 16);
  return (
    <View style={{ marginBottom: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <WhenField label={label} mode="date" value={day} min={min?.slice(0, 10)} testID={testID} onChange={(d) => onChange(`${d}T${time || '10:00'}`)} />
        <WhenField label="Time" mode="time" value={time} onChange={(t) => onChange(`${day || new Date().toISOString().slice(0, 10)}T${t}`)} />
      </View>
      {hint ? <Small style={{ marginTop: -space.sm }}>{hint}</Small> : null}
    </View>
  );
}

/** The web's date box ("YYYY-MM-DD"), with an optional hint and a way to empty it. */
export function DateOnly({ label, value, onChange, hint, testID }: { label: string; value: string; onChange: (v: string) => void; hint?: string; testID?: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <WhenField label={label} mode="date" value={value} onChange={onChange} testID={testID} />
      {value ? <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label}`} onPress={() => onChange('')} style={{ minHeight: TOUCH, justifyContent: 'center', marginTop: -space.sm }}><Text style={[type.small, { color: color.red }]}>Clear</Text></Pressable> : null}
      {hint ? <Small>{hint}</Small> : null}
    </View>
  );
}

/** The (i) beside a field or a price line: a tap shows the text under it. */
export function Info({ text, label = 'What is this?' }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={12} style={s.info}>
        <Text style={{ fontFamily: font.semi, fontSize: 12, color: color.ink }}>i</Text>
      </Pressable>
      {open ? <Text style={[type.small, s.tip]}>{text}</Text> : null}
    </View>
  );
}

/** The web's <details>: a link that opens what is under it. */
export function Details({ summary, children, start = false, testID }: { summary: string; children: ReactNode; start?: boolean; testID?: string }) {
  const [open, setOpen] = useState(start);
  return (
    <View testID={testID} style={{ marginBottom: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={summary} onPress={() => setOpen(!open)} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
        <Text style={[type.small, { color: color.red, textDecorationLine: 'underline' }]}>{open ? '▾ ' : '▸ '}{summary}</Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** A section heading with its count, as Now's. */
export function Head({ title, count, note }: { title: string; count?: number; note?: ReactNode }) {
  return (
    <View style={{ marginTop: space.lg, marginBottom: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text accessibilityRole="header" style={[type.h2, { fontSize: 20 }]}>{title}</Text>
        {/* the count as plain grey words, no black bubble (REQ-998 design pass) */}
        {count !== undefined ? <Text style={{ fontFamily: font.medium, fontSize: 17, color: '#6E6E73', fontVariant: ['tabular-nums'] }}>{count}</Text> : null}
      </View>
      {note ? <Text style={[type.small, { marginTop: 2 }]}>{note}</Text> : null}
    </View>
  );
}

const sessionId = () => Array.from({ length: 32 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
export interface AddressValue { label: string; placeId: string; session?: string }
export interface AddressParts { street?: string; unit?: string; city?: string; province?: string; postal_code?: string; country?: string }
/** The address lookup (web/src/features/forms/AddressInput.tsx): from 3 characters, 350 ms after the last key, never twice
 *  for the same text; the chosen place goes with its session, and onParts gets it in its parts. */
export function AddressInput({ label, value, onChange, onParts, placeholder, testID }: { label: string; value: AddressValue; onChange: (v: AddressValue) => void; onParts?: (p: AddressParts, label: string) => void; placeholder?: string; testID?: string }) {
  const act = usePortalAct();
  const [items, setItems] = useState<Array<{ id: string; label: string }>>([]);
  const [limited, setLimited] = useState(false);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seen = useRef(new Map<string, Array<{ id: string; label: string }>>());
  const asked = useRef('');
  useEffect(() => () => clearTimeout(timer.current), []);
  const search = (raw: string) => {
    clearTimeout(timer.current);
    const q = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    if (q.length < 3) { setItems([]); return; }
    const known = seen.current.get(q);
    if (known) { setItems(known); return; }
    session.current ||= sessionId();
    timer.current = setTimeout(async () => {
      asked.current = q;
      const r = await act<{ items?: Array<{ id: string; label: string }>; limited?: boolean }>('fn', 'trips.address', { q, s: session.current });
      if (asked.current !== q) return;
      const got = r.ok ? r.data.items ?? [] : [];
      setLimited(r.ok && !!r.data.limited);
      seen.current.set(q, got); setItems(got);
    }, 350);
  };
  const choose = (it: { id: string; label: string }) => {
    const sess = session.current || undefined;
    onChange({ label: it.label, placeId: it.id, session: sess });
    setItems([]); session.current = ''; seen.current.clear();
    if (onParts) void act<{ place?: { label: string; parts: AddressParts | null } | null }>('fn', 'trips.addressPlace', { id: it.id, s: sess ?? '' })
      .then((r) => { if (r.ok && r.data.place?.parts) onParts(r.data.place.parts, r.data.place.label); });
  };
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <TextInput testID={testID} accessibilityLabel={label} value={value.label} placeholder={placeholder} placeholderTextColor={color.muted} autoComplete="off" autoCorrect={false}
        onChangeText={(t) => { onChange({ label: t, placeId: '' }); search(t); }} style={s.input} />
      {items.length > 0 ? <View accessibilityRole="list" accessibilityLabel="Address suggestions" style={s.list}>
        {items.map((it) => <Pressable key={it.id} accessibilityRole="button" accessibilityLabel={it.label} onPress={() => choose(it)} style={s.option}><Text style={[type.body, { color: color.ink }]}>{it.label}</Text></Pressable>)}
      </View> : null}
      {limited ? <View accessibilityLiveRegion="polite"><Small>Address suggestions are paused for today: type the full address.</Small></View> : null}
    </View>
  );
}

let photoBase: Promise<string> | null = null;
/** The car photo bucket's address, from the server once (web/src/lib/photo.ts photoUrl). */
export function usePhotoUrl(): (path: string) => string | null {
  const act = usePortalAct();
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    photoBase ??= act<string>('fn', 'trips.photoBase', {}).then((r) => (r.ok ? r.data : '')).catch(() => '');
    void photoBase.then((b) => { if (live) setBase(b); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (path: string) => {
    if (/^https?:\/\//.test(path)) return path;
    if (/^\/(sample-photos|addon-photos|studio)\//.test(path)) return `${API_URL}${path}`;
    if (base === null) return null;
    const b = base.startsWith('/') ? `${API_URL}${base}` : base;
    return `${b}${path.replace(/^\//, '')}`;
  };
}

/** A car's photo, or its initial on grey (Now's Photo). */
export function CarPhoto({ car, size }: { car: { name?: string; label?: string; photo?: CarPhoto | null }; size: number }) {
  const url = usePhotoUrl();
  const p = photoPath(car.photo ?? null, size * 2);
  const src = p ? url(p) : null;
  const h = Math.round(size * 0.66);
  return src ? <Image source={{ uri: src }} style={{ width: size, height: h, borderRadius: radius.sm, backgroundColor: color.field }} contentFit="cover" accessibilityIgnoresInvertColors accessible={false} />
    : <View style={[s.noPhoto, { width: size, height: h }]} accessibilityElementsHidden importantForAccessibility="no"><Text style={{ fontFamily: font.displayHeavy, color: color.muted, fontSize: Math.round(h / 2) }}>{initial(car.name ?? car.label ?? '')}</Text></View>;
}

/** Another area's native counterpart, by the website's id (Returned, Call and Text), or the fallback while it is not built. */
export function Other({ id, p, ctx, fallback }: { id: string; p: Record<string, unknown>; ctx: ClientCtx; fallback: ReactNode }) {
  const C = SLICE2_CLIENTS[id];
  return C ? <>{C({ p, ctx })}</> : <>{fallback}</>;
}

/** Call and Text for a renter (features/phone/QuoButtons.tsx ContactButtons, look icons); the phone's own links when that is not in the app. */
export function Contact({ phone, name, booking, ctx }: { phone: string | null | undefined; name: string; booking?: string | null; ctx: ClientCtx }) {
  const tel = phoneHref(phone, 'tel'), sms = phoneHref(phone, 'sms');
  if (!tel) return null;
  return <Other id="features/phone/QuoButtons.tsx#ContactButtons" ctx={ctx} p={{ phone, name, booking, look: 'icons', testId: 'bn-contact' }} fallback={
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <Button label="Call" variant="outline" onPress={() => void Linking.openURL(tel)} hint={`Call ${name}`} style={s.small} />
      {sms ? <Button label="Text" variant="outline" onPress={() => void Linking.openURL(sms)} hint={`Text ${name}`} style={s.small} /> : null}
    </View>} />;
}

/** A link that opens a site path in its native screen. */
export function Go({ label, href, ctx, testID }: { label: string; href: string; ctx: ClientCtx; testID?: string }) {
  return <Pressable testID={testID} accessibilityRole="link" accessibilityLabel={label} onPress={() => ctx.open(href)} hitSlop={8} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
    <Text style={[type.body, { color: color.red, textDecorationLine: 'underline', fontFamily: font.semi }]}>{label}</Text></Pressable>;
}

export type { Car };
export const s = StyleSheet.create({
  box: { minHeight: TOUCH + 2, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  input: { minHeight: TOUCH + 2, borderRadius: radius.sm, fontFamily: font.text, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, fontSize: 16, color: color.ink },
  option: { minHeight: TOUCH, paddingHorizontal: space.md, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: color.white, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  close: { minHeight: TOUCH, minWidth: TOUCH, alignItems: 'center', justifyContent: 'center' },
  toggle: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md },
  radio: { minHeight: TOUCH, flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  dotIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  info: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.ink, alignItems: 'center', justifyContent: 'center' },
  tip: { backgroundColor: color.field, padding: space.sm, borderRadius: radius.sm, marginTop: space.xs },
  count: { backgroundColor: color.black, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2 },
  list: { borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, marginTop: space.xs, backgroundColor: color.white },
  noPhoto: { borderRadius: radius.sm, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' },
  small: { minHeight: TOUCH, paddingHorizontal: space.md, marginBottom: 0 }
});
