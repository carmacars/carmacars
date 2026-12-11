// Small shared parts of the people area's native components (the website's select, details, radio group and message line).
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Appear, Chip, Notice, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import { API_URL } from '@/native';
import { type ActResult } from '@/api/portal';
import { useAct } from '../act';

export type Msg = { ok: boolean; text: string } | null;
/** A line under a form: green when it worked, red when it did not (the website's .alert--ok and .alert--error). */
export const MsgLine = ({ m, testID }: { m: Msg; testID?: string }) => (m ? <Appear><View testID={testID}><Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice></View></Appear> : null);

/** The website's details and summary: a pressable heading that opens its content. */
export function Disclosure({ title, children, open: start = false, testID }: { title: string; children: ReactNode; open?: boolean; testID?: string }) {
  const [open, setOpen] = useState(start);
  return (
    <View testID={testID} style={{ marginBottom: space.md }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 48, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red }]}>{open ? '▾ ' : '▸ '}{title}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** A website select as chips: one is on. */
export function Choice<T extends string | number>({ label, value, options, onChange, testID }: { label?: string; value: T; options: Array<{ v: T; l: string }>; onChange: (v: T) => void; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      {label ? <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text> : null}
      <Wrap>{options.map((o) => <Chip key={String(o.v)} label={o.l} on={o.v === value} onPress={() => onChange(o.v)} testID={testID ? `${testID}-${String(o.v)}` : undefined} />)}</Wrap>
    </View>
  );
}

export const Label = ({ children }: { children: ReactNode }) => <Text style={[type.label, { marginBottom: space.xs }]}>{children}</Text>;
export const Hint = ({ children }: { children: ReactNode }) => <Small style={{ marginBottom: space.sm }}>{children}</Small>;

/** The address of a site file (a picture, a video) on the website. */
export const siteUrl = (path: string): string => (/^https?:/.test(path) ? path : `${API_URL}${path}`);

/** One call at a time: busy while it runs, the answer back. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const on = useRef(false);
  const run = async <T,>(f: () => Promise<T>): Promise<T | undefined> => {
    if (on.current) return undefined;
    on.current = true; setBusy(true);
    try { return await f(); } finally { on.current = false; setBusy(false); }
  };
  return { busy, run };
}

/** The named action of this area ("people.x", web/src/server/mobile/portal/fns-people.ts), with the website's { ok, data } answer. */
export function usePeopleFn() {
  const act = useAct();
  return <T = unknown>(name: string, p: Record<string, unknown> = {}): Promise<ActResult<T>> => act<T>('fn', `people.${name}`, p);
}
export const failText = (r: { ok: boolean; message?: string } | undefined): string => (r && !r.ok ? r.message ?? 'Something went wrong. Please try again.' : '');
