// Shared pieces of the claims counterparts: portal calls, status lines, chips for selects, disclosures, photo picking.
import { useState, type ReactNode } from 'react';
import { Alert, Image, Platform, Pressable, Share, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { WhenField } from '@/ui/inputs';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import Pdf from 'react-native-pdf';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { type ActKind, type ActResult } from '@/api/portal';
import { useAct } from '../act';
import { color, space, type } from '@/theme';
import { Appear, Button, Check, Chip, Notice, Small, Wrap } from '@/ui/kit';
import { LongPick, MANY } from '../money/parts';

export type Say = { ok: boolean; text: string } | null;
/** A file as the app sends it to a named action (base64 in a JSON body; the action makes the form). */
export interface Pic { name: string; type: string; b64: string; uri: string }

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

export function Status({ s }: { s: Say }) {
  if (!s) return null;
  return <Appear><Notice tone={s.ok ? 'ok' : 'bad'}>{s.text}</Notice></Appear>;
}

/** The website's select, as chips (one chosen). */
export function Pick<T extends string>({ label, value, options, onChange, disabled, testID }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; disabled?: boolean; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} disabled={disabled} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{options.map(([v, l]) => <View key={v} style={{ maxWidth: '100%' }}><Chip label={l} on={v === value} onPress={() => { if (!disabled) onChange(v); }} testID={testID ? `${testID}-${v}` : undefined} /></View>)}</Wrap>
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

/** A photo from the camera or the library, as a file to send. */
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


export const MAX_FILE = 15 * 1024 * 1024;
/** A file of the phone (PDF, CSV, photo) chosen with the document picker, as a file to send. null when cancelled; a text when it is refused. */
export async function pickDoc(types: string[]): Promise<Pic | null | string> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  if (a.size && a.size > MAX_FILE) return 'That file is over 15 MB.';
  const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: 'base64' });
  return { name: a.name, type: a.mimeType ?? (/\.pdf$/i.test(a.name) ? 'application/pdf' : /\.csv$/i.test(a.name) ? 'text/csv' : 'application/octet-stream'), b64, uri: a.uri };
}
export const textOf = (b64: string) => decodeURIComponent(escape(atob(b64)));

/** The file's bytes written to the phone's cache, for the viewer and the share sheet. */
export async function cacheFile(f: { name: string; b64: string }): Promise<string> {
  const uri = `${FileSystem.cacheDirectory ?? ''}${Date.now()}-${f.name.replace(/[^A-Za-z0-9._-]/g, '_')}`;
  await FileSystem.writeAsStringAsync(uri, f.b64, { encoding: 'base64' });
  return uri;
}
/** Shares or opens a stored file with the phone's other apps (print, save, mail). */
export async function shareFile(uri: string, type: string) {
  if (Platform.OS === 'android') await ReactNativeBlobUtil.android.actionViewIntent(uri.replace(/^file:\/\//, ''), type);
  else await Share.share({ url: uri });
}

/** A PDF or a photo drawn in the app with a Share button: the website's link that opens or downloads a file. */
export function FileView({ uri, type, name, onClose }: { uri: string; type: string; name: string; onClose: () => void }) {
  const isPdf = type === 'application/pdf' || /\.pdf$/i.test(name);
  const [bad, setBad] = useState(false);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.white, paddingTop: space.xl }}>
        <View style={{ padding: space.md }}>
          <Small style={{ marginBottom: space.sm }}>{name}</Small>
          <Button variant="outline" label="Share or save" onPress={() => void shareFile(uri, type)} />
          <Button variant="ghost" label="Close" onPress={onClose} />
        </View>
        {bad ? <Notice tone="bad">This file could not be drawn.</Notice>
          : isPdf ? <Pdf source={{ uri }} style={{ flex: 1 }} fitPolicy={0} onError={() => setBad(true)} />
          : <ImageFill uri={uri} />}
      </View>
    </Modal>
  );
}
const ImageFill = ({ uri }: { uri: string }) => <Image source={{ uri }} style={{ flex: 1 }} resizeMode="contain" />;
/** Fetches a file the website serves from a signed-in route (the app has no cookie) and opens it in the app. */
export function useFileView() {
  const { fn } = useCall();
  const [file, setFile] = useState<{ uri: string; type: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const open = async (path: string) => {
    setErr(null);
    const r = await fn<{ name: string; type: string; b64: string }>('claims.fetchFile', { path });
    if (!r.ok) { setErr(r.message); return; }
    setFile({ uri: await cacheFile(r.data), type: r.data.type, name: r.data.name });
  };
  const node = <>{file ? <FileView {...file} onClose={() => setFile(null)} /> : null}{err ? <Status s={{ ok: false, text: err }} /> : null}</>;
  return { open, node };
}
/** One answer of the vision model, as the website's askVision gives it (the app goes through a named action, not /api/staff/vision). */
export type Vision = { ok: true; model: string; neurons: number; data: unknown } | { ok: false; message: string; reason?: string };
export async function askVision(fn: (name: string, p: Record<string, unknown>) => Promise<ActResult<unknown>>, purpose: 'toll_read' | 'receipt_read' | 'quote_read', b64: string, mime = 'image/jpeg'): Promise<Vision> {
  const r = await fn('claims.vision', { purpose, image: `data:${mime};base64,${b64}` });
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
      <WhenField label={`${label.replace(/ \*$/, '')}: time${label.endsWith('*') ? ' *' : ''}`} mode="time" value={t ?? ''} onChange={(x) => onChange(`${d || ''}T${x}`)} testID={testID ? `${testID}-time` : undefined} />
    </View>
  );
}
export const toB64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
