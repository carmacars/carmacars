// Mirrors web/src/features/vehicles/PermitBulk.tsx: registrations in bulk (migration 5144, REQ-1345).
import { useState } from 'react';
import { Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { useAct } from './act';
import { useAct as usePlain } from '../act';
import { color, space, type } from '@/theme';
import { Badge, Button, Card, Field, H2, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Small } from './parts';
import { pickPhotoOrPdf, useFleetUpload, type Picked } from './upload';
import { CarPick } from '../common/car-pick';
import { CarList } from '../common/car-filter';

type Waiting = { id: string; file_name: string | null; vin: string | null; plate: string | null; note: string | null; suggested_vehicle_id?: string | null; document_id: string | null; created_at: string };
type Filed = { id: string; file_name: string | null; vin: string | null; plate: string | null; vehicle_name: string | null; matched_by: string | null; note: string | null; document_id: string | null; filed_at: string };
type PermitCar = { id: string; name: string; plate: string | null; vin: string | null; owner_name: string | null };
type State = 'working' | 'matched' | 'pick' | 'unread' | 'on_file' | 'failed';
type Row_ = { key: string; name: string; state: State; text: string };
const STATES: Record<State, [string, 'dark' | 'red' | 'ok' | 'muted']> = { working: ['Working', 'muted'], matched: ['Matched', 'ok'], pick: ['Pick the car', 'dark'], unread: ['Could not be read', 'dark'], on_file: ['Already on file', 'muted'], failed: ['Not uploaded', 'red'] };
const MOST = 100;
type Filing = { status: string; already?: boolean; vehicle_name?: string | null; matched_by?: string | null; note?: string | null; suggested_vehicle_id?: string | null };
/** The website's permitOutcome (permit-read.ts): what happened to one file, in words. */
function outcome(d: Filing, wasRead: boolean): { state: State; text: string } {
  if (d.status === 'on_file') return { state: 'on_file', text: `The ${d.vehicle_name} already has this file` };
  if (d.status === 'filed') return { state: 'matched', text: `${d.vehicle_name}${d.matched_by === 'vin' ? ', by its VIN' : ''}${d.note ? `. ${d.note}` : ''}` };
  if (d.already) return { state: 'pick', text: 'This file already waits for its car below' };
  if (d.suggested_vehicle_id) return { state: 'pick', text: 'The plate matches a car, the VIN does not: confirm it below' };
  return wasRead ? { state: 'pick', text: 'No car has this VIN or plate' } : { state: 'unread', text: 'No VIN or plate found: pick the car below' };
}
type Read = { vin?: string | null; plate?: string | null; year?: number | null; make?: string | null; model?: string | null; confidence?: unknown; problems?: unknown };
const HOW: Record<string, string> = { vin: 'by its VIN', plate: 'by its plate', hand: 'picked by hand' };

export const PermitBulk: ClientComp<{ waiting: Waiting[]; filed: Filed[]; cars: PermitCar[]; base: '/admin' | '/staff'; missing?: Array<{ id: string; name: string; plate: string | null }> }> = ({ p, ctx }) => {
  const { waiting, filed, cars, base, missing = [] } = p;
  const act = useAct();
  const send = useFleetUpload();
  const plain = usePlain();
  const [rows, setRows] = useState<Row_[]>([]);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const [showMissing, setShowMissing] = useState(false);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const put = (key: string, r: Partial<Row_>) => setRows((x) => x.map((y) => (y.key === key ? { ...y, ...r } : y)));

  const firstPage = async (f: Picked): Promise<Picked | null> => {
    try {
      const b64 = await FileSystem.readAsStringAsync(f.uri, { encoding: 'base64' });
      const r = await plain<{ scans?: Array<string | null> }>('fn', 'claims.pdfRead', { file: { b64 }, maxPages: 1 });
      const jpeg = r.ok ? r.data.scans?.[0] : null;
      if (!jpeg) return null;
      const uri = `${FileSystem.cacheDirectory}permit-page-${Date.now()}.jpg`;
      await FileSystem.writeAsStringAsync(uri, jpeg, { encoding: 'base64' });
      return { uri, name: 'permit-page.jpg', type: 'image/jpeg', takenAt: null, size: jpeg.length };
    } catch { return null; }
  };

  const run = async () => {
    const got = await pickPhotoOrPdf({ many: true });
    if (!got.ok) return;
    setBusy(true);
    setLeft(Math.max(0, got.files.length - MOST));
    const list = got.files.slice(0, MOST).map((f, i) => ({ f, key: `${Date.now()}-${i}` }));
    setRows((x) => [...list.map(({ f, key }) => ({ key, name: f.name, state: 'working' as const, text: 'Reading the VIN and plate' })), ...x]);
    for (const { f, key } of list) {
      let read: Read | null = null;
      // a PDF is filed as it is; its first page (a scan's JPEG, from the server's claims.pdfRead) is what is read, as the website does
      let shot: Picked | null = f;
      if (f.type === 'application/pdf') shot = await firstPage(f);
      const rd = shot ? await send<{ read?: Read }>('permit_read', shot) : null;
      if (rd?.ok && rd.data.read) read = rd.data.read;
      put(key, { text: read?.vin || read?.plate ? `Read ${[read.vin && `VIN ${read.vin}`, read.plate && `plate ${read.plate}`].filter(Boolean).join(', ')}: filing` : 'No VIN or plate read: filing it for a pick' });
      const r = await send<Filing>('permit_file', f, {
        ...(read?.vin ? { vin: read.vin } : {}), ...(read?.plate ? { plate: read.plate } : {}),
        read: JSON.stringify(read ? { vin: read.vin, plate: read.plate, year: read.year, make: read.make, model: read.model, confidence: read.confidence, problems: read.problems } : {}) });
      put(key, r.ok ? outcome(r.data, !!(read?.vin || read?.plate)) : { state: 'failed', text: r.message });
    }
    setBusy(false);
    ctx.reload();
  };

  const go = async (id: string, what: 'permit_assign' | 'permit_discard') => {
    setPending(true);
    const r = await act('fn', 'fleet.staffDo', { action: what, p: what === 'permit_assign' ? { upload: id, vehicle_id: pick[id] ?? waiting.find((w) => w.id === id)?.suggested_vehicle_id ?? '' } : { upload: id, reason: why[id] ?? '' }, refresh: [`${base}/ownership-documents`] });
    const d = r.ok ? (r.data as { ok: boolean; message?: string }) : { ok: false, message: r.message };
    setPending(false);
    setErr((x) => ({ ...x, [id]: d.ok ? '' : d.message ?? 'That did not work.' }));
    if (d.ok) ctx.reload();
  };

  return (
    <View testID="permit-bulk">
      <Card style={{ marginBottom: space.md }}>
        <H2 style={{ marginTop: 0 }}>Upload registrations</H2>
        <Small style={{ marginBottom: space.md }}>Up to {MOST} photos or PDFs at once, one car in each.</Small>
        <Button label={busy ? 'Working' : 'Choose the files'} busy={busy} onPress={() => void run()} testID="permit-pick-label" />
        {missing.length > 0 ? <Button variant="ghost" size="sm" label={missing.length === 1 ? '1 car has no registration on file' : `${missing.length} cars have no registration on file`} onPress={() => setShowMissing((x) => !x)} testID="permit-missing" /> : null}
        {showMissing ? <View>{missing.map((m) => <Small key={m.id}>{m.name}{m.plate ? ` · ${m.plate}` : ''}</Small>)}</View> : null}
        {left > 0 ? <Small>Only the first {MOST} files were taken. Add the other {left} after these.</Small> : null}
        {rows.length > 0 ? <View testID="permit-rows">{rows.map((r) => (
          <View key={r.key} style={{ marginTop: space.sm }}>
            <Row style={{ alignItems: 'center', gap: space.xs }}><Badge label={STATES[r.state][0]} tone={STATES[r.state][1]} /><Text style={[type.small, { fontWeight: '700', flexShrink: 1 }]}>{r.name}</Text></Row>
            <Small>{r.text}</Small>
          </View>))}</View> : null}
      </Card>

      <Card style={{ marginBottom: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}><H2 style={{ marginTop: 0, flexShrink: 1 }}>Waiting for a car</H2><Badge label={String(waiting.length)} tone={waiting.length ? 'red' : 'muted'} /></Row>
        {waiting.length === 0 ? <Small>Every uploaded registration is on its car.</Small> : <View testID="permit-waiting">{waiting.map((w) => {
          const car = pick[w.id] ?? w.suggested_vehicle_id ?? '';
          const reason = (why[w.id] ?? '').trim();
          return (
            <Card key={w.id} testID={`permit-wait-${w.id}`} style={{ marginTop: space.sm }}>
              <Text style={type.small}><Text style={{ fontWeight: '700' }}>{w.file_name ?? 'Registration'}</Text>{w.vin ? ` · VIN ${w.vin}` : ''}{w.plate ? ` · plate ${w.plate}` : ''}</Text>
              {w.document_id ? <Text style={[type.small, { color: color.red }]} onPress={() => ctx.open(`${base}/documents/${w.document_id}`)}>Open the file</Text> : null}
              {w.note ? <Small>{w.note}</Small> : null}
              <CarPick label="Car" testID="permit-wait-car" value={car} placeholder="Choose the car" onChange={(v) => setPick((x) => ({ ...x, [w.id]: v }))} options={cars.map((c) => [c.id, [c.name, c.plate, c.owner_name].filter(Boolean).join(', ')])} />
              <Field label="Or set it aside: why" value={why[w.id] ?? ''} onChangeText={(v) => setWhy((x) => ({ ...x, [w.id]: v }))} />
              <Button label="File it on this car" disabled={pending || !car} onPress={() => void go(w.id, 'permit_assign')} testID="permit-wait-file" />
              {!car ? <Small style={{ marginBottom: space.md }}>Choose the car first</Small> : null}
              <Button label="Set aside" variant="outline" disabled={pending || !reason} onPress={() => void go(w.id, 'permit_discard')} />
              {!reason ? <Small>Say why first</Small> : null}
              {err[w.id] ? <Small style={{ color: color.red }}>{err[w.id]}</Small> : null}
            </Card>);
        })}</View>}
      </Card>

      <Card>
        <H2 style={{ marginTop: 0 }}>Filed lately</H2>
        {filed.length === 0 ? <Small>The registrations you file show here with their car.</Small> : <View testID="permit-filed">{<CarList rows={filed}>{(x) => (
          <View key={x.id} style={{ marginBottom: space.sm }}>
            <Text style={type.small}><Text style={{ fontWeight: '700' }}>{x.vehicle_name}</Text> {[x.file_name, x.matched_by ? HOW[x.matched_by] : null].filter(Boolean).join(', ')}{x.note ? `. ${x.note}` : ''}</Text>
            {x.document_id ? <Text style={[type.small, { color: color.red }]} onPress={() => ctx.open(`${base}/documents/${x.document_id}`)}>Open</Text> : null}
          </View>)}</CarList>}</View>}
      </Card>
    </View>
  );
};
