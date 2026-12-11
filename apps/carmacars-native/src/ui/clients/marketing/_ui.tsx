// Helpers of the marketing area's counterparts (no website module): staff calls, photo address, copy, file pick, messages.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, Share, Text, View } from 'react-native';
import { useAct } from '../act';
import { takePhoto, photoProblem } from '@/native';
import { color, space, type } from '@/theme';
import { Chip, Notice, Small, Wrap } from '@/ui/kit';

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

/** Copy: the phone has no clipboard package installed, so the share sheet (with Copy in it) opens. */
export function useCopy(ms = 1500): [boolean, (text: string) => void] {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return [done, (text) => { void Share.share({ message: text }).then(() => { setDone(true); t.current = setTimeout(() => setDone(false), ms); }, () => undefined); }];
}

export interface Picked { uri: string; name: string; type: string; b64: string; width: number; height: number }
async function toB64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(new Error('The file could not be read.')); r.readAsDataURL(blob); });
}
/** A photo from the library, with its bytes (base64) for a function that takes a file. Null when cancelled. */
export async function pickPhoto(): Promise<Picked | { problem: string } | null> {
  const r = await takePhoto({ library: true });
  if (!r.ok) { const p = photoProblem(r); return p ? { problem: p } : null; }
  try { return { uri: r.shot.uri, name: r.shot.name, type: r.shot.type, b64: await toB64(r.shot.uri), width: r.shot.width, height: r.shot.height }; } catch (e) { return { problem: e instanceof Error ? e.message : 'The file could not be read.' }; }
}
export const fileOf = (x: Picked) => ({ b64: x.b64, name: x.name, type: x.type });

/** One choice of a few (the website's select), as chips. */
export function Pick<T extends string>({ label, value, options, onChange, testID }: { label?: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; testID?: string }) {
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

export const when = (s: string | null, o: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) => (s ? new Date(s).toLocaleString('en-CA', { timeZone: 'America/Toronto', ...o }) : 'never');

/** The website's window.confirm. */
export const confirmThen = (text: string, go: () => void) => Alert.alert(text, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'OK', onPress: go }]);
