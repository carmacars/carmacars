import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { usePortalAct, type ActResult } from '@/api/portal';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Card, Chip, Notice, Wrap } from '@/ui/kit';

// The parts the Cars area's counterparts share (REQ-842): the server call by name, a result line, a choice list in a
// bottom sheet, radio chips, a card with its heading, the phone's photos made the website's JPEG, and Toronto time.

export type Res = { ok: boolean; text: string } | null;
export type R<T = Record<string, unknown>> = ActResult<T>;

/** A named portal action of this area (web/src/server/mobile/portal/fns-cars.ts), and the other kinds. */
export function useCall() {
  const act = usePortalAct();
  const ref = useRef(act);
  ref.current = act;
  // one stable pair for the component's life (timers and effects keep it)
  return useMemo(() => {
    const call: typeof act = (kind, action, p, o) => ref.current(kind, action, p, o);
    return { act: call, fn: <T = Record<string, unknown>>(name: string, p: Record<string, unknown> = {}) => call<T>('fn', `cars.${name}`, p) };
  }, []);
}
/** The web's useTransition: one flag while a step runs. */
export function useRun() {
  const [pending, start] = useTransition();
  return { pending, run: (f: () => Promise<void>) => start(async () => { await f(); }) };
}

/** The website's alert line: ok in green, an error in red with its nudge. */
export function Msg({ r }: { r: Res }) {
  if (!r) return null;
  return <Appear><Notice tone={r.ok ? 'ok' : 'bad'}>{r.text}</Notice></Appear>;
}
export const Line = ({ children, muted, bold }: { children: ReactNode; muted?: boolean; bold?: boolean }) =>
  <Text style={[type.small, { color: muted ? color.muted : color.body, marginBottom: space.sm }, bold && { color: color.ink, fontFamily: type.label.fontFamily }]}>{children}</Text>;

export function Section({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  return <Card testID={testID}><Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{title}</Text>{children}</Card>;
}

/** A select: the chosen option's words; a press opens the options in a sheet. */
export function Select({ label, value, options, onChange, none, disabled, testID }: {
  label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (v: string) => void; none?: string; disabled?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  const all: ReadonlyArray<readonly [string, string]> = none !== undefined ? [['', none], ...options] : options;
  const shown = all.find(([v]) => v === value)?.[1] ?? (value || none || 'Choose');
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable testID={testID} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} accessibilityState={{ disabled: !!disabled, expanded: open }}
        onPress={() => setOpen(true)} style={[s.select, disabled && { opacity: 0.45 }]}>
        <Text style={[type.body, { color: color.ink, flexShrink: 1 }]} numberOfLines={2}>{shown}</Text>
        <Text style={[type.body, { color: color.muted }]} accessibilityElementsHidden>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.back} onPress={() => setOpen(false)} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={s.sheet}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{label}</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            {all.map(([v, l]) => (
              <Pressable key={v || '_none'} accessibilityRole="radio" accessibilityState={{ selected: v === value }} accessibilityLabel={l}
                onPress={() => { onChange(v); setOpen(false); }} style={[s.option, v === value && { backgroundColor: color.field }]}>
                <Text style={[type.body, { color: color.ink, fontFamily: v === value ? type.label.fontFamily : type.body.fontFamily }]}>{l}</Text>
              </Pressable>))}
          </ScrollView>
          <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </View>
  );
}

/** Radio buttons as chips (the website's radios and segmented choices). */
export function Seg<T extends string>({ label, value, options, onChange }: { label?: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void }) {
  return (
    <View style={{ marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {label ? <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text> : null}
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={v === value} onPress={() => onChange(v)} />)}</Wrap>
    </View>
  );
}

/** A dialog as a sheet from the bottom (the website's <dialog>). */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.back} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[s.sheet, { maxHeight: '90%' }]}>
        <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.md }]}>{title}</Text>
        <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** A photo from the phone, as the website sends it: a JPEG no larger than `maxEdge` on its long side, in base64. */
export type Picked = { name: string; type: string; b64: string; width: number; height: number; uri: string };
export async function pickPhotos(o: { camera?: boolean; many?: boolean; limit?: number; maxEdge?: number; quality?: number; name?: string } = {}): Promise<{ ok: true; files: Picked[] } | { ok: false; text: string | null }> {
  try {
    const perm = o.camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, text: o.camera ? 'CarmaCars cannot use the camera. Allow it in the phone\'s Settings, then try again.' : 'CarmaCars cannot open your photos. Allow it in the phone\'s Settings, then try again.' };
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false, allowsMultipleSelection: !!o.many && !o.camera, selectionLimit: o.limit ?? 0 };
    const r = o.camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets.length) return { ok: false, text: null };
    const edge = o.maxEdge ?? 2000;
    const files: Picked[] = [];
    for (const [i, a] of r.assets.entries()) {
      const ctx = ImageManipulator.manipulate(a.uri);
      if (Math.max(a.width, a.height) > edge) ctx.resize(a.width >= a.height ? { width: edge } : { height: edge });
      const out = await (await ctx.renderAsync()).saveAsync({ compress: o.quality ?? 0.82, format: SaveFormat.JPEG, base64: true });
      files.push({ name: `${o.name ?? 'photo'}${r.assets.length > 1 ? `-${i + 1}` : ''}.jpg`, type: 'image/jpeg', b64: out.base64 ?? '', width: out.width, height: out.height, uri: out.uri });
    }
    return { ok: true, files };
  } catch { return { ok: false, text: 'The photo could not be read. Try again.' }; }
}
/** What the server takes of a picked photo. */
export const wire = (f: Picked) => ({ name: f.name, type: f.type, b64: f.b64 });

/** The public addresses of photo paths (the website's photoUrl, asked of the server once). */
export function usePhotoUrls(paths: Array<string | null | undefined>): Record<string, string> {
  const { fn } = useCall();
  const list = [...new Set(paths.filter((x): x is string => !!x))];
  const key = list.join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!list.length) return;
    let live = true;
    void fn<string[]>('photoUrls', { paths: list }).then((r) => { if (live && r.ok) setUrls(Object.fromEntries(list.map((p, i) => [p, r.data[i] ?? '']))); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

/** Cents with the cents always shown ("$1,250.00"), as the website's money(c, { cents: true }). */
export function moneyCents(c: number | null | undefined): string {
  if (typeof c !== 'number' || !Number.isFinite(c)) return '';
  const neg = c < 0, a = Math.abs(Math.round(c));
  return `${neg ? '−' : ''}$${Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(a % 100).padStart(2, '0')}`;
}
/** A Toronto wall-clock day and time ("2026-11-20", "10:00") as an instant. */
export function torontoInstant(day: string, time = '00:00'): string {
  const [y, m, d] = day.split('-').map(Number); const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, hh ?? 0, mm ?? 0);
  const off = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - t;
  };
  return new Date(guess - off(guess - off(guess))).toISOString();
}
/** Toronto's day and time now ("2026-11-20", "10:15"), for a "now" default. */
export function torontoNow(): { day: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const s = StyleSheet.create({
  select: { minHeight: TOUCH + 2, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: color.white, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  option: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.sm }
});
