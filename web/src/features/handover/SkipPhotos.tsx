'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { opsAct } from '@/server/actions/ops';
import { RETURN_SURE, SKIP_REASON, isOdometerDoubt, isReturnDoubt, skipPayload, skipProblem } from './skip';

// REQ-558: "Skip the photos" on a check-in or check-out screen. It records the pickup or return now through the 0195
// record-now path (the same gates as the photos path: the deposit, the renter's signature or an Admin's reason); the skip and
// its reason stay on the report, and Fleet gets the task to add the photos and readings.
export function SkipPhotos({ booking, kind, at, km: km0 = '', fuel: fuel0 = '', extra, refresh = [], testId = 'skip-photos' }: {
  booking: string; kind: 'pickup' | 'return'; at?: string; km?: string; fuel?: string; extra?: Record<string, unknown>; refresh?: string[]; testId?: string;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState(SKIP_REASON);
  const [km, setKm] = useState(km0);
  const [fuel, setFuel] = useState(fuel0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // REQ-1300: the reading was refused as too far for the days: a tick keeps it
  const [doubted, setDoubted] = useState(false);
  const [sure, setSure] = useState(false);
  // REQ-1546: the same for a return a day or more from the booked end
  const [timeDoubted, setTimeDoubted] = useState(false);
  // the time it was ticked for: another time is asked about again
  const [hereFor, setHereFor] = useState<string | null>(null);
  const here = hereFor === (at ?? '');
  const send = () => start(async () => {
    const problem = skipProblem(typed, km, fuel);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const r = await opsAct('handover_record_now', skipPayload({ booking, kind, at, typed, km, fuel, extra: { ...extra, ...(sure ? { odometer_confirmed: true } : {}), ...(here ? { return_confirmed: true } : {}) } }), refresh);
    setMsg(r.ok ? { ok: true, text: `${kind === 'pickup' ? 'Checked in' : 'Checked out'} without photos. Fleet has a task to add the photos and readings.` } : { ok: false, text: r.message });
    if (!r.ok && isOdometerDoubt(r.message)) setDoubted(true);
    if (!r.ok && isReturnDoubt(r.message)) setTimeDoubted(true);
    if (r.ok) router.refresh();
  });
  return (
    <details data-testid={testId}><summary className="small link">No photos now: skip them and record this</summary>
      <div className="stack">
        <div className="field"><label className="label" htmlFor={`${testId}-why`}>Why the photos are skipped</label>
          <input className="input" id={`${testId}-why`} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={300} data-testid={`${testId}-why`} /></div>
        <div className="field-row">
          <div className="field"><label className="label" htmlFor={`${testId}-km`}>Odometer (km), if known</label>
            <input className="input" id={`${testId}-km`} inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} /></div>
          <div className="field"><label className="label" htmlFor={`${testId}-fuel`}>Fuel or charge (%), if known</label>
            <input className="input" id={`${testId}-fuel`} inputMode="numeric" value={fuel} onChange={(e) => setFuel(e.target.value)} /></div>
        </div>
        <p className="small muted">The time is the one above. The skip and the reason go on the report, and Fleet gets a task to add the photos later.</p>
        {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
        {timeDoubted && <label className="check"><input type="checkbox" checked={here} onChange={(e) => setHereFor(e.target.checked ? at ?? '' : null)} data-testid={`${testId}-here`} /> <span>{RETURN_SURE}</span></label>}
        {doubted && <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid={`${testId}-sure`} /> <span>I checked the dash: the odometer is right</span></label>}
        <button className="btn btn--ghost btn--sm" type="button" onClick={send} disabled={pending || msg?.ok === true} title={msg?.ok ? 'Recorded' : pending ? 'Wait for the save to finish' : undefined} data-testid={`${testId}-go`}>{pending ? 'Saving' : 'Record without photos'}</button>
      </div>
    </details>
  );
}
