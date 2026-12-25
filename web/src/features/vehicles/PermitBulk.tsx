'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { filePermit } from '@/server/actions/ops-uploads';
import { staffDo } from '@/server/actions/staff-tools';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { PERMIT_OUTCOME, permitOutcome, type PermitOutcome, type PermitRead } from './permit-read';
import { WhyDisabled } from '@/components/WhyDisabled';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// Registrations in bulk (migration 5144, REQ-1345): drop or choose many permit photos or PDFs at once; each is read for its VIN and plate
// (the permit reader of 0290), stored, and filed on its car by the database (by the exact VIN; a plate match waits for a person); the owner
// sees it in their portal. Each file says what happened to it; one that matched no car waits below for a pick, or is set aside with the reason.
export type Waiting = { id: string; file_name: string | null; vin: string | null; plate: string | null; note: string | null; suggested_vehicle_id?: string | null; document_id: string | null; created_at: string };
export type Filed = { id: string; file_name: string | null; vin: string | null; plate: string | null; vehicle_name: string | null; matched_by: string | null; note: string | null; document_id: string | null; filed_at: string };
export type PermitCar = { id: string; name: string; plate: string | null; vin: string | null; owner_name: string | null };
type State = 'working' | PermitOutcome | 'failed';
type Row = { key: string; name: string; state: State; text: string };
const STATES: Record<State, [string, string]> = { working: ['Working', 'adm-b--light'], matched: [PERMIT_OUTCOME.matched, 'adm-b--dark'], pick: [PERMIT_OUTCOME.pick, 'adm-b--amber'],
  unread: [PERMIT_OUTCOME.unread, 'adm-b--amber'], on_file: [PERMIT_OUTCOME.on_file, 'adm-b--light'], failed: ['Not uploaded', 'adm-b--red'] };
/** The files of one drop: more wait for the next one, so a phone or an old laptop is not held for an hour. */
const MOST = 100;
const HOW: Record<string, string> = { vin: 'by its VIN', plate: 'by its plate', hand: 'picked by hand' };

/** REQ-1186 (7280): the cars with no registration (ownership permit) on file yet: the bulk upload is where they are all done. */
export type MissingCar = { id: string; name: string; plate: string | null; vin: string | null };
export function PermitBulk({ waiting, filed, cars, base, missing = [] }: { waiting: Waiting[]; filed: Filed[]; cars: PermitCar[]; base: '/admin' | '/staff'; missing?: MissingCar[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [left, setLeft] = useState(0);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const put = (key: string, r: Partial<Row>) => setRows((x) => x.map((y) => (y.key === key ? { ...y, ...r } : y)));

  async function run(files: FileList | null) {
    if (!files?.length || busy) return;
    setBusy(true);
    setLeft(Math.max(0, files.length - MOST));
    const list = Array.from(files).slice(0, MOST).map((f) => ({ f, key: crypto.randomUUID() }));
    setRows((x) => [...list.map(({ f, key }) => ({ key, name: f.name, state: 'working' as const, text: 'Reading the VIN and plate' })), ...x]);
    const { toStandardImage } = await import('@/features/uploads/standard-image');
    const { imageJpeg } = await import('@/features/tolls/pdf');
    for (const { f, key } of list) {
      let read: PermitRead | null = null; let upload: Blob = f;
      try {
        const std = await toStandardImage(f);
        // a PDF, JPEG or PNG is kept as it came; any other photo (HEIC, WEBP) as its standard JPEG
        if (!/^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type) && !/\.(pdf|jpe?g|png)$/i.test(f.name)) upload = std;
        const img = await imageJpeg(std, 1600);
        const res = await fetch('/api/permit/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: img.dataUrl }) });
        const j = (await res.json().catch(() => null)) as { ok: boolean; read?: PermitRead } | null;
        if (j?.ok && j.read) read = j.read;
      } catch { /* not readable: filed for a pick */ }
      put(key, { text: read?.vin || read?.plate ? `Read ${[read.vin && `VIN ${read.vin}`, read.plate && `plate ${read.plate}`].filter(Boolean).join(', ')}: filing` : 'No VIN or plate read: filing it for a pick' });
      const fd = new FormData();
      fd.set('file', upload instanceof File ? upload : new File([upload], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }));
      if (read?.vin) fd.set('vin', read.vin);
      if (read?.plate) fd.set('plate', read.plate);
      fd.set('read', JSON.stringify(read ? { vin: read.vin, plate: read.plate, year: read.year, make: read.make, model: read.model, confidence: read.confidence, problems: read.problems } : {}));
      const r = await filePermit(fd).catch(() => ({ ok: false as const, message: 'The connection dropped. Add this file again.' }));
      put(key, r.ok ? permitOutcome(r.data, !!(read?.vin || read?.plate)) : { state: 'failed', text: r.message });
    }
    setBusy(false);
    router.refresh();
  }

  const act = (id: string, what: 'permit_assign' | 'permit_discard') => start(async () => {
    const r = await staffDo(what, what === 'permit_assign' ? { upload: id, vehicle_id: pick[id] ?? waiting.find((w) => w.id === id)?.suggested_vehicle_id ?? '' } : { upload: id, reason: why[id] ?? '' }, [`${base}/ownership-documents`]);
    setErr((x) => ({ ...x, [id]: r.ok ? '' : r.message }));
    if (r.ok) router.refresh();
  });

  return (
    <div className="stack" data-testid="permit-bulk">
      <section className="pt-card adm-card stack" aria-labelledby="pb-h">
        <div className="pt-card__head"><h2 className="d4" id="pb-h">Upload registrations</h2></div>
        <div className={`lc__drop${over ? ' is-over' : ''}`} data-testid="permit-drop"
          onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void run(e.dataTransfer.files); }}>
          <label className="btn btn--primary" data-testid="permit-pick-label">{busy ? 'Working' : 'Choose the files'}
            <input className="vh" type="file" accept={PHOTO_ACCEPT} multiple disabled={busy} data-testid="permit-files" onChange={(e) => { void run(e.target.files); e.target.value = ''; }} /></label>
          <span className="small muted">Or drop them here: up to {MOST} photos or PDFs, one car in each.</span>
        </div>
        {missing.length > 0 && <details className="pt-more" data-testid="permit-missing"><summary>{missing.length === 1 ? '1 car has no registration on file' : `${missing.length} cars have no registration on file`}</summary>
          <CarBar rows={missing} /><ul className="pt-more__body small">{<CarItems rows={missing}>{(m) => <li key={m.id}>{m.name}{m.plate ? ` · ${m.plate}` : ''}</li>}</CarItems>}</ul></details>}
        {left > 0 && <p className="small" role="status" data-testid="permit-left">Only the first {MOST} files were taken. Add the other {left} after these.</p>}
        {rows.length > 0 && <>
          <p className="small" role="status" data-testid="permit-summary">{(['working', 'matched', 'pick', 'unread', 'on_file', 'failed'] as State[]).map((k) => [k, rows.filter((r) => r.state === k).length] as const).filter(([, n]) => n > 0)
            .map(([k, n]) => `${n} ${STATES[k][0].toLowerCase()}`).join(' · ')}</p>
          <ol className="pb-rows" data-testid="permit-rows">{rows.map((r) => (
            <li key={r.key} data-state={r.state}><span className={`adm-b ${STATES[r.state][1]}`}>{STATES[r.state][0]}</span> <b className="pb-name">{r.name}</b> <span className="small">{r.text}</span></li>))}</ol></>}
      </section>

      <section className="pt-card adm-card stack" aria-labelledby="pb-w">
        <div className="pt-card__head"><h2 className="d4" id="pb-w">Waiting for a car</h2><span className={`adm-b ${waiting.length ? 'adm-b--amber' : 'adm-b--light'}`}>{waiting.length}</span></div>
        {waiting.length === 0 ? <p className="small muted">Every uploaded registration is on its car.</p> : <ul className="pb-wait" data-testid="permit-waiting">{/* cars: the files being saved now */ waiting.map((w) => (
          <li key={w.id} className="stack" data-testid={`permit-wait-${w.id}`}>
            <p className="small"><b>{w.file_name ?? 'Registration'}</b>{w.vin ? ` · VIN ${w.vin}` : ''}{w.plate ? ` · plate ${w.plate}` : ''}{w.document_id ? <> · <a className="link" href={`${base}/documents/${w.document_id}`} target="_blank" rel="noopener">Open the file</a></> : null}</p>
            {w.note && <p className="small muted">{w.note}</p>}
            <div className="adm-fields">
              <div className="field adm-field"><CarPicker id={`pb-car-${w.id}`} testId="permit-wait-car" value={pick[w.id] ?? w.suggested_vehicle_id ?? ''} onChange={(v) => setPick((x) => ({ ...x, [w.id]: v }))} cars={cars.map((c) => ({ id: c.id, label: [c.name, c.plate, c.owner_name].filter(Boolean).join(', ') }))} /></div>
              <div className="field adm-field"><label className="label" htmlFor={`pb-why-${w.id}`}>Or set it aside: why</label>
                <input className="input" id={`pb-why-${w.id}`} value={why[w.id] ?? ''} onChange={(e) => setWhy((x) => ({ ...x, [w.id]: e.target.value }))} /></div>
            </div>
            <div className="row">
              <button className="btn btn--primary btn--sm" type="button" disabled={pending || !(pick[w.id] ?? w.suggested_vehicle_id)} onClick={() => act(w.id, 'permit_assign')} aria-describedby={`why-pb-${w.id}`} data-testid="permit-wait-file">File it on this car</button>
              <WhyDisabled id={`why-pb-${w.id}`} why={!(pick[w.id] ?? w.suggested_vehicle_id) ? 'Choose the car first' : null} />
              <button className="btn btn--ghost btn--sm" type="button" disabled={pending || !(why[w.id] ?? '').trim()} onClick={() => act(w.id, 'permit_discard')} aria-describedby={`why-pbx-${w.id}`}>Set aside</button>
              <WhyDisabled id={`why-pbx-${w.id}`} why={!(why[w.id] ?? '').trim() ? 'Say why first' : null} />
            </div>
            {err[w.id] && <p className="small adm-err" role="alert">{err[w.id]}</p>}
          </li>))}</ul>}
      </section>

      <section className="pt-card adm-card stack" aria-labelledby="pb-f">
        <div className="pt-card__head"><h2 className="d4" id="pb-f">Filed lately</h2></div>
        {filed.length === 0 ? <p className="small muted">The registrations you file show here with their car.</p> : <><CarBar rows={filed} /><ul className="pb-rows" data-testid="permit-filed">{<CarItems rows={filed}>{(x) => (
          <li key={x.id} data-state="filed"><b className="pb-name">{x.vehicle_name}</b> <span className="small">{[x.file_name, x.matched_by ? HOW[x.matched_by] : null].filter(Boolean).join(', ')}{x.note ? `. ${x.note}` : ''}</span>
            {x.document_id && <> <a className="link small" href={`${base}/documents/${x.document_id}`} target="_blank" rel="noopener">Open</a></>}</li>)}</CarItems>}</ul></>}
      </section>
    </div>
  );
}
