// Helpers for the owners area: the website's owner-billing/shared.ts, partner-invoices/model.ts and useAct, as the app draws them.
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { fitScale, QUALITIES } from './_web';
import { type ActKind, type ActResult } from '@/api/portal';
import { useAct as useFileAct } from '../act';
import { color, radius, space, type } from '@/theme';
import { Button, Chip, Notice, Small, Wrap } from '@/ui/kit';
import { LongPick, MANY } from '../money/parts';

export type { ActResult };

/** 12345 -> "$123.45" (the website's money(c, { cents: true })). */
export function dollarsText(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '';
  const v = Math.abs(cents) / 100;
  const s = v.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (cents < 0 ? '-$' : '$') + s;
}
/** The website's money(c): whole dollars drop the cents. */
export function moneyText(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '';
  return dollarsText(cents).replace(/\.00$/, '');
}
export function toCents(v: string): number {
  const s = String(v ?? '').replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return Number.NaN;
  return Math.round(Number(s) * 100);
}
export const dollars = (c: number | null | undefined) => (c === null || c === undefined || Number.isNaN(c) ? '' : (c / 100).toFixed(2));
export const pctOf = (bps: number | null | undefined) => (bps === null || bps === undefined ? '' : String(+(bps / 100).toFixed(2)));
export const hstOf = (cents: number, bps: number) => Math.round((cents * bps) / 10000);
export const fmtDay = (iso?: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '');
export const fmtWhen = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso)) : '');
export const torontoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** The website's useAct: runs a named action of the owners area and keeps its result. */
export function useAct<T = null>() {
  const act = useFileAct();
  const [pending, setPending] = useState(false);
  const [res, setRes] = useState<ActResult<T> | null>(null);
  const run = async (kind: ActKind, action: string, p: Record<string, unknown>, after?: (r: ActResult<T>) => void, o: { key?: string; extra?: Record<string, unknown> } = {}) => {
    setPending(true);
    try { const r = await act<T>(kind, action, p, o); setRes(r); after?.(r); return r; } finally { setPending(false); }
  };
  const fn = (name: string, p: Record<string, unknown>, after?: (r: ActResult<T>) => void) => run('fn', `owners.${name}`, p, after);
  const err = (k: string) => (res && !res.ok ? res.fieldErrors?.[k] ?? null : null);
  return { pending, res, run, fn, setRes, err };
}

/** The website's window.confirm. */
export const ask = (title: string, message = '', ok = 'OK') => new Promise<boolean>((resolve) => {
  Alert.alert(title, message || undefined, [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(false) }, { text: ok, onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) });
});

export const Problem = ({ res }: { res: ActResult<unknown> | null }) => (res && !res.ok && !res.fieldErrors ? <Notice tone="bad">{res.message}</Notice> : null);
export const Gap = ({ children }: { children: ReactNode }) => <View style={{ gap: space.sm }}>{children}</View>;
export const Status = ({ ok, text }: { ok: boolean; text: string }) => <Notice tone={ok ? 'ok' : 'bad'}>{text}</Notice>;

/** A select: the options as chips. */
export function Pick({ label, value, onChange, options, error, help, testID }: { label?: string; value: string; onChange: (v: string) => void; options: Array<[string, string]>; error?: string | null; help?: string; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} error={error} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      {label ? <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text> : null}
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={value === v} onPress={() => onChange(v)} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
      {error ? <Small style={{ color: color.red, marginTop: space.xs }}>{error}</Small> : help ? <Small style={{ marginTop: space.xs }}>{help}</Small> : null}
    </View>
  );
}

/** details and summary: a pressable heading that shows its content. */
export function Disclosure({ title, children, open: start = false, testID }: { title: string; children: ReactNode; open?: boolean; testID?: string }) {
  const [open, setOpen] = useState(start);
  return (
    <View testID={testID} style={{ marginBottom: space.md }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red, textDecorationLine: 'underline' }]}>{title}</Text>
      </Pressable>
      {open ? <View style={{ gap: space.sm }}>{children}</View> : null}
    </View>
  );
}

/** A framed form block (the website's pt-sheet / pt-card). */
export const Sheet = ({ children, testID }: { children: ReactNode; testID?: string }) => (
  <View testID={testID} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, gap: space.sm, backgroundColor: color.white }}>{children}</View>
);

export interface PickedFile { name: string; type: string; b64: string }
/** The website's toStandardImage: a photo as a JPEG of 2000 px at most, location data gone (the re-draw drops it). */
export async function standardPhoto(uri: string, w: number, h: number, name = 'photo.jpg'): Promise<PickedFile> {
  const ctx = ImageManipulator.manipulate(uri);
  const s = fitScale(w, h);
  if (s < 1) ctx.resize(w >= h ? { width: Math.round(w * s) } : { height: Math.round(h * s) });
  const out = await (await ctx.renderAsync()).saveAsync({ compress: QUALITIES[0], format: SaveFormat.JPEG, base64: true });
  return { name: name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', b64: out.base64 ?? '' };
}
/** A file input: a photo from the library, and a PDF when `pdf` is set (the phone's document picker). */
export function FileField({ label, hint, value, onChange, error, pdf = false, testID }: { label: string; hint?: string; value: PickedFile | null; onChange: (f: PickedFile | null) => void; error?: string | null; pdf?: boolean | 'both'; testID?: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const photo = async () => {
    setProblem(null);
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    try { onChange(await standardPhoto(a.uri, a.width, a.height, a.fileName ?? 'photo.jpg')); } catch { setProblem('We could not read that file. Take a new photo, flat and in good light.'); }
  };
  const doc = async () => {
    setProblem(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true });
    const a = r.canceled ? null : r.assets?.[0];
    if (!a) return;
    try {
      const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: 'base64' });
      onChange({ name: a.name, type: a.mimeType ?? 'application/pdf', b64 });
    } catch { setProblem('That PDF could not be read. Try again.'); }
  };
  return (
    <View style={{ marginBottom: space.md, gap: space.xs }} testID={testID}>
      <Text style={type.label}>{label}</Text>
      {value ? <Small>{value.name}</Small> : null}
      <Wrap>
        {pdf !== true ? <Button variant="outline" label={value ? 'Choose another photo' : 'Choose a photo'} onPress={() => void photo()} testID={testID ? `${testID}-pick` : undefined} /> : null}
        {pdf ? <Button variant="outline" label={value ? 'Choose another PDF' : 'Choose a PDF'} onPress={() => void doc()} testID={testID && pdf === true ? `${testID}-pick` : undefined} /> : null}
        {value ? <Button variant="outline" label="Remove" onPress={() => onChange(null)} /> : null}
      </Wrap>
      {hint ? <Small>{hint}</Small> : null}
      {problem || error ? <Small style={{ color: color.red }}>{problem ?? error}</Small> : null}
    </View>
  );
}
/** A file the website's form takes as a File: the app sends it as { name, type, b64 } (see fns-owners.ts). */
export const asFiles = (m: Record<string, PickedFile | null>) => m;
