// Shared pieces of the ops counterparts: the website's fetch helpers (liveRead, liveDo, phoneRead, phoneDo, /api/agents)
// as named portal actions, polling, links, disclosures and pickers on a phone.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { useAct } from '../act';
import { color, font, space, type } from '@/theme';
import { Appear, Chip, Wrap } from '@/ui/kit';
import { LongPick, MANY } from '../money/parts';

/** The website's helpers throw the server's sentence; so do these. */
export function useOps() {
  const act = useAct();
  const run = async <T,>(name: string, p: Record<string, unknown>): Promise<T> => {
    let r;
    try { r = await act<T>('fn', name, p); } catch { throw new Error('That did not work. Check the connection and try again.'); }
    if (!r.ok) throw new Error(r.message);
    return r.data;
  };
  return {
    liveRead: <T,>(what: string, p: Record<string, string | number | undefined> = {}) => run<T>('ops.liveRead', { what, ...p }),
    liveDo: <T = { ok: boolean }>(action: string, p: Record<string, unknown> = {}) => run<T>('ops.liveDo', { action, ...p }),
    phoneRead: <T,>(what: string, p: Record<string, string | number | undefined> = {}) => run<T>('ops.phoneRead', { what, ...p }),
    phoneDo: <T = { ok: boolean }>(action: string, p: Record<string, unknown> = {}) => run<T>('ops.phoneDo', { action, ...p }),
    lensRead: <T,>(what: string, p: Record<string, string | number | undefined> = {}) => run<T>('ops.lensRead', { what, ...p }),
    lensDo: <T = { ok: boolean }>(action: string, p: Record<string, unknown> = {}) => run<T>('ops.lensDo', { action, ...p }),
    liveMap: <T,>(p: Record<string, string> = {}) => run<T>('ops.liveMap', p),
    livePeople: <T,>() => run<T>('ops.livePeople', {}),
    recording: (url: string) => run<{ url: string }>('ops.recording', { url }),
    agent: <T = { ok: boolean; message?: string; number?: string }>(p: Record<string, unknown>) => run<T>('ops.agent', p).catch((e: Error) => ({ ok: false, message: e.message }) as T)
  };
}

/** Runs `fn` every `ms` while the app is in front, and once when it comes back (the website's visibilitychange). */
export function usePoll(fn: () => void, ms: number, on = true) {
  const f = useRef(fn);
  useEffect(() => { f.current = fn; });
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (AppState.currentState === 'active') f.current(); }, ms);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') f.current(); });
    return () => { clearInterval(t); sub.remove(); };
  }, [ms, on]);
}

export const sentence = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** The site's address for a path the server sent (listing photos); null when the app cannot tell where it is. */
export function usePhoto() {
  const { config } = useApp();
  const site = (config?.site_url ?? '').replace(/\/$/, '');
  return (path: string | null | undefined): string | null => (!path ? null : /^https?:\/\//.test(path) ? path : path.startsWith('/') && site ? `${site}${path}` : null);
}

export function Lnk({ label, onPress, testID, muted }: { label: string; onPress: () => void; testID?: string; muted?: boolean }) {
  return (
    <Pressable testID={testID} accessibilityRole="link" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={{ minHeight: 32, justifyContent: 'center' }}>
      <Text style={[type.body, { color: muted ? color.muted : color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: muted ? color.muted : color.red }]}>{label}</Text>
    </Pressable>
  );
}

/** The website's details and summary. */
export function Disc({ title, children, open: o = false, testID }: { title: string; children: ReactNode; open?: boolean; testID?: string }) {
  const [open, setOpen] = useState(o);
  return (
    <View testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => setOpen(!open)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Text style={[type.body, { color: color.ink, flex: 1 }]}>{title}</Text>
        <Text style={[type.h3, { color: color.muted }]}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** The website's select, as chips (one chosen). */
export function Pick<T extends string | number>({ label, value, options, onChange, testID }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{options.map(([v, l]) => <Chip key={String(v)} label={l} on={v === value} onPress={() => onChange(v)} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
    </View>
  );
}

/** A text line with a bold lead: the website's "<b>Label:</b> text". */
export const Bold = ({ children }: { children: ReactNode }) => <Text style={{ fontFamily: font.semi, color: color.ink }}>{children}</Text>;

/** A small coloured tag (the website's adm-b). */
export function Tag({ label, tone = 'light', testID }: { label: string; tone?: 'dark' | 'red' | 'amber' | 'light' | 'ok'; testID?: string }) {
  const bg = tone === 'dark' ? color.black : tone === 'red' ? color.red : tone === 'amber' ? color.warnSoft : tone === 'ok' ? color.okSoft : color.track;
  const fg = tone === 'dark' || tone === 'red' ? color.white : tone === 'amber' ? color.warn : tone === 'ok' ? color.ok : color.ink;
  return <View testID={testID} style={{ backgroundColor: bg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start', maxWidth: '100%' }}><Text style={{ fontFamily: font.semi, fontSize: 12, color: fg }}>{label}</Text></View>;
}

/** Loads on mount and on demand; the error is the server's sentence. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const l = useRef(load);
  useEffect(() => { l.current = load; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => { try { setData(await l.current()); setErr(''); } catch (e) { setErr(sentence(e, 'Could not load')); } }, deps);
  useEffect(() => { void reload(); }, [reload]);
  return { data, err, reload, setData };
}

// "Thu, Nov 12, 2026, 3:05 p.m." in Toronto time: the website's when() (features/agreement/model.ts), whose own file pulls in the agreement.
import { clockTo, torontoAt } from './_web';
const W_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = torontoAt(iso);
  return p ? `${W_DAY[p.weekday]}, ${W_MON[p.month - 1]} ${p.day}, ${p.year}, ${clockTo(iso)}` : '';
}
/** The website's money(cents, { cents: true }). */
export const money = (c: number) => `${c < 0 ? '−$' : '$'}${Math.abs(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Wrap or Row with a test id and a spoken label (the kit's own take neither). */
export function Group({ children, label, testID, row, style }: { children: ReactNode; label?: string; testID?: string; row?: boolean; style?: Parameters<typeof View>[0]['style'] }) {
  return <View testID={testID} accessibilityLabel={label} style={[{ flexDirection: 'row', alignItems: 'center', gap: space.sm }, !row && { flexWrap: 'wrap' }, style]}>{children}</View>;
}
