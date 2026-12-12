'use client';
import { useState, useTransition } from 'react';
import { setVehicleTires } from '@/server/actions/self-handover';

// 6415: the tire size and season of a car (Abbas, Dec 11: "log all of the tire sizes for each of the cars ... see if they're
// winter tires or summer tires"). Admin and Fleet; the same two facts are asked when a car is added for an owner.
export const SEASONS: Array<[string, string]> = [['summer', 'Summer'], ['winter', 'Winter'], ['all_season', 'All-season'], ['all_weather', 'All-weather (snowflake)']];
export function TiresForm({ vehicleId, size, season }: { vehicleId: string; size: string | null; season: string | null }) {
  const [s, setS] = useState(size ?? '');
  const [t, setT] = useState(season ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="stack" data-testid="vehicle-tires-form" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await setVehicleTires({ vehicle_id: vehicleId, tire_size: s, tire_season: t });
      setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
    }); }}>
      <div className="field"><label className="label" htmlFor="tire-size">Tire size</label>
        <input className="input" id="tire-size" value={s} onChange={(e) => setS(e.target.value)} placeholder="225/45R17" data-testid="tire-size" /></div>
      <div className="field"><label className="label" htmlFor="tire-season">On the car now</label>
        <select className="select" id="tire-season" value={t} onChange={(e) => setT(e.target.value)} data-testid="tire-season"><option value="">Not recorded</option>{SEASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={pending} data-testid="tire-save">{pending ? 'Saving' : 'Save the tires'}</button>
    </form>
  );
}
