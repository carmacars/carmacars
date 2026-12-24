// Helpers of the marketing area's counterparts (no website module): staff calls, photo address, copy, file pick and send, messages.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, Share, Text, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { useApp } from '@/app-state';
import type { ActResult } from '@/api/portal';
import { useAct } from '../act';
import { takePhoto, photoProblem } from '@/native';
import { color, space, type } from '@/theme';
import { Chip, Notice, Small, Wrap } from '@/ui/kit';
import { LongPick, MANY } from '../money/parts';

export type Msg = { ok: boolean; text: string } | null;
export const MsgNotice = ({ m }: { m: Msg }) => (m ? <Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice> : null);

/** The website's staffRead and staffDo (src/server/actions/staff-tools) as portal functions (fns-marketing.ts). */
export function useStaff() {
  const act = useAct();
  return {
    read: <T,>(what: string, p: Record<string, unknown> = {}) => act<T>('fn', 'marketing.staffRead', { what, p }),
    doit: <T,>(action: string, p: Record<string, unknown> = {}, refresh: string[] = []) => act<T>('fn', 'marketing.staffDo', { action, p, refresh })
  };
}

/** Loads a staffRead and again when reload() is called. */
export function useStaffRead<T>(what: string, p: Record<string, unknown> = {}) {
  const staff = useStaff();
  const [d, setD] = useState<T | null>(null);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(p);
  useEffect(() => {
    let on = true;
    void staff.read<T>(what, p).then((r) => { if (on && r.ok) setD(r.data); }, () => undefined);
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what, key, tick]);
  return { d, setD, reload: () => setTick((n) => n + 1) };
}

let base: string | null = null;
/** The website's photoUrl: a stored path becomes the public address of the photo bucket. */
export function usePhotoUrl(): (path: string) => string {
  const act = useAct();
  const [b, setB] = useState(base);
  useEffect(() => { if (base !== null) return; void act<{ base: string }>('fn', 'marketing.photoBase', {}).then((r) => { if (r.ok) { base = r.data.base; setB(base); } }, () => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (path: string) => (/^https?:\/\//.test(path) ? path : `${b ?? ''}${path.startsWith('/sample-photos/') || path.startsWith('/addon-photos/') || path.startsWith('/studio/') ? path : `/${path.replace(/^\//, '')}`}`);
}

/** The website's navigator.clipboard.writeText: copies to the phone's clipboard, "Copied" shows for ms. */
export function useCopy(ms = 1500): [boolean, (text: string) => Promise<boolean>] {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return [done, async (text) => {
    try { await Clipboard.setStringAsync(text); } catch { return false; }
    setDone(true); if (t.current) clearTimeout(t.current); t.current = setTimeout(() => setDone(false), ms); return true;
  }];
}

/** A file on the phone, sent by its address (never read into the app's memory). */
export interface Picked { uri: string; name: string; type: string; width: number; height: number }
/** A photo from the library. Null when cancelled. */
export async function pickPhoto(): Promise<Picked | { problem: string } | null> {
  const r = await takePhoto({ library: true });
  if (!r.ok) { const p = photoProblem(r); return p ? { problem: p } : null; }
  return { uri: r.shot.uri, name: r.shot.name, type: r.shot.type, width: r.shot.width, height: r.shot.height };
}

/** A portal step with files (portal.upload, web/src/server/mobile/portal/upload.ts): the values go as JSON, each file as a form part by its address. */
export function useSend() {
  const { api } = useApp();
  return async <T = unknown>(action: string, p: Record<string, unknown>, files: Record<string, Pick1 | null | undefined> = {}): Promise<ActResult<T>> =>
    (await api.form('portal.upload', () => {
      const f = new FormData();
      f.append('action', action); f.append('p', JSON.stringify(p));
      for (const [k, x] of Object.entries(files)) if (x) f.append(k, { uri: x.uri, name: x.name, type: x.type } as unknown as Blob);
      return f;
    })) as unknown as ActResult<T>;
}
type Pick1 = { uri: string; name: string; type: string };

/** Fetches a file through a named action (the website's cookie route as a step): saved to the cache, its address returned. */
export function useFetchFile() {
  const act = useAct();
  return async (action: string, p: Record<string, unknown>, name: string): Promise<{ uri: string; type: string; b64: string } | { problem: string }> => {
    const r = await act<{ b64: string; type: string }>('fn', action, p);
    if (!r.ok) return { problem: r.message || 'The file could not be read.' };
    try {
      const f = new File(Paths.cache, name);
      f.create({ overwrite: true, intermediates: true });
      f.write(r.data.b64, { encoding: 'base64' });
      return { uri: f.uri, type: r.data.type, b64: r.data.b64 };
    } catch { return { problem: 'The file could not be saved on the phone.' }; }
  };
}

/** Opens a saved file in the phone's viewer (Android) or the share sheet (iOS): the website's download. */
export async function shareFile(uri: string, type: string) {
  if (Platform.OS === 'android') await ReactNativeBlobUtil.android.actionViewIntent(uri.replace(/^file:\/\//, ''), type);
  else await Share.share({ url: uri });
}

/** One choice of a few (the website's select), as chips. */
export function Pick<T extends string>({ label, value, options, onChange, testID }: { label?: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text> : null}
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={v === value} onPress={() => onChange(v)} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
    </View>
  );
}

/** details and summary: a pressable heading that shows its body. */
export function Disclosure({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => setOpen(!open)} hitSlop={6} style={{ paddingVertical: space.sm }}>
        <Text style={[type.label, { color: color.ink }]}>{open ? '▾ ' : '▸ '}{title}</Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}
export const Muted = ({ children }: { children: ReactNode }) => <Small style={{ marginBottom: space.sm }}>{children}</Small>;
/** A button with a long label (the website wraps it) stays inside the screen: the label ends in an ellipsis, the full label is its accessibility label. */
export const FIT = { maxWidth: '100%' as const, alignItems: 'stretch' as const };
export const FIT_TEXT = { flexShrink: 1 };

export const when = (s: string | null, o: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) => (s ? new Date(s).toLocaleString('en-CA', { timeZone: 'America/Toronto', ...o }) : 'never');

/** The website's window.confirm. */
export const confirmThen = (text: string, go: () => void) => Alert.alert(text, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'OK', onPress: go }]);
