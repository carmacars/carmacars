'use client';
import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import './onboarding.css';
import { vinListCreate, vinListPreview, type VinListResult, type VinRow } from '@/server/actions/onboarding';
import { parseVinList, VIN_LIST_MAX } from './vin-list';

import { WhyDisabled } from '@/components/WhyDisabled';
import { VinScan } from '@/features/vin/VinScan';
import { LEASED_NOT_ADVISED, TIRE_SEASONS, tireSizeProblem } from '@/features/owner/apply-schema';
// Add cars from a list of VINs (r34, 0824): paste them or upload a CSV or text file; Preview decodes each VIN (year, make
// and model) and checks it; the table shows what will be made and what will not, and why; Add makes every good car in
// one step. Each car then waits for the terms to be approved, like any new car. The owner portal (Cars > Add cars) and
// the owner page of staff and Admin.
const TITLE: Array<[string, string]> = [['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']];

const TIER: Array<[string, string]> = [['', 'Tier'], ['regular', 'Regular'], ['troubled', 'Troubled']];

/** fleet (r50, 3800): a fleet supplier's list: each car with its tier (set once) and plate, registered to the corporation. */
export function VinList({ ownerId, viewer, refresh, done, fleet = false }: { ownerId: string; viewer: 'owner' | 'staff' | 'admin'; refresh: string[]; done?: string; fleet?: boolean }) {
  const id = useId().replace(/:/g, '');
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState('');
  const [extra, setExtra] = useState(0);
  const [rows, setRows] = useState<VinRow[] | null>(null);
  const [made, setMade] = useState<VinListResult | null>(null);
  const [err, setErr] = useState('');
  const good = (rows ?? []).filter((r) => r.ok);
  const lenderMissing = !fleet && good.some((r) => r.title_status && r.title_status !== 'owned_outright' && !(r.finance_party_name ?? '').trim());
  // REQ-141: the plate is optional here (added once the car is registered); the tier is set now
  const fleetMissing = fleet && good.some((r) => !r.lease_tier);
  // REQ-551 (Dec 2): the odometer and the next oil change of each car
  const kmMissing = good.some((r) => !(Number(r.odometer_km) >= 1) || !(Number(r.next_oil_change_km) >= 1));
  // REQ-892 (7151): the tires are optional; a size typed must read as one
  const tireBad = good.some((r) => tireSizeProblem(r.tire_size) !== null);
  const preview = () => {
    const { vins, extra: x } = parseVinList(text);
    setExtra(x); setMade(null); setErr('');
    if (!vins.length) { setErr('No VIN found. Paste one VIN a line, or upload a CSV with a VIN column.'); setRows(null); return; }
    start(async () => {
      const r = await vinListPreview(ownerId, vins);
      if (r.ok) setRows(r.data.rows.map((x) => ({ ...x, title_status: x.title_status ?? 'owned_outright' }))); else { setErr(r.message); setRows(null); }
    });
  };
  const create = () => start(async () => {
    const r = await vinListCreate(ownerId, good.map((x) => ({ ...(fleet ? { vin: x.vin, lease_tier: x.lease_tier, plate: x.plate } : { vin: x.vin, title_status: x.title_status, finance_party_name: x.finance_party_name }), odometer_km: x.odometer_km, next_oil_change_km: x.next_oil_change_km, tire_size: x.tire_size, tire_season: x.tire_season })), refresh);
    if (r.ok) { setMade(r.data); setRows(r.data.rows); router.refresh(); } else setErr(r.message);
  });
  const set = (vin: string, k: 'title_status' | 'finance_party_name' | 'lease_tier' | 'plate' | 'odometer_km' | 'next_oil_change_km' | 'tire_size' | 'tire_season', v: string) => setRows((rs) => (rs ?? []).map((x) => (x.vin === vin ? { ...x, [k]: v } : x)));
  return (
    <section className="pt-card stack" aria-labelledby={`${id}-h`} data-testid="vin-list">
      <h2 className="d4" id={`${id}-h`}>Add cars from a list of VINs</h2>
      <p /* density-allow: form hint for an input */ className="small muted">Paste the VINs (one a line, or separated by commas), or upload a CSV or text file. Up to {VIN_LIST_MAX} at a time. We read the year, make and model from each VIN; a typo, a car already with us or one listed twice is shown and not added.{fleet ? ' Give each car its tier (it is set once and does not change) and its plate. Each car goes on Schedule A of the lease; a car not yet registered to the corporation is added one at a time.' : ''}</p>
      <div className="field"><label className="label" htmlFor={`${id}-t`}>VINs</label>
        <textarea className="input ob-textarea" id={`${id}-t`} value={text} onChange={(e) => { setText(e.target.value); setRows(null); setMade(null); }} placeholder={'1HGCM82633A004352\n2T1BURHE0JC000000'} data-testid="vin-list-text" /></div>
      {/* REQ-194: scan a VIN with the camera or read one from a photo: it is added as a new line */}
      <div className="field"><span className="label">Or scan a VIN</span><VinScan prefix={`${id}-scan`} compact onVin={(vin) => { setText((t) => (t.split(/[\s,;]+/).includes(vin) ? t : `${t.trim() ? `${t.replace(/\s+$/, '')}\n` : ''}${vin}`)); setRows(null); setMade(null); }} /></div>
      <div className="field"><label className="label" htmlFor={`${id}-f`}>Or a file (CSV or text)</label>
        <input className="input" id={`${id}-f`} type="file" accept=".csv,.txt,text/csv,text/plain" data-testid="vin-list-file"
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > 512_000) { setErr('The file must be under 500 KB.'); return; } setText(await f.text()); setRows(null); setMade(null); }} /></div>
      <div className="row" style={{ gap: 'var(--s-2)' }}><><button type="button" className="btn btn--ghost btn--sm" disabled={pending || !text.trim()} onClick={preview} data-testid="vin-list-preview" aria-describedby="why-vinlist-48">{pending && !rows ? 'Reading the VINs' : 'Preview'}</button><WhyDisabled id="why-vinlist-48" why={((!text.trim())) ? 'Paste or scan a VIN first' : null} /></></div>
      {extra > 0 && <p className="small" role="status">Only the first {VIN_LIST_MAX} are read; {extra} more were left for the next list.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      {rows && (
        <div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label="The VINs read">
          <table className="adm-table adm-table--dense adm-table--cards ob-vins" role="table" data-testid="vin-list-table">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">VIN</th><th role="columnheader" scope="col">Car</th><th role="columnheader" scope="col">{fleet ? 'Tier and plate' : 'It is'}</th><th role="columnheader" scope="col">Kilometres</th><th role="columnheader" scope="col">Tires</th><th role="columnheader" scope="col">Result</th></tr></thead>
            <tbody role="rowgroup">{/* cars: one owner's cars */ rows.map((r, i) => (
              <tr key={`${r.vin}-${i}`} role="row" data-testid="vin-list-row" data-ok={r.ok ? 'yes' : 'no'}>
                <th role="rowheader" scope="row"><code>{r.vin}</code></th>
                <td role="cell" data-label="Car">{r.year ? `${r.year} ${r.make ?? ''} ${r.model ?? ''}${r.trim ? ` ${r.trim}` : ''}` : <span className="muted">Not read</span>}</td>
                <td role="cell" data-label={fleet ? 'Tier and plate' : 'It is'}>{fleet ? (r.ok && !made ? <span className="stack">
                  <label className="vh" htmlFor={`${id}-t-${i}`}>Tier: {r.vin}</label>
                  <select className="select select--sm" id={`${id}-t-${i}`} value={r.lease_tier ?? ''} onChange={(e) => set(r.vin, 'lease_tier', e.target.value)} data-testid="vin-list-tier">{TIER.map(([k, l]) => <option key={k} value={k} disabled={!k}>{l}</option>)}</select>
                  <label className="vh" htmlFor={`${id}-p-${i}`}>Plate: {r.vin}</label>
                  <input className="input input--sm" id={`${id}-p-${i}`} placeholder="Plate (optional)" autoCapitalize="characters" value={r.plate ?? ''} onChange={(e) => set(r.vin, 'plate', e.target.value.toUpperCase())} data-testid="vin-list-plate" />
                </span> : <span className="small">{[r.lease_tier ? TIER.find(([k]) => k === r.lease_tier)?.[1] : null, r.plate].filter(Boolean).join(', ')}</span>)
                : r.ok && !made ? <span className="stack">
                  <label className="vh" htmlFor={`${id}-s-${i}`}>Owned, financed or leased: {r.vin}</label>
                  <select className="select select--sm" id={`${id}-s-${i}`} value={r.title_status ?? 'owned_outright'} onChange={(e) => set(r.vin, 'title_status', e.target.value)}>{TITLE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  {r.title_status && r.title_status !== 'owned_outright' && <><label className="vh" htmlFor={`${id}-l-${i}`}>{r.title_status === 'leased' ? 'Lease company' : 'Lender'}: {r.vin}</label>
                    <input className="input input--sm" id={`${id}-l-${i}`} placeholder={r.title_status === 'leased' ? 'Lease company' : 'Lender'} value={r.finance_party_name ?? ''} onChange={(e) => set(r.vin, 'finance_party_name', e.target.value)} /></>}
                  {r.title_status === 'leased' && <span className="small ob-bad" title={LEASED_NOT_ADVISED} data-testid="vinlist-leased-warning">Leased: not advised. Needs the lease company&apos;s written permission.</span>}
                </span> : <span className="small">{TITLE.find(([k]) => k === r.title_status)?.[1] ?? ''}</span>}</td>
                <td role="cell" data-label="Kilometres">{r.ok && !made ? <span className="stack">
                  <label className="vh" htmlFor={`${id}-o-${i}`}>Odometer (km): {r.vin}</label>
                  <input className="input input--sm" id={`${id}-o-${i}`} inputMode="numeric" placeholder="Odometer (km)" value={r.odometer_km ?? ''} onChange={(e) => set(r.vin, 'odometer_km', e.target.value.replace(/[^\d]/g, ''))} data-testid="vin-list-odometer" />
                  <label className="vh" htmlFor={`${id}-n-${i}`}>Next oil change due (km): {r.vin}</label>
                  <input className="input input--sm" id={`${id}-n-${i}`} inputMode="numeric" placeholder="Next oil change (km)" value={r.next_oil_change_km ?? ''} onChange={(e) => set(r.vin, 'next_oil_change_km', e.target.value.replace(/[^\d]/g, ''))} data-testid="vin-list-next-oil" />
                </span> : <span className="small">{r.odometer_km ? `${Number(r.odometer_km).toLocaleString('en-CA')} km` : ''}</span>}</td>
                <td role="cell" data-label="Tires">{r.ok && !made ? <span className="stack">
                  <label className="vh" htmlFor={`${id}-ts-${i}`}>Tire size: {r.vin}</label>
                  <input className="input input--sm" id={`${id}-ts-${i}`} placeholder="Tire size (optional)" autoCapitalize="characters" value={r.tire_size ?? ''} onChange={(e) => set(r.vin, 'tire_size', e.target.value.toUpperCase())} data-testid="vin-list-tire-size" />
                  <label className="vh" htmlFor={`${id}-tt-${i}`}>Tires on the car now: {r.vin}</label>
                  <select className="select select--sm" id={`${id}-tt-${i}`} value={r.tire_season ?? ''} onChange={(e) => set(r.vin, 'tire_season', e.target.value)} data-testid="vin-list-tire-season"><option value="">Tires: not sure</option>{TIRE_SEASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                </span> : <span className="small">{[r.tire_size, TIRE_SEASONS.find(([k]) => k === r.tire_season)?.[1]].filter(Boolean).join(', ')}</span>}</td>
                <td role="cell" data-label="Result" className={r.ok ? undefined : 'ob-bad'}>{r.ok ? (made ? 'Added' : 'Will be added') : r.why}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
      {rows && !made && <div className="row" style={{ gap: 'var(--s-2)', alignItems: 'center', flexWrap: 'wrap' }}>
        <><button type="button" className="btn btn--primary btn--sm" disabled={pending || good.length === 0 || lenderMissing || fleetMissing || kmMissing || tireBad} onClick={create} data-testid="vin-list-create" aria-describedby="why-vinlist-70">
          {pending ? 'Adding' : `Add ${good.length} car${good.length === 1 ? '' : 's'}`}</button><WhyDisabled id="why-vinlist-70" why={((good.length === 0) || lenderMissing || fleetMissing || kmMissing || tireBad) ? (lenderMissing ? 'Enter the lender first' : fleetMissing ? 'Give each car its tier first' : kmMissing ? 'Enter the odometer and next oil change of each car first' : tireBad ? 'Type each tire size as printed on the tire, for example 225/45R17' : 'Add at least one good VIN first') : null} /></>
        <span className="small muted">{rows.length - good.length > 0 ? `${rows.length - good.length} not added (see why above). ` : ''}{lenderMissing ? 'Name the lender or lease company of each financed or leased car.' : ''}{fleetMissing ? 'Give each car its tier. The plate can wait until the car is registered.' : ''}{kmMissing ? ' Enter the odometer and the km of the next oil change of each car (on the oil change sticker on the windshield).' : ''}</span></div>}
      {made && <p className="alert alert--ok" role="status" data-testid="vin-list-done"><span>{made.good} car{made.good === 1 ? '' : 's'} added{made.application_number ? ` (application ${made.application_number})` : ''}. {fleet ? (viewer === 'owner' ? 'Each is on Schedule A of your lease: confirm them with one signature in Sign.' : 'Each is on Schedule A; the supplier confirms them with one signature.') : viewer === 'owner' ? 'We approve the terms of each next; you see every step on its page.' : 'Each waits for the Admin to approve its terms on the application.'}{done ? ` ${done}` : ''}</span></p>}
    </section>
  );
}
