// Shared pieces for the settings counterparts (the website's selects, switches, details and status lines on a phone).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { type ActKind, type ActResult } from '@/api/portal';
import * as Clipboard from 'expo-clipboard';
import { useAct } from '../act';
import { color, space, type } from '@/theme';
import { Appear, Check, Chip, Notice, Wrap } from '@/ui/kit';
import { LongPick, MANY } from '../money/parts';

export type Say = { ok: boolean; text: string } | null;

/** Runs a portal action with a busy flag; a thrown error becomes a failed result. */
export function useCall() {
  const act = useAct();
  const [open, setOpen] = useState(0);   // calls under way: one that ends does not free the button of another
  const call = async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> => {
    setOpen((x) => x + 1);
    try { return await act<T>(kind, action, p, o); }
    catch { return { ok: false, code: 'network', message: 'That did not work. Check the connection and try again.' }; }
    finally { setOpen((x) => x - 1); }
  };
  return { busy: open > 0, call, fn: <T = unknown>(name: string, p: Record<string, unknown> = {}) => call<T>('fn', name, p) };
}

export const say = (r: ActResult<unknown>, okText: string): Say => (r.ok ? { ok: true, text: okText } : { ok: false, text: r.message });

export function Status({ s }: { s: Say }) {
  if (!s) return null;
  return <Appear><Notice tone={s.ok ? 'ok' : 'bad'}>{s.text}</Notice></Appear>;
}

/** The website's select, as chips (one chosen). */
export function Pick<T extends string | number>({ label, value, options, onChange, disabled, testID }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; disabled?: boolean; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} disabled={disabled} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{options.map(([v, l]) => <Chip key={String(v)} label={l} on={v === value} onPress={() => { if (!disabled) onChange(v); }} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
    </View>
  );
}

/** The website's details and summary: a pressable header that shows or hides its body. */
export function Disc({ title, note, children, open: o = false, testID }: { title: string; note?: string; children: ReactNode; open?: boolean; testID?: string }) {
  const [open, setOpen] = useState(o);
  return (
    <View style={{ marginBottom: space.sm }} testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => setOpen(!open)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{title}{note ? <Text style={type.small}>{`  ${note}`}</Text> : null}</Text></View>
        <Text style={[type.h3, { color: color.muted }]}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

export const Sw = Check;
export const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
export const toCents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t === '' ? null : Math.round(Number(t) * 100); };
export const isNum = (v: string) => /^\d+(\.\d+)?$/.test(v.trim());
export const words = (s: string) => s.replace(/_/g, ' ');
const tz = 'America/Toronto';
export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz });

export function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  const v = cents / 100;
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: cents % 100 !== 0 ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '−$' : '$') + s;
}
/** A photo from the phone's library as base64 (what the portal action's file field takes), or a sentence when none. */
export async function pickPhoto(): Promise<{ ok: true; file: { b64: string; name: string; type: string } } | { ok: false; text: string | null }> {
  const { takePhoto, photoProblem } = await import('@/native');
  const r = await takePhoto({ library: true });
  if (!r.ok) return { ok: false, text: photoProblem(r) };
  const blob = await (await fetch(r.shot.uri)).blob();
  const b64 = await new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1] ?? ''); f.onerror = () => rej(f.error); f.readAsDataURL(blob); });
  return { ok: true, file: { b64, name: r.shot.name, type: r.shot.type } };
}

let base: string | null = null;
/** The website's photoUrl: a stored path becomes the public address of the photo bucket. */
export function usePhotoUrl(): (path: string) => string {
  const act = useAct();
  const [b, setB] = useState(base);
  useEffect(() => { if (base !== null) return; void act<{ base: string }>('fn', 'settings.photoBase', {}).then((r) => { if (r.ok) { base = r.data.base; setB(base); } }, () => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (path) => (/^https?:\/\//.test(path) ? path : `${b ?? ''}${path.startsWith('/sample-photos/') || path.startsWith('/addon-photos/') || path.startsWith('/studio/') ? path : `/${path.replace(/^\//, '')}`}`);
}
/** The website's copy button: puts the text on the clipboard and says Copied for a moment. Returns [copied, copy, which key was copied]. */
export function useCopy(ms = 1500): [boolean, (text: string, key?: string) => void, string | null] {
  const [done, setDone] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return [done !== null, (text, key = '') => {
    void Clipboard.setStringAsync(text).then(() => { setDone(key); if (t.current) clearTimeout(t.current); t.current = setTimeout(() => setDone(null), ms); }, () => setDone(null));
  }, done];
}

/** A select with many options (the website's long select): minus and plus move through them, the chosen one is shown. */
export function Step<T extends string | number>({ label, value, options, onChange, disabled, testID }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; disabled?: boolean; testID?: string }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value));
  const go = (d: number) => { const n = options[(i + d + options.length) % options.length]; if (n && !disabled) onChange(n[0]); };
  return (
    <View style={{ marginBottom: space.md, opacity: disabled ? 0.5 : 1 }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Chip label="−" on={false} onPress={() => go(-1)} />
        <Text style={[type.body, { color: color.ink, minWidth: 72, textAlign: 'center' }]} accessibilityLiveRegion="polite">{options[i]?.[1] ?? ''}</Text>
        <Chip label="+" on={false} onPress={() => go(1)} />
      </View>
    </View>
  );
}
