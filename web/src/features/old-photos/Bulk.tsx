'use client';
import { weekdayDateClockTo } from '@/lib/clock';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { toStandardImage } from '@/features/uploads/standard-image';
import { FUEL_EIGHTHS, eighthsToPct } from '@/features/handover/reading';
import { RETURN_SURE, isReturnDoubt } from '@/features/handover/skip';
import { opsAct } from '@/server/actions/ops';
import { handoverFieldPeople } from '@/server/actions/self-handover';
import { groupByTime } from './group';
import { pickedMeta, useUploads, type Kind } from './useUploads';
import { UploadList } from './UploadList';
import { actionWords, checkWords, flagPills, readyForAll, type Option, type Suggestion } from './catchup';

// Add old photos, the pile (5185), the handover photo catch-up (REQ-1120): pick every photo at once. They are grouped by the
// time they were taken (and split where the phone's GPS jumps); the plate is read from up to two photos of each group; the
// database matches each group's middle time to a check-in or check-out (6730) with its flags, and says Check when the match is
// unclear. A group's button adds its photos, and records the check-in or check-out first when it never was (the same
// handover_record_now as the booking page; a refusal offers the Override). The odometer and fuel are typed or read from the
// group's last photos; a lead tags who did the handover. Add all does every clear group after a preview.
interface Pick { id: string; file: File; at: string | null; weak: boolean; gps: { lat: number; lng: number } | null; url: string }
type Status = 'reading' | 'ready';
interface Row { km: string; fuel: string; doneBy: string; checked: boolean; state?: 'working' | 'sent' | 'refused' | 'requested'; msg?: string; why?: string; /** REQ-1546: the car is here and the time is right */ here?: boolean }

const fmt = (iso: string | null) => (iso ? weekdayDateClockTo(iso) : 'No time on these photos');
const off = (m: number) => (m < 1 ? 'taken at that time' : m < 90 ? `${m} min apart` : `${Math.round(m / 60)} h apart`);
const word = (k: Kind) => (k === 'pickup' ? 'Check-in' : 'Check-out');
const blank: Row = { km: '', fuel: '', doneBy: '', checked: false };

async function small(file: File, max = 1024): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(await toStandardImage(file));
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } catch { return null; }
}
async function post<T>(url: string, body: unknown): Promise<T | null> {
  try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return (await r.json().catch(() => null)) as T | null; } catch { return null; }
}
const readPlate = async (file: File) => { const image = await small(file); return image ? (await post<{ plate?: string | null }>('/api/old-photos/plate', { image }))?.plate ?? null : null; };

export function Bulk({ gapMinutes, lead = false }: { gapMinutes: number; lead?: boolean }) {
  const [picks, setPicks] = useState<Pick[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [sugg, setSugg] = useState<Record<number, Suggestion>>({});
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [preview, setPreview] = useState<number[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const after = useRef<Record<string, { booking: string; kind: Kind; km: string; fuel: string; doneBy: string }>>({});
  const up = useUploads();
  const groups = useMemo(() => groupByTime(picks, gapMinutes), [picks, gapMinutes]);
  useEffect(() => () => picks.forEach((p) => URL.revokeObjectURL(p.url)), [picks]);
  useEffect(() => { if (lead) void handoverFieldPeople().then(setPeople); }, [lead]);
  const row = (i: number) => rows[i] ?? blank;
  const set = (i: number, r: Partial<Row>) => setRows((x) => ({ ...x, [i]: { ...(x[i] ?? blank), ...r } }));

  // the readings and the tag go on the report once its photos are in (the report exists from the first one)
  useEffect(() => {
    for (const [k, a] of Object.entries(after.current)) {
      const mine = up.items.filter((u) => u.booking === a.booking && u.kind === a.kind);
      if (!mine.length || mine.some((u) => u.state !== 'done' && u.state !== 'failed') || !mine.some((u) => u.state === 'done')) continue;
      delete after.current[k];
      void opsAct('catchup_report_set', { booking: a.booking, kind: a.kind, odometer_km: a.km || null, fuel_pct: a.fuel === '' ? null : eighthsToPct(Number(a.fuel)), done_by: a.doneBy || null });
    }
  }, [up.items]);

  async function choose(files: FileList | null) {
    if (!files?.length) return;
    setErr(null); setStatus('reading'); setSugg({}); setChosen({}); setRows({}); setPreview(null);
    const next = await Promise.all(Array.from(files).map(async (file) => ({ id: crypto.randomUUID(), file, ...(await pickedMeta(file)), url: URL.createObjectURL(file) })));
    setPicks(next);
    const gs = groupByTime(next, gapMinutes);
    const plates = await Promise.all(gs.map(async (g) => {
      for (const p of [g.items[0], g.items[Math.floor(g.items.length / 2)]].filter((x, i, a) => x && a.indexOf(x) === i)) {
        const plate = await readPlate(p!.file);
        if (plate) return plate;
      }
      return null;
    }));
    const j = await post<{ ok?: boolean; message?: string; groups?: Suggestion[] }>('/api/old-photos/suggest',
      { groups: gs.map((g, i) => ({ i: g.i, from: g.from, to: g.to, mid: g.mid, weak: g.weak, plate: plates[i] })) });
    if (j?.ok) setSugg(Object.fromEntries((j.groups ?? []).map((s) => [s.i, s])));
    else setErr(j?.message ?? 'The matches did not load. Try again.');
    setStatus('ready');
  }

  // the odometer and fuel from the group's last photos (the dashboard is usually shot last); a typed value always wins
  async function readDash(i: number, o: Option) {
    const g = groups.find((x) => x.i === i);
    if (!g) return;
    set(i, { state: 'working', msg: 'Reading the dashboard' });
    for (const p of g.items.slice(-3).reverse()) {
      const image = await small(p.file, 1600);
      const r = image ? await post<{ ok?: boolean; odometer_km?: number; fuel_eighths?: number }>('/api/handover/dash-read', { booking: o.booking_id, image }) : null;
      if (r?.ok && typeof r.odometer_km === 'number') {
        setRows((x) => { const c = x[i] ?? blank; return { ...x, [i]: { ...c, km: c.km || String(r.odometer_km), fuel: c.fuel || String(r.fuel_eighths ?? ''), state: undefined, msg: 'Read from the photo: check it.' } }; });
        return;
      }
    }
    set(i, { state: undefined, msg: 'No dashboard found in the last photos. Type the odometer and pick the fuel.' });
  }

  function queue(i: number, o: Option) {
    const g = groups.find((x) => x.i === i)!;
    const r = row(i);
    up.add(g.items.map((p) => ({ file: p.file, at: p.at })), o.booking_id, o.kind);
    if (!o.needs_record && (r.km || r.fuel || r.doneBy)) after.current[`${o.booking_id}:${o.kind}`] = { booking: o.booking_id, kind: o.kind, km: r.km, fuel: r.fuel, doneBy: r.doneBy };
    if (o.needs_record && r.doneBy) after.current[`${o.booking_id}:${o.kind}`] = { booking: o.booking_id, kind: o.kind, km: '', fuel: '', doneBy: r.doneBy };
    set(i, { state: 'sent', msg: undefined });
  }

  async function run(i: number): Promise<boolean> {
    const g = groups.find((x) => x.i === i);
    const o = sugg[i]?.options[chosen[i] ?? 0];
    if (!g || !o) return false;
    const r = row(i);
    if (o.needs_record) {
      set(i, { state: 'working', msg: undefined });
      const res = await opsAct('handover_record_now', { booking: o.booking_id, kind: o.kind, at: g.mid, odometer_km: r.km || null,
        fuel_pct: r.fuel === '' ? null : eighthsToPct(Number(r.fuel)), reason: 'Recorded from the photos taken then (catch-up)', ...(r.here ? { return_confirmed: true } : {}) });
      if (!res.ok) { set(i, { state: 'refused', msg: res.message }); return false; }
    }
    queue(i, o);
    return true;
  }

  async function override(i: number) {
    const g = groups.find((x) => x.i === i);
    const o = sugg[i]?.options[chosen[i] ?? 0];
    const r = row(i);
    if (!g || !o || (r.why ?? '').trim().length < 5) { set(i, { msg: 'Say why (at least 5 characters).' }); return; }
    set(i, { state: 'working' });
    const res = await opsAct<{ status?: string }>('handover_override', { booking: o.booking_id, kind: o.kind, at: g.mid, odometer_km: r.km || null,
      fuel_pct: r.fuel === '' ? null : eighthsToPct(Number(r.fuel)), reason: r.why, ...(r.here ? { return_confirmed: true } : {}) });
    if (!res.ok) { set(i, { state: 'refused', msg: res.message }); return; }
    if (res.data?.status === 'requested') { set(i, { state: 'requested', msg: 'Asked an Admin. Add the photos once it is approved.' }); return; }
    queue(i, o);
  }

  async function addAll(list: number[]) {
    setPreview(null);
    for (const i of list) await run(i);
  }

  const sent = Object.fromEntries(Object.entries(rows).filter(([, r]) => r.state === 'sent' || r.state === 'requested'));
  const ready = status === 'ready' ? readyForAll(groups, sugg, chosen, Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.checked])), sent) : [];

  return (
    <div className="op-stack" data-testid="op-bulk">
      <label className="op-drop" data-testid="op-bulk-pick">
        <input type="file" accept={PHOTO_ACCEPT} multiple disabled={status === 'reading'} onChange={(e) => { void choose(e.target.files); e.target.value = ''; }} data-testid="op-bulk-input" />
        <b>{status === 'reading' ? 'Sorting your photos' : picks.length ? 'Choose another pile' : 'Choose all the photos'}</b>
        <span>Every check-in and check-out photo, in one go. Each session is matched to its booking.</span>
      </label>
      {status === 'reading' && <p className="op-note" aria-live="polite" data-testid="op-bulk-reading">Reading the times and the plates of {picks.length || 'your'} photos.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      {lead && ready.length > 1 && !preview && <button type="button" className="btn btn--primary" onClick={() => setPreview(ready)} data-testid="op-all">Add all {ready.length} matched sessions</button>}
      {preview && <section className="op-group" data-testid="op-preview">
        <p className="op-group__when">Add these {preview.length}?</p>
        <ul className="op-preview">{preview.map((i) => { const o = sugg[i]!.options[chosen[i] ?? 0]!; const n = groups.find((g) => g.i === i)?.items.length ?? 0;
          return <li key={i}>{actionWords(o, n)}{o.needs_record ? ` (${o.booking_number})` : ''}</li>; })}</ul>
        <div className="op-actions"><button type="button" className="btn btn--primary" onClick={() => void addAll(preview)} data-testid="op-all-confirm">Confirm</button>
          <button type="button" className="btn btn--ghost" onClick={() => setPreview(null)}>Cancel</button></div>
      </section>}
      {status === 'ready' && groups.length > 0 && <ol className="op-groups" data-testid="op-groups">
        {groups.map((g) => {
          const s = sugg[g.i];
          const opts = s?.options ?? [];
          const o = opts[chosen[g.i] ?? 0];
          const r = row(g.i);
          const done = r.state === 'sent';
          const needsCheck = !!s?.check && chosen[g.i] === undefined && !r.checked;
          const p = g.items.find((x) => x.gps)?.gps;
          return (
            <li key={g.i} className={`op-group${done ? ' is-sent' : ''}`} data-testid="op-group">
              <div className="op-group__head">
                <p className="op-group__when">{fmt(g.mid ?? g.from)}{s?.check && !done ? <span className="op-flag is-warn" data-testid="op-check"> Check</span> : null}</p>
                <p className="op-group__n">{g.items.length} photo{g.items.length === 1 ? '' : 's'}{g.weak ? ' · file date' : ''}{s?.plate ? <> · plate <span className="op-plate op-plate--sm">{s.plate}</span>{s.plate_matched ? '' : ' (no car with it)'}</> : ''}
                  {p ? <> · <a className="link" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">where</a></> : null}</p>
              </div>
              <ul className="op-thumbs" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the phone's own photo */}
                {g.items.slice(0, 6).map((x) => <li key={x.id}><img src={x.url} alt="" width={64} height={64} decoding="async" /></li>)}
                {g.items.length > 6 && <li className="op-thumbs__more">+{g.items.length - 6}</li>}
              </ul>
              {o ? <div className="op-suggest" data-testid="op-suggest">
                <p><b>{word(o.kind)} of {o.booking_number}</b>{o.plate ? <> <span className="op-plate op-plate--sm">{o.plate}</span></> : null}</p>
                <p className="op-sub">{[o.car, o.renter, `${fmt(o.at)}, ${off(o.minutes_off)}`].filter(Boolean).join(', ')}</p>
                {flagPills(o).length > 0 && <p className="op-flags">{flagPills(o).map((f) => <span key={f.text} className={`op-flag${f.warn ? ' is-warn' : ''}`}>{f.text}</span>)}</p>}
                {s?.check && !done && <p className="op-sub" data-testid="op-check-why">{checkWords(s.check_why)}</p>}
                {opts.length > 1 && !done && <label className="op-change">
                  <span>Not this one?</span>
                  <select className="select" value={chosen[g.i] ?? 0} onChange={(e) => { setChosen((c) => ({ ...c, [g.i]: Number(e.target.value) })); set(g.i, { here: false }); }} data-testid="op-change">
                    {opts.map((x, k) => <option key={`${x.booking_id}-${x.kind}`} value={k}>{word(x.kind)} of {x.booking_number}{x.plate ? `, ${x.plate}` : ''}, {off(x.minutes_off)}</option>)}
                  </select>
                </label>}
                {!done && <div className="op-reading">
                  <label><span>Odometer (km)</span><input className="input" inputMode="numeric" value={r.km} onChange={(e) => set(g.i, { km: e.target.value.replace(/\D/g, '').slice(0, 7) })} data-testid="op-km" /></label>
                  <label><span>Fuel</span><select className="select" value={r.fuel} onChange={(e) => set(g.i, { fuel: e.target.value })} data-testid="op-fuel">
                    <option value="">Not known</option>{FUEL_EIGHTHS.map(([w, pct]) => <option key={w} value={String(Math.round(pct / 12.5))}>{w}</option>)}</select></label>
                  <button type="button" className="btn btn--ghost btn--sm" disabled={r.state === 'working'} onClick={() => void readDash(g.i, o)} data-testid="op-read">Read from photos</button>
                  {lead && people.length > 0 && <label><span>Who did it</span><select className="select" value={r.doneBy} onChange={(e) => set(g.i, { doneBy: e.target.value })} data-testid="op-who">
                    <option value="">Me</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
                </div>}
                {r.msg && <p className={r.state === 'refused' ? 'alert alert--error' : 'op-note'} role={r.state === 'refused' ? 'alert' : undefined} data-testid="op-msg"><span>{r.msg}</span></p>}
                {done ? <p className="op-ok" data-testid="op-group-sent">Added: uploading below.</p>
                  : r.state === 'requested' ? null
                  : needsCheck ? <label className="op-change"><span><input type="checkbox" checked={r.checked} onChange={(e) => set(g.i, { checked: e.target.checked })} data-testid="op-checked" /> I checked: this is the right booking</span></label>
                  : r.state === 'refused' && o.needs_record && isReturnDoubt(r.msg ?? '') ? <div className="op-reading">
                      <label className="check op-wide"><input type="checkbox" checked={!!r.here} onChange={(e) => set(g.i, { here: e.target.checked })} data-testid="op-here" /> <span>{RETURN_SURE}</span></label>
                      <button type="button" className="btn btn--primary" disabled={!r.here} title={r.here ? undefined : 'Tick it first'} onClick={() => void run(g.i)} data-testid="op-here-go">{actionWords(o, g.items.length)}</button></div>
                  : r.state === 'refused' && o.needs_record ? <div className="op-reading">
                      <label className="op-wide"><span>Override: why it must be recorded</span><input className="input" value={r.why ?? ''} onChange={(e) => set(g.i, { why: e.target.value })} data-testid="op-why" /></label>
                      <button type="button" className="btn btn--primary" onClick={() => void override(g.i)} data-testid="op-override">{lead ? 'Override and record' : 'Ask an Admin to override'}</button></div>
                  : <button type="button" className="btn btn--primary btn--block" disabled={r.state === 'working'} onClick={() => void run(g.i)} data-testid="op-confirm">{actionWords(o, g.items.length)}</button>}
              </div> : <p className="op-note" data-testid="op-no-match">No check-in or check-out near these photos. Add them under One booking.</p>}
            </li>);
        })}
      </ol>}
      <UploadList {...up} />
    </div>
  );
}
