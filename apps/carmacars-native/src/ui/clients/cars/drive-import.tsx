import { newestFirst } from '@/ui/clients/common/rules';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Check, Field, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Line, Msg, Section, Select, useCall, useRun, type Res } from './parts';
import { CarPick } from '../common/car-pick';
import { CarList } from '../common/car-filter';

// Import photos from a Google Drive link (REQ-842): the native counterpart of web/src/features/drive-import/DriveImport.tsx.
// parseDriveLink and summaryLines are copied from drive-import/drive-folder.ts and summary.ts (pure, no imports).

interface CarOption { id: string; label: string; partner?: string | null }
interface Totals { imported?: number; skipped?: number; failed?: number; pending?: number; found?: number; cars?: number; submitted?: number; not_submitted?: Array<{ vehicle: string; reason: string }> }
interface FolderRow { id: string; name: string; path: string; state: 'pending' | 'done' | 'failed'; error: string | null; note: string | null; images: number; other: number;
  vehicle_id: string | null; vehicle: string | null; match_note: string | null; ambiguous: boolean; include: boolean; candidates: Array<{ vehicle_id: string }> }
interface ImportView {
  import: { id: string; kind: 'car' | 'bulk'; status: 'scanning' | 'review' | 'importing' | 'done' | 'failed' | 'cancelled'; error: string | null; vehicle: string | null; scanned: boolean; totals: Totals };
  folders: FolderRow[]; problems: Array<{ name: string; path: string; state: 'failed' | 'skipped'; reason: string | null }>;
}
interface RunRow { id: string; kind: 'car' | 'bulk'; status: ImportView['import']['status']; created_at: string; vehicle: string | null; totals: Totals; started_by: string | null }
type Choice = Record<string, { vehicle: string; include: boolean }>;

const ID_RE = /^[A-Za-z0-9_-]{10,100}$/;
function parseDriveLink(input: string): { kind: 'folder' | 'file'; id: string } | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/i.test(u.hostname)) return null;
  const folder = u.pathname.match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (folder && ID_RE.test(folder[1]!)) return { kind: 'folder', id: folder[1]! };
  const file = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
  if (file && ID_RE.test(file[1]!)) return { kind: 'file', id: file[1]! };
  const q = u.searchParams.get('id');
  if (q && ID_RE.test(q)) return { kind: /folderview|embeddedfolderview/.test(u.pathname) ? 'folder' : 'file', id: q };
  return null;
}
const summaryLines = (t: Totals | null | undefined): string[] => {
  const x = t ?? {};
  return ([[x.imported, 'imported'], [x.skipped, 'skipped'], [x.failed, 'failed'], [x.pending, 'to do']] as Array<[number | undefined, string]>).filter(([n]) => (n ?? 0) > 0).map(([n, w]) => `${n} ${w}`);
};
const ACTIVE = new Set(['scanning', 'importing']);
const STATUS: Record<string, string> = { scanning: 'Reading the folders', review: 'Confirm the cars', importing: 'Importing the photos', done: 'Done', failed: 'Stopped', cancelled: 'Cancelled' };
const ended = (st: string) => ['done', 'failed', 'cancelled'].includes(st);

export const DriveImport: ClientComp<{ vehicle?: { id: string; label: string }; runs?: RunRow[]; refresh?: string[] }> = ({ p: { vehicle, runs: initialRuns = [], refresh = [] }, ctx }) => {
  const { fn } = useCall();
  const [link, setLink] = useState('');
  const [submit, setSubmit] = useState(true);
  const [view, setView] = useState<ImportView | null>(null);
  const [runs, setRuns] = useState(initialRuns);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const [cars, setCars] = useState<CarOption[] | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const id = view?.import.id ?? null;
  const status = view?.import.status ?? null;
  const loaded = useRef<string | null>(null);
  const prev = useRef<string | null>(null);
  const reloadRuns = useCallback(async () => { const r = await fn<RunRow[]>('driveImportList', { vehicle: vehicle?.id ?? null }); if (r.ok) setRuns(r.data); }, [fn, vehicle?.id]);
  const load = useCallback(async (runId: string) => {
    const r = await fn<ImportView>('driveImportGet', { id: runId });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return null; }
    const d = r.data;
    setView(d);
    if (d.import.status === 'review' && loaded.current !== d.import.id) {
      loaded.current = d.import.id;
      setChoice(Object.fromEntries(d.folders.filter((f) => f.images > 0).map((f) => [f.id, { vehicle: f.vehicle_id ?? '', include: f.include }])));
      void fn<CarOption[]>('driveImportCars').then((c) => { if (c.ok) setCars(c.data); });
    }
    if (prev.current && ACTIVE.has(prev.current) && ended(d.import.status)) { void reloadRuns(); ctx.reload(); }
    prev.current = d.import.status;
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadRuns]);
  useEffect(() => {
    if (!id || !status || !ACTIVE.has(status)) return;
    const t = setInterval(() => { void load(id); }, 4000);
    return () => clearInterval(t);
  }, [id, status, load]);
  const parsed = parseDriveLink(link);
  const begin = () => run(async () => {
    setMsg(null);
    const r = await fn<{ id: string }>('driveImportStart', { link, vehicle: vehicle?.id ?? null, submit });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setLink(''); loaded.current = null;
    await load(r.data.id);
  });
  const open = (runId: string) => run(async () => { setMsg(null); loaded.current = null; await load(runId); });
  const confirm = () => run(async () => {
    if (!id) return;
    const rows = Object.entries(choice).map(([folder, c]) => ({ folder, vehicle: c.vehicle || null, include: c.include && !!c.vehicle }));
    const r = await fn<{ folders: number; photos: number }>('driveImportConfirm', { id, rows, submit });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Importing ${r.data.photos} photos from ${r.data.folders} folders. This page follows it.` });
    await load(id);
  });
  const cancel = () => run(async () => { if (!id) return; const r = await fn('driveImportCancel', { id }); if (!r.ok) setMsg({ ok: false, text: r.message }); await load(id); });
  const retry = () => run(async () => { if (!id) return; const r = await fn('driveImportRetry', { id, refresh }); setMsg(r.ok ? { ok: true, text: 'Trying the failed photos again.' } : { ok: false, text: r.message }); await load(id); });
  const chosen = Object.values(choice).filter((c) => c.include && c.vehicle).length;
  const photos = view ? view.folders.filter((f) => choice[f.id]?.include && choice[f.id]?.vehicle).reduce((n, f) => n + f.images, 0) : 0;
  const active = !!view && !ended(view.import.status);
  return (
    <View testID="drive-import">
      {!active ? (
        <Section title={vehicle ? 'Import photos from a Google Drive link' : 'Import the photos of many cars from a Google Drive folder'} testID="drive-import-form">
          <Line muted>{vehicle
            ? `Paste the link of a Drive folder shared with "Anyone with the link". Every photo in it, and in the folders inside it, goes to ${vehicle.label} as if you had added it with Add photos.`
            : 'Paste the link of the top folder (for example one folder per make, then one per car), shared with "Anyone with the link". Each folder with photos is matched to a car on the platform by the year, make, model, colour and plate in its name; you confirm or change the table before anything is imported.'}
            {' '}Photos only (JPG, PNG, HEIC, WebP, up to 15 MB each); repeating a link never adds a photo twice.</Line>
          <Field label="Google Drive folder link" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://drive.google.com/drive/folders/..." testID="drive-import-link"
            error={link.trim() && !parsed ? 'That is not a Google Drive link.' : parsed?.kind === 'file' ? 'That is the link of one file. Paste the link of the folder.' : null}
            onSubmitEditing={() => { if (parsed?.kind === 'folder') begin(); }} />
          <Check label="Submit the listing for processing when its photos are in" on={submit} onChange={setSubmit} testID="drive-import-submit" />
          <Button label={vehicle ? 'Import the photos' : 'Read the folder'} busy={pending} disabled={parsed?.kind !== 'folder'} hint={parsed?.kind !== 'folder' ? 'Paste the link of a Google Drive folder first' : undefined} onPress={begin} testID="drive-import-start" />
        </Section>
      ) : null}
      <Msg r={msg} />
      {view ? (
        <Section title={`${STATUS[view.import.status]}${view.import.vehicle ? `: ${view.import.vehicle}` : ''}`} testID="drive-import-run">
          <RunBody view={view} choice={choice} setChoice={setChoice} cars={cars} />
          {view.import.status === 'review' ? <>
            <Button label={`Import ${photos} photos from ${chosen} folders`} disabled={pending || chosen === 0} hint={chosen === 0 ? 'Tick at least one folder to import first' : undefined} onPress={confirm} testID="drive-import-confirm" />
            <Button label="Cancel" variant="outline" disabled={pending} onPress={cancel} />
          </> : null}
          {ACTIVE.has(view.import.status) ? <Button label="Cancel the import" variant="outline" disabled={pending} onPress={cancel} testID="drive-import-cancel" /> : null}
          {ended(view.import.status) ? <>
            {(view.import.totals.failed ?? 0) > 0 && view.import.scanned ? <Button label="Try the failed photos again" variant="outline" disabled={pending} onPress={retry} testID="drive-import-retry" /> : null}
            <Button label="Import another folder" variant="outline" onPress={() => { setView(null); setMsg(null); }} />
          </> : null}
        </Section>
      ) : null}
      {runs.length ? (
        <Section title="Earlier imports" testID="drive-import-runs">
          {newestFirst(runs, 'created_at').map((r) => (
            <View key={r.id} style={s.run}>
              <Pressable accessibilityRole="link" onPress={() => open(r.id)} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
                <Text style={[type.body, { color: color.red, fontFamily: font.semi }]}>{new Date(r.created_at).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })}</Text>
              </Pressable>
              <Text style={type.small}>{STATUS[r.status] ?? r.status}{r.vehicle ? `, ${r.vehicle}` : r.kind === 'bulk' ? ', many cars' : ''}{r.started_by ? `, by ${r.started_by}` : ''} <Text style={{ color: color.muted }}>{summaryLines(r.totals).join(', ')}</Text></Text>
            </View>))}
        </Section>
      ) : null}
    </View>
  );
};

function RunBody({ view, choice, setChoice, cars }: { view: ImportView; choice: Choice; setChoice: (f: (c: Choice) => Choice) => void; cars: CarOption[] | null }) {
  const { import: im, folders } = view;
  const t = im.totals;
  const done = (t.imported ?? 0) + (t.skipped ?? 0) + (t.failed ?? 0);
  const found = t.found ?? 0;
  const pct = found ? Math.min(100, Math.round((100 * done) / found)) : 0;
  if (im.status === 'scanning') {
    const read = folders.filter((f) => f.state !== 'pending').length;
    return <Text accessibilityLiveRegion="polite" style={type.small}>Reading the folders: {read} of {folders.length} read, {found} photos found so far. This page updates by itself; you can leave it and come back.</Text>;
  }
  if (im.status === 'review') return <ReviewTable folders={folders} choice={choice} setChoice={setChoice} cars={cars} />;
  return (
    <>
      {im.status === 'importing' || found > 0 ? <>
        <View accessibilityRole="progressbar" accessibilityLabel="Photos imported" accessibilityValue={{ min: 0, max: found, now: done }} style={s.bar} testID="drive-import-progress"><View style={[s.fill, { width: `${pct}%` }]} /></View>
        <Line>{im.status === 'importing' ? `Importing: ${done} of ${found} photos done.` : `${done} of ${found} photos.`} {summaryLines(t).join(', ')}.</Line>
      </> : null}
      {im.error ? <Notice tone="bad">{im.error}</Notice> : null}
      {im.status === 'done' && (t.submitted ?? 0) > 0 ? <Line>{t.submitted} {t.submitted === 1 ? 'listing was' : 'listings were'} submitted: the photos are being framed on the studio background and checked for plates.</Line> : null}
      {im.status === 'done' && (t.not_submitted ?? []).length > 0 ? <Line>Not submitted yet: {t.not_submitted!.map((n) => `${n.vehicle} (${n.reason})`).join('; ')}. Add what is missing, then press Submit for listing on the listing page.</Line> : null}
      {im.status === 'done' && (t.submitted ?? 0) === 0 && (t.not_submitted ?? []).length === 0 && (t.imported ?? 0) > 0 ? <Line>The photos are in the listing{(t.cars ?? 0) > 1 ? 's' : ''}; press Submit for listing on the listing page when the car has what it needs.</Line> : null}
      <Problems view={view} />
    </>
  );
}

function Problems({ view }: { view: ImportView }) {
  const bad = view.problems;
  const notes = view.folders.filter((f) => f.error || f.note);
  const [open, setOpen] = useState(bad.some((b) => b.state === 'failed'));
  if (!bad.length && !notes.length) return null;
  return (
    <View testID="drive-import-problems">
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
        <Text style={[type.small, { color: color.ink }]}>{bad.filter((b) => b.state === 'failed').length} failed, {bad.filter((b) => b.state === 'skipped').length} skipped: why {open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? <Appear>
        {notes.map((f) => <Line key={f.id}>{f.path || 'The link'}: {f.error ?? f.note}</Line>)}
        {bad.map((b, i) => <Line key={i}>{b.state === 'failed' ? 'Failed' : 'Skipped'} {b.path ? `${b.path.replace(/^\//, '')}/` : ''}{b.name}: {b.reason}</Line>)}
      </Appear> : null}
    </View>
  );
}

function ReviewTable({ folders, choice, setChoice, cars }: { folders: FolderRow[]; choice: Choice; setChoice: (f: (c: Choice) => Choice) => void; cars: CarOption[] | null }) {
  const withPhotos = folders.filter((f) => f.images > 0);
  const byId = useMemo(() => new Map((cars ?? []).map((c) => [c.id, c])), [cars]);
  if (!withPhotos.length) return <Line>No folder holds photos.</Line>;
  const set = (id: string, patch: Partial<{ vehicle: string; include: boolean }>) => setChoice((c) => ({ ...c, [id]: { ...(c[id] ?? { vehicle: '', include: false }), ...patch } }));
  const word = (x: CarOption) => `${x.label}${x.partner ? ` · ${x.partner}` : ''}`;
  return (
    <View testID="drive-import-table">
      {<CarList rows={withPhotos}>{(f) => {
        const c = choice[f.id] ?? { vehicle: '', include: false };
        const likely = f.candidates.map((x) => byId.get(x.vehicle_id)).filter((x): x is CarOption => !!x);
        const likelyIds = new Set(likely.map((x) => x.id));
        const currentMissing = c.vehicle && !byId.has(c.vehicle) ? f.vehicle ?? c.vehicle : null;
        const options: Array<[string, string]> = [
          ...(currentMissing ? [[c.vehicle, currentMissing] as [string, string]] : []),
          ...likely.map((x) => [x.id, `Likely: ${word(x)}`] as [string, string]),
          ...(cars ?? []).filter((x) => !likelyIds.has(x.id)).map((x) => [x.id, word(x)] as [string, string])];
        return (
          <View key={f.id} style={s.folder} testID="drive-import-row">
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={[type.label, { fontSize: 15 }]}>{f.path.replace(/^\//, '') || f.name}</Text>
                <Line muted>{f.images} photos{f.other ? ` (+${f.other} other files)` : ''}</Line>
              </View>
            </Row>
            <Check label={`Import ${f.name}`} on={c.include && !!c.vehicle} onChange={(v) => { if (c.vehicle) set(f.id, { include: v }); }} />
            <CarPick label={`Car for ${f.name}`} value={c.vehicle} none="Do not import this folder" options={options} onChange={(v) => set(f.id, { vehicle: v, include: !!v })} />
            {f.ambiguous || f.match_note || f.note ? <Line>{f.ambiguous ? 'Check this one. ' : ''}{f.match_note ?? ''}{f.note ? ` ${f.note}` : ''}</Line> : null}
          </View>);
      }}</CarList>}
    </View>
  );
}

const s = StyleSheet.create({
  run: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingVertical: space.xs },
  bar: { height: 10, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden', marginBottom: space.sm },
  fill: { height: '100%', backgroundColor: color.red },
  folder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.sm }
});
