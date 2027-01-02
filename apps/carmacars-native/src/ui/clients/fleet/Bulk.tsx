// Mirrors web/src/features/old-photos/Bulk.tsx: Add old photos, the pile (5185), the handover photo catch-up (REQ-1120).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, Notice, Wrap } from '@/ui/kit';
import { useAct } from '../act';
import type { ClientComp } from '../types';
import { FUEL_EIGHTHS, RETURN_SURE, actionWords, checkWords, eighthsToPct, flagPills, groupByTime, isReturnDoubt, readyForAll, type Option, type Suggestion } from './web';
import { Small, Select } from './parts';
import { pickPhotos, useFleetUpload, type Picked } from './upload';
import { UploadList, useUploads, type Kind } from './useUploads';

interface Pick { id: string; file: Picked; at: string | null; weak: boolean; gps: { lat: number; lng: number } | null }
interface Row { km: string; fuel: string; doneBy: string; checked: boolean; state?: 'working' | 'sent' | 'refused' | 'requested'; msg?: string; why?: string; /** REQ-1546: the car is here and the time is right */ here?: boolean }

const TZ = 'America/Toronto';
const fmt = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : 'No time on these photos');
const off = (m: number) => (m < 1 ? 'taken at that time' : m < 90 ? `${m} min apart` : `${Math.round(m / 60)} h apart`);
const word = (k: Kind) => (k === 'pickup' ? 'Check-in' : 'Check-out');
const blank: Row = { km: '', fuel: '', doneBy: '', checked: false };
const FUEL: Array<[string, string]> = [['', 'Not known'], ...FUEL_EIGHTHS.map(([w, pct]) => [String(Math.round(pct / 12.5)), w] as [string, string])];

export const Bulk: ClientComp<{ gapMinutes: number; lead?: boolean }> = ({ p }) => {
  const send = useFleetUpload();
  const act = useAct();
  const [picks, setPicks] = useState<Pick[]>([]);
  const [status, setStatus] = useState<'reading' | 'ready' | null>(null);
  const [sugg, setSugg] = useState<Record<number, Suggestion>>({});
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [preview, setPreview] = useState<number[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const after = useRef<Record<string, { booking: string; kind: Kind; km: string; fuel: string; doneBy: string }>>({});
  const up = useUploads();
  const groups = useMemo(() => groupByTime(picks, p.gapMinutes), [picks, p.gapMinutes]);
  const row = (i: number) => rows[i] ?? blank;
  const set = (i: number, r: Partial<Row>) => setRows((x) => ({ ...x, [i]: { ...(x[i] ?? blank), ...r } }));
  useEffect(() => { if (p.lead) void act<Array<{ id: string; name: string }>>('fn', 'fleet.fieldPeople').then((r) => { if (r.ok && Array.isArray(r.data)) setPeople(r.data); }); }, [p.lead]); // eslint-disable-line react-hooks/exhaustive-deps

  // the readings and the tag go on the report once its photos are in
  useEffect(() => {
    for (const [k, a] of Object.entries(after.current)) {
      const mine = up.items.filter((u) => u.booking === a.booking && u.kind === a.kind);
      if (!mine.length || mine.some((u) => u.state !== 'done' && u.state !== 'failed') || !mine.some((u) => u.state === 'done')) continue;
      delete after.current[k];
      void act('ops', 'catchup_report_set', { booking: a.booking, kind: a.kind, odometer_km: a.km || null, fuel_pct: a.fuel === '' ? null : eighthsToPct(Number(a.fuel)), done_by: a.doneBy || null });
    }
  }, [up.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async () => {
    const r = await pickPhotos({ many: true });
    if (!r.ok) { if (r.message) setErr(r.message); return; }
    setErr(null); setStatus('reading'); setSugg({}); setChosen({}); setRows({}); setPreview(null);
    const next = r.files.map((file, i) => ({ id: `${i}-${file.uri}`, file, at: file.takenAt ? new Date(file.takenAt).toISOString() : null, weak: false, gps: file.gps ?? null }));
    setPicks(next);
    const gs = groupByTime(next, p.gapMinutes);
    const plates = await Promise.all(gs.map(async (g) => {
      for (const x of [g.items[0], g.items[Math.floor(g.items.length / 2)]].filter((v, i, a) => v && a.indexOf(v) === i)) {
        const res = await send<{ plate?: string | null }>('old_photo_plate', x!.file);
        if (res.ok && res.data.plate) return res.data.plate;
      }
      return null;
    }));
    const res = await send<{ groups?: Suggestion[] }>('old_photo_suggest', next[0]!.file,
      { groups: JSON.stringify(gs.map((g, i) => ({ i: g.i, from: g.from, to: g.to, mid: g.mid, weak: g.weak, plate: plates[i] }))) });
    if (res.ok) setSugg(Object.fromEntries((res.data.groups ?? []).map((s) => [s.i, s]))); else setErr(res.message || 'The matches did not load. Try again.');
    setStatus('ready');
  };

  const readDash = async (i: number, o: Option) => {
    const g = groups.find((x) => x.i === i);
    if (!g) return;
    set(i, { state: 'working', msg: 'Reading the dashboard' });
    for (const x of g.items.slice(-3).reverse()) {
      const r = await send<{ odometer_km?: number; fuel_eighths?: number }>('catchup_dash', x.file, { booking: o.booking_id });
      if (r.ok && typeof r.data.odometer_km === 'number') {
        setRows((s) => { const c = s[i] ?? blank; return { ...s, [i]: { ...c, km: c.km || String(r.data.odometer_km), fuel: c.fuel || String(r.data.fuel_eighths ?? ''), state: undefined, msg: 'Read from the photo: check it.' } }; });
        return;
      }
    }
    set(i, { state: undefined, msg: 'No dashboard found in the last photos. Type the odometer and pick the fuel.' });
  };

  const queue = (i: number, o: Option) => {
    const g = groups.find((x) => x.i === i)!;
    const r = row(i);
    up.add(g.items.map((x) => ({ file: x.file, at: x.at })), o.booking_id, o.kind);
    if (!o.needs_record && (r.km || r.fuel || r.doneBy)) after.current[`${o.booking_id}:${o.kind}`] = { booking: o.booking_id, kind: o.kind, km: r.km, fuel: r.fuel, doneBy: r.doneBy };
    if (o.needs_record && r.doneBy) after.current[`${o.booking_id}:${o.kind}`] = { booking: o.booking_id, kind: o.kind, km: '', fuel: '', doneBy: r.doneBy };
    set(i, { state: 'sent', msg: undefined });
  };

  const run = async (i: number) => {
    const g = groups.find((x) => x.i === i);
    const o = sugg[i]?.options[chosen[i] ?? 0];
    if (!g || !o) return;
    const r = row(i);
    if (o.needs_record) {
      set(i, { state: 'working', msg: undefined });
      const res = await act('ops', 'handover_record_now', { booking: o.booking_id, kind: o.kind, at: g.mid, odometer_km: r.km || null,
        fuel_pct: r.fuel === '' ? null : eighthsToPct(Number(r.fuel)), reason: 'Recorded from the photos taken then (catch-up)', ...(r.here ? { return_confirmed: true } : {}) });
      if (!res.ok) { set(i, { state: 'refused', msg: res.message }); return; }
    }
    queue(i, o);
  };

  const override = async (i: number) => {
    const g = groups.find((x) => x.i === i);
    const o = sugg[i]?.options[chosen[i] ?? 0];
    const r = row(i);
    if (!g || !o || (r.why ?? '').trim().length < 5) { set(i, { msg: 'Say why (at least 5 characters).' }); return; }
    set(i, { state: 'working' });
    const res = await act<{ status?: string }>('ops', 'handover_override', { booking: o.booking_id, kind: o.kind, at: g.mid, odometer_km: r.km || null,
      fuel_pct: r.fuel === '' ? null : eighthsToPct(Number(r.fuel)), reason: r.why, ...(r.here ? { return_confirmed: true } : {}) });
    if (!res.ok) { set(i, { state: 'refused', msg: res.message }); return; }
    if (res.data?.status === 'requested') { set(i, { state: 'requested', msg: 'Asked an Admin. Add the photos once it is approved.' }); return; }
    queue(i, o);
  };

  const addAll = async (list: number[]) => { setPreview(null); for (const i of list) await run(i); };
  const sent = Object.fromEntries(Object.entries(rows).filter(([, r]) => r.state === 'sent' || r.state === 'requested'));
  const ready = status === 'ready' ? readyForAll(groups, sugg, chosen, Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.checked])), sent) : [];

  return (
    <View testID="op-bulk">
      <Card testID="op-bulk-pick" onPress={status === 'reading' ? undefined : () => void choose()} label="Choose all the photos" style={{ marginBottom: space.md }}>
        <Text style={[type.body, { fontWeight: '700' }]}>{status === 'reading' ? 'Sorting your photos' : picks.length ? 'Choose another pile' : 'Choose all the photos'}</Text>
        <Small>Every check-in and check-out photo, in one go. Each session is matched to its booking.</Small>
      </Card>
      {status === 'reading' ? <Small testID="op-bulk-reading">Reading the times and the plates of {picks.length || 'your'} photos.</Small> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {p.lead && ready.length > 1 && !preview ? <Button label={`Add all ${ready.length} matched sessions`} onPress={() => setPreview(ready)} testID="op-all" /> : null}
      {preview ? <Card testID="op-preview" style={{ marginVertical: space.md }}>
        <Text style={[type.body, { fontWeight: '700' }]}>Add these {preview.length}?</Text>
        {preview.map((i) => { const o = sugg[i]!.options[chosen[i] ?? 0]!; const n = groups.find((g) => g.i === i)?.items.length ?? 0;
          return <Small key={i}>{actionWords(o, n)}{o.needs_record ? ` (${o.booking_number})` : ''}</Small>; })}
        <Wrap style={{ marginTop: space.sm }}><Button label="Confirm" onPress={() => void addAll(preview)} testID="op-all-confirm" /><Button label="Cancel" variant="ghost" onPress={() => setPreview(null)} /></Wrap>
      </Card> : null}
      {status === 'ready' ? groups.map((g) => {
        const s = sugg[g.i];
        const opts = s?.options ?? [];
        const o = opts[chosen[g.i] ?? 0];
        const r = row(g.i);
        const done = r.state === 'sent';
        const needsCheck = !!s?.check && chosen[g.i] === undefined && !r.checked;
        const where = g.items.find((x) => x.gps)?.gps;
        return (
          <Appear key={g.i}><Card testID="op-group" style={{ marginBottom: space.md }}>
            <Text style={[type.body, { fontWeight: '700' }]}>{fmt(g.mid ?? g.from)}{s?.check && !done ? '  Check' : ''}</Text>
            <Small>{g.items.length} photo{g.items.length === 1 ? '' : 's'}{g.weak ? ' · no camera time' : ''}{s?.plate ? ` · plate ${s.plate}${s.plate_matched ? '' : ' (no car with it)'}` : ''}</Small>
            {where ? <Text style={[type.small, { color: color.red }]} onPress={() => void Linking.openURL(`https://www.google.com/maps?q=${where.lat},${where.lng}`)}>Where</Text> : null}
            <Wrap style={{ marginVertical: space.sm }}>
              {g.items.slice(0, 6).map((x) => <Image key={x.id} source={{ uri: x.file.uri }} accessibilityIgnoresInvertColors style={{ width: 64, height: 64, borderRadius: 6, backgroundColor: color.field }} />)}
              {g.items.length > 6 ? <Text style={type.small}>+{g.items.length - 6}</Text> : null}
            </Wrap>
            {o ? (
              <View testID="op-suggest">
                <Text style={type.body}><Text style={{ fontWeight: '700' }}>{word(o.kind)} of {o.booking_number}</Text>{o.plate ? ` ${o.plate}` : ''}</Text>
                <Small>{[o.car, o.renter, `${fmt(o.at)}, ${off(o.minutes_off)}`].filter(Boolean).join(', ')}</Small>
                {flagPills(o).length ? <Small style={{ color: flagPills(o).some((f) => f.warn) ? color.red : undefined }}>{flagPills(o).map((f) => f.text).join(' · ')}</Small> : null}
                {s?.check && !done ? <Small testID="op-check-why">{checkWords(s.check_why)}</Small> : null}
                {opts.length > 1 && !done ? <Select label="Not this one?" testID="op-change" value={String(chosen[g.i] ?? 0)} onChange={(v) => { setChosen((c) => ({ ...c, [g.i]: Number(v) })); set(g.i, { here: false }); }}
                  options={opts.map((x, k) => [String(k), `${word(x.kind)} of ${x.booking_number}${x.plate ? `, ${x.plate}` : ''}, ${off(x.minutes_off)}`])} /> : null}
                {!done ? <View>
                  <Field label="Odometer (km)" keyboardType="number-pad" value={r.km} onChangeText={(v) => set(g.i, { km: v.replace(/\D/g, '').slice(0, 7) })} testID="op-km" />
                  <Select label="Fuel" testID="op-fuel" value={r.fuel} onChange={(v) => set(g.i, { fuel: v })} options={FUEL} />
                  <Button label="Read from photos" variant="ghost" onPress={() => void readDash(g.i, o)} testID="op-read" />
                  {p.lead && people.length ? <Select label="Who did it" testID="op-who" value={r.doneBy} onChange={(v) => set(g.i, { doneBy: v })} options={[['', 'Me'], ...people.map((x) => [x.id, x.name] as [string, string])]} /> : null}
                </View> : null}
                {r.msg ? <Small testID="op-msg" style={{ color: r.state === 'refused' ? color.red : undefined }}>{r.msg}</Small> : null}
                {done ? <Small testID="op-group-sent" style={{ color: color.ok }}>Added: uploading below.</Small>
                  : r.state === 'requested' ? null
                  : needsCheck ? <Button label="I checked: this is the right booking" variant="ghost" onPress={() => set(g.i, { checked: true })} testID="op-checked" />
                  : r.state === 'refused' && o.needs_record && isReturnDoubt(r.msg ?? '') ? <View>
                      <Check label={RETURN_SURE} on={!!r.here} onChange={(v) => set(g.i, { here: v })} testID="op-here" />
                      <Button label={actionWords(o, g.items.length)} disabled={!r.here} hint={r.here ? undefined : 'Tick it first'} onPress={() => void run(g.i)} testID="op-here-go" /></View>
                  : r.state === 'refused' && o.needs_record ? <View>
                      <Field label="Override: why it must be recorded" value={r.why ?? ''} onChangeText={(v) => set(g.i, { why: v })} testID="op-why" />
                      <Button label={p.lead ? 'Override and record' : 'Ask an Admin to override'} onPress={() => void override(g.i)} testID="op-override" /></View>
                  : <Button label={actionWords(o, g.items.length)} disabled={r.state === 'working'} onPress={() => void run(g.i)} testID="op-confirm" />}
              </View>
            ) : <Small testID="op-no-match">No check-in or check-out near these photos. Add them under One booking.</Small>}
          </Card></Appear>);
      }) : null}
      <UploadList {...up} />
    </View>
  );
};
