// Shared pieces of the claims counterparts: portal calls, status lines, chips for selects, disclosures, photo picking.
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { WhenField } from '@/ui/inputs';
import * as ImagePicker from 'expo-image-picker';
import { type ActKind, type ActResult } from '@/api/portal';
import { useAct } from '../act';
import { color, space, type } from '@/theme';
import { Appear, Check, Chip, Notice, Small, Wrap } from '@/ui/kit';

export type Say = { ok: boolean; text: string } | null;
/** A file as the app sends it to a named action (base64 in a JSON body; the action makes the form). */
export interface Pic { name: string; type: string; b64: string; uri: string }

/** Runs a portal action with a busy flag; a thrown error becomes a failed result. */
export function useCall() {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const call = async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> => {
    setBusy(true);
    try { return await act<T>(kind, action, p, o); }
    catch { return { ok: false, code: 'network', message: 'That did not work. Check the connection and try again.' }; }
    finally { setBusy(false); }
  };
  return { busy, call, fn: <T = unknown>(name: string, p: Record<string, unknown> = {}) => call<T>('fn', name, p) };
}

export function Status({ s }: { s: Say }) {
  if (!s) return null;
  return <Appear><Notice tone={s.ok ? 'ok' : 'bad'}>{s.text}</Notice></Appear>;
}

/** The website's select, as chips (one chosen). */
export function Pick<T extends string>({ label, value, options, onChange, disabled, testID }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; disabled?: boolean; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={v === value} onPress={() => { if (!disabled) onChange(v); }} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
    </View>
  );
}

/** The website's details and summary. */
export function Disclosure({ title, children, testID }: { title: ReactNode; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 48, justifyContent: 'center' }}>
        <Text style={[type.body, { color: color.red }]}>{open ? '▾ ' : '▸ '}{title}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** The website's "why is this button off" line. */
export const Why = ({ why }: { why: string | null | false | undefined }) => (why ? <Small style={{ marginBottom: space.sm }}>{why}</Small> : null);

export const Switch = ({ label, on, onChange, testID }: { label: string; on: boolean; onChange: (v: boolean) => void; testID?: string }) => <Check label={label} on={on} onChange={onChange} testID={testID} />;

/** A photo from the camera or the library, as a file to send. Documents (PDF, CSV) need a document picker the app does not have yet. */
export async function pickPics(o: { camera?: boolean; multiple?: boolean; max?: number; quality?: number } = {}): Promise<Pic[]> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: o.quality ?? 0.7, allowsMultipleSelection: !!o.multiple && !o.camera, selectionLimit: o.max ?? 1 };
  if (o.camera) {
    const ok = await ImagePicker.requestCameraPermissionsAsync();
    if (!ok.granted) return [];
  }
  const r = o.camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled) return [];
  return r.assets.filter((a) => a.base64).map((a, i) => ({ name: a.fileName ?? `photo-${Date.now()}-${i + 1}.jpg`, type: a.mimeType ?? 'image/jpeg', b64: a.base64!, uri: a.uri }));
}

export const dollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2));
/** Dollars as typed to cents; null when it is not an amount. */
export const centsOf = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : null; };
export const sayOf = (r: ActResult<unknown>, ok: string): Say => (r.ok ? { ok: true, text: ok } : { ok: false, text: r.message });

export const NO_DOCUMENT_PICKER = 'Choosing a PDF or CSV file needs the document picker (expo-document-picker), which the app does not have yet. Use a photo, or paste the text.';
/** One answer of the vision model, as the website's askVision gives it (the app goes through a named action, not /api/staff/vision). */
export type Vision = { ok: true; model: string; neurons: number; data: unknown } | { ok: false; message: string; reason?: string };
export async function askVision(fn: (name: string, p: Record<string, unknown>) => Promise<ActResult<unknown>>, purpose: 'toll_read' | 'receipt_read', b64: string): Promise<Vision> {
  const r = await fn('claims.vision', { purpose, image: `data:image/jpeg;base64,${b64}` });
  if (!r.ok) return { ok: false, message: r.message };
  return (r.data as Vision | null) ?? { ok: false, message: 'The server did not answer. Try again in a minute.' };
}

/** The website's window.confirm: the same words, in the phone's own dialog. */
export const confirmAsk = (text: string) => new Promise<boolean>((done) => {
  Alert.alert('', text, [{ text: 'Cancel', style: 'cancel', onPress: () => done(false) }, { text: 'OK', onPress: () => done(true) }], { cancelable: true, onDismiss: () => done(false) });
});
/** A date and a time as the website's datetime-local value ("2026-11-20T10:00"), chosen with the phone's pickers. */
export function DateTime({ label, value, onChange, error, testID }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; testID?: string }) {
  const [d, t] = value.split('T');
  return (
    <View>
      <WhenField label={label} mode="date" value={d ?? ''} error={error} onChange={(x) => onChange(`${x}T${t || '10:00'}`)} testID={testID} />
      <WhenField label={`${label}: time`} mode="time" value={t ?? ''} onChange={(x) => onChange(`${d || ''}T${x}`)} testID={testID ? `${testID}-time` : undefined} />
    </View>
  );
}
export const toB64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
