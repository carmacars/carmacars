// Small shared parts of the people area's native components (the website's select, details, radio group and message line).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '@/app-state';
import { cacheFile } from '../claims/_ui';
import { LongPick, MANY } from '../money/parts';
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

/** A website select as chips: one is on; a long list opens in a sheet (the form fields' mapping had 13 chips each). A long choice wraps inside its chip instead of running off the screen. */
export function Choice<T extends string | number>({ label, value, options, onChange, testID }: { label?: string; value: T; options: Array<{ v: T; l: string }>; onChange: (v: T) => void; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options.map((o) => [o.v, o.l] as const)} onChange={onChange} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      {label ? <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text> : null}
      <Wrap>{options.map((o) => <View key={String(o.v)} style={{ maxWidth: '100%' }}><Chip label={o.l} on={o.v === value} onPress={() => onChange(o.v)} testID={testID ? `${testID}-${String(o.v)}` : undefined} /></View>)}</Wrap>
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

/** A file the person picked on the phone (a PDF), sent as it is: by its address, never read into memory here. */
export interface Picked { uri: string; name: string; type: string; size: number }
/** The website's file input for a PDF: null when cancelled, a sentence when it is too large. */
export async function pickPdf(maxBytes: number, tooLarge: string): Promise<Picked | null | string> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  if (a.size && a.size > maxBytes) return tooLarge;
  return { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/pdf', size: a.size ?? 0 };
}

/** A named action of this area with a picked file: the form goes to portal.upload, the file arrives as p.file. */
export function usePeopleUpload() {
  const { api } = useApp();
  return async <T = unknown>(name: string, p: Record<string, unknown>, file: Picked): Promise<ActResult<T>> => {
    try {
      return (await api.upload('portal.upload', {}, { uri: file.uri, name: file.name, type: file.type }, { action: `people.${name}`, p: JSON.stringify(p) })) as unknown as ActResult<T>;
    } catch { return { ok: false, code: 'network', message: 'That did not work. Check the connection and try again.' }; }
  };
}

/** A PDF the website opens from one of its own addresses, kept as a file on the phone for react-native-pdf. */
export function usePdfFile(path: string | null) {
  const fn = usePeopleFn();
  const [uri, setUri] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setUri(null); setErr(null);
    void fn<{ b64: string }>('pdfFile', { path }).then(async (r) => {
      if (!live) return;
      if (!r.ok) { setErr(r.message); return; }
      const u = await cacheFile({ name: 'document.pdf', b64: r.data.b64 });
      if (live) setUri(u);
    }).catch(() => { if (live) setErr('The PDF could not be opened.'); });
    return () => { live = false; };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return { uri, err };
}
/** The text of each page as pdf.js reads it (web PdfLayoutEditor and PartnerFields), and a scan's pages as JPEGs. */
export interface PdfText { numPages: number; pages: Array<{ page: number; width: number; height: number; items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }>; scans: Array<string | null> | null }
