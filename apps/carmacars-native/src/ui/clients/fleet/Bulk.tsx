// Mirrors web/src/features/old-photos/Bulk.tsx: Add old photos, the pile (5185).
import { useMemo, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Notice, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { groupByTime } from './web';
import { Small, Select } from './parts';
import { pickPhotos, useFleetUpload, type Picked } from './upload';
import { UploadList, useUploads, type Kind } from './useUploads';

interface Pick { id: string; file: Picked; at: string | null }
interface Option { booking_id: string; booking_number: string; kind: Kind; at: string; car: string | null; plate: string | null; renter: string | null; minutes_off: number }
interface Suggestion { i: number; plate: string | null; plate_matched: boolean; options: Option[] }

const TZ = 'America/Toronto';
const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : 'No time on these photos');
const off = (m: number) => (m < 1 ? 'taken at that time' : m < 90 ? `${m} min apart` : `${Math.round(m / 60)} h apart`);
const word = (k: Kind) => (k === 'pickup' ? 'Check-in' : 'Check-out');

export const Bulk: ClientComp<{ gapMinutes: number }> = ({ p }) => {
  const send = useFleetUpload();
  const [picks, setPicks] = useState<Pick[]>([]);
  const [status, setStatus] = useState<'reading' | 'ready' | null>(null);
  const [sugg, setSugg] = useState<Record<number, Suggestion>>({});
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [sent, setSent] = useState<Record<number, boolean>>({});
  const [err, setErr] = useState<string | null>(null);
  const up = useUploads();
  const groups = useMemo(() => groupByTime(picks, p.gapMinutes), [picks, p.gapMinutes]);

  const choose = async () => {
    const r = await pickPhotos({ many: true });
    if (!r.ok) { if (r.message) setErr(r.message); return; }
    setErr(null); setStatus('reading'); setSugg({}); setChosen({}); setSent({});
    const next = r.files.map((file, i) => ({ id: `${i}-${file.uri}`, file, at: file.takenAt ? new Date(file.takenAt).toISOString() : null }));
    setPicks(next);
    const gs = groupByTime(next, p.gapMinutes);
    const plates = await Promise.all(gs.map(async (g) => {
      for (const x of [g.items[0], g.items[Math.floor(g.items.length / 2)]].filter((v, i, a) => v && a.indexOf(v) === i)) {
        const res = await send<{ plate?: string | null }>('old_photo_plate', x!.file);
        if (res.ok && res.data.plate) return res.data.plate;
      }
      return null;
    }));
    const res = await send<{ groups?: Suggestion[] }>('old_photo_suggest', next[0]!.file, { groups: JSON.stringify(gs.map((g, i) => ({ i: g.i, from: g.from, to: g.to, plate: plates[i] }))) });
    if (res.ok) setSugg(Object.fromEntries((res.data.groups ?? []).map((s) => [s.i, s]))); else setErr(res.message || 'The suggestions did not load. Try again.');
    setStatus('ready');
  };

  const confirm = (i: number) => {
    const g = groups.find((x) => x.i === i);
    const o = sugg[i]?.options[chosen[i] ?? 0];
    if (!g || !o) return;
    up.add(g.items.map((x) => ({ file: x.file, at: x.at })), o.booking_id, o.kind);
    setSent((s) => ({ ...s, [i]: true }));
  };

  return (
    <View testID="op-bulk">
      <Card testID="op-bulk-pick" onPress={status === 'reading' ? undefined : () => void choose()} label="Choose all the photos" style={{ marginBottom: space.md }}>
        <Text style={[type.body, { fontWeight: '700' }]}>{status === 'reading' ? 'Sorting your photos' : picks.length ? 'Choose another pile' : 'Choose all the photos'}</Text>
        <Small>Every check-in and check-out photo you still have, in one go. We group them by the time they were taken and find the booking of each group.</Small>
      </Card>
      {status === 'reading' ? <Small testID="op-bulk-reading">Reading the times and the plates of {picks.length || 'your'} photos.</Small> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {status === 'ready' ? groups.map((g) => {
        const s = sugg[g.i];
        const opts = s?.options ?? [];
        const o = opts[chosen[g.i] ?? 0];
        return (
          <Appear key={g.i}><Card testID="op-group" style={{ marginBottom: space.md }}>
            <Text style={[type.body, { fontWeight: '700' }]}>{fmt(g.from)}{g.to && g.to !== g.from ? ` to ${new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(g.to))}` : ''}</Text>
            <Small>{g.items.length} photo{g.items.length === 1 ? '' : 's'}{s?.plate ? ` · plate read ${s.plate}${s.plate_matched ? '' : ' (no car with it)'}` : ''}</Small>
            <Wrap style={{ marginVertical: space.sm }}>
              {g.items.slice(0, 6).map((x) => <Image key={x.id} source={{ uri: x.file.uri }} accessibilityIgnoresInvertColors style={{ width: 64, height: 64, borderRadius: 6, backgroundColor: color.field }} />)}
              {g.items.length > 6 ? <Text style={type.small}>+{g.items.length - 6}</Text> : null}
            </Wrap>
            {o ? (
              <View testID="op-suggest">
                <Text style={type.body}><Text style={{ fontWeight: '700' }}>{word(o.kind)} of {o.booking_number}</Text>{o.plate ? ` ${o.plate}` : ''}</Text>
                <Small>{[o.car, o.renter, `${fmt(o.at)}, ${off(o.minutes_off)}`].filter(Boolean).join(', ')}</Small>
                {opts.length > 1 && !sent[g.i] ? <Select label="Not this one?" testID="op-change" value={String(chosen[g.i] ?? 0)} onChange={(v) => setChosen((c) => ({ ...c, [g.i]: Number(v) }))}
                  options={opts.map((x, k) => [String(k), `${word(x.kind)} of ${x.booking_number}${x.plate ? `, ${x.plate}` : ''}, ${off(x.minutes_off)}`])} /> : null}
                {sent[g.i] ? <Small testID="op-group-sent" style={{ color: color.ok }}>Confirmed: uploading below.</Small>
                  : <Button label={`Add ${g.items.length} photo${g.items.length === 1 ? '' : 's'} to ${o.booking_number}`} onPress={() => confirm(g.i)} testID="op-confirm" />}
              </View>
            ) : <Small testID="op-no-match">No check-in or check-out near the time of these photos. Find the booking under One booking and add them there.</Small>}
          </Card></Appear>);
      }) : null}
      <UploadList {...up} />
    </View>
  );
};
