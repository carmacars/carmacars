// Mirrors web/src/features/onboarding/VinList.tsx: add cars from a list of VINs (r34, 0824).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from './act';
import { color, space, type } from '@/theme';
import { Button, Card, Field, H2, Notice } from '@/ui/kit';
import type { ClientComp } from '../types';
import { VIN_LIST_MAX, parseVinList } from './web';
import { Small, Select } from './parts';
import { VinScan } from './VinScan';
import { pickTextFile } from './upload';
import { TIRE_SEASONS, tireSizeProblem } from '@/shared';

interface VinRow { vin: string; ok: boolean; why?: string; year?: number; make?: string; model?: string; trim?: string; title_status?: string; finance_party_name?: string; lease_tier?: string; plate?: string; odometer_km?: string; next_oil_change_km?: string; tire_size?: string; tire_season?: string }
interface VinListResult { rows: VinRow[]; good: number; application_number?: string }
type K = 'title_status' | 'finance_party_name' | 'lease_tier' | 'plate' | 'odometer_km' | 'next_oil_change_km' | 'tire_size' | 'tire_season';
const TITLE: Array<[string, string]> = [['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']];
const TIER: Array<[string, string]> = [['regular', 'Regular'], ['troubled', 'Troubled']];
const LEASED_WARNING = 'Leased: not advised. Needs the lease company\'s written permission.';
type R = { ok: boolean; message?: string; data?: VinListResult };

export const VinList: ClientComp<{ ownerId: string; viewer: 'owner' | 'staff' | 'admin'; refresh: string[]; done?: string; fleet?: boolean }> = ({ p, ctx }) => {
  const { ownerId, viewer, refresh, done, fleet = false } = p;
  const act = useAct();
  const [pending, setPending] = useState(false);
  const [text, setText] = useState('');
  const [extra, setExtra] = useState(0);
  const [rows, setRows] = useState<VinRow[] | null>(null);
  const [made, setMade] = useState<VinListResult | null>(null);
  const [err, setErr] = useState('');
  const good = (rows ?? []).filter((r) => r.ok);
  const lenderMissing = !fleet && good.some((r) => r.title_status && r.title_status !== 'owned_outright' && !(r.finance_party_name ?? '').trim());
  const fleetMissing = fleet && good.some((r) => !r.lease_tier);
  const kmMissing = good.some((r) => !(Number(r.odometer_km) >= 1) || !(Number(r.next_oil_change_km) >= 1));
  // REQ-892 (7151): the tires are optional; a size typed must read as one
  const tireBad = good.some((r) => tireSizeProblem(r.tire_size) !== null);
  const call = async (name: string, body: Record<string, unknown>): Promise<R> => { const r = await act('fn', name, body); return r.ok ? (r.data as R) : { ok: false, message: r.message }; };
  const preview = async () => {
    const { vins, extra: x } = parseVinList(text);
    setExtra(x); setMade(null); setErr('');
    if (!vins.length) { setErr('No VIN found. Paste one VIN a line, or upload a CSV with a VIN column.'); setRows(null); return; }
    setPending(true);
    const r = await call('fleet.vinListPreview', { ownerId, vins });
    setPending(false);
    if (r.ok && r.data) setRows(r.data.rows.map((x2) => ({ ...x2, title_status: x2.title_status ?? 'owned_outright' }))); else { setErr(r.message ?? 'That did not work.'); setRows(null); }
  };
  const create = async () => {
    setPending(true);
    const r = await call('fleet.vinListCreate', { ownerId, paths: refresh, rows: good.map((x) => ({ ...(fleet ? { vin: x.vin, lease_tier: x.lease_tier, plate: x.plate } : { vin: x.vin, title_status: x.title_status, finance_party_name: x.finance_party_name }), odometer_km: x.odometer_km, next_oil_change_km: x.next_oil_change_km, tire_size: x.tire_size, tire_season: x.tire_season })) });
    setPending(false);
    if (r.ok && r.data) { setMade(r.data); setRows(r.data.rows); ctx.reload(); } else setErr(r.message ?? 'That did not work.');
  };
  const set = (vin: string, k: K, v: string) => setRows((rs) => (rs ?? []).map((x) => (x.vin === vin ? { ...x, [k]: v } : x)));
  const why = lenderMissing ? 'Enter the lender first' : fleetMissing ? 'Give each car its tier first' : kmMissing ? 'Enter the odometer and next oil change of each car first' : tireBad ? 'Type each tire size as printed on the tire, for example 225/45R17' : good.length === 0 ? 'Add at least one good VIN first' : null;
  return (
    <Card testID="vin-list" style={{ marginBottom: space.md }}>
      <H2>Add cars from a list of VINs</H2>
      <Small style={{ marginBottom: space.sm }}>Paste the VINs (one a line, or separated by commas), or upload a CSV or text file. Up to {VIN_LIST_MAX} at a time. We read the year, make and model from each VIN; a typo, a car already with us or one listed twice is shown and not added.{fleet ? ' Give each car its tier (it is set once and does not change) and its plate. Each car goes on Schedule A of the lease; a car not yet registered to the corporation is added one at a time.' : ''}</Small>
      <Field label="VINs" multiline value={text} onChangeText={(t) => { setText(t); setRows(null); setMade(null); }} placeholder={'1HGCM82633A004352\n2T1BURHE0JC000000'} autoCapitalize="characters" autoCorrect={false} testID="vin-list-text" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Or scan a VIN</Text>
      <VinScan prefix="vin-list-scan" onVin={(vin) => { setText((t) => (t.split(/[\s,;]+/).includes(vin) ? t : `${t.trim() ? `${t.replace(/\s+$/, '')}\n` : ''}${vin}`)); setRows(null); setMade(null); }} />
      <Button label="Or a file (CSV or text)" variant="outline" testID="vin-list-file" onPress={() => void pickTextFile().then((f) => { if (!f.ok) { if (f.message) setErr(f.message); return; } setText(f.text); setRows(null); setMade(null); })} />
      <Button label={pending && !rows ? 'Reading the VINs' : 'Preview'} variant="outline" busy={pending && !rows} disabled={!text.trim()} onPress={() => void preview()} testID="vin-list-preview" />
      {!text.trim() ? <Small>Paste, scan or photograph a VIN first</Small> : null}
      {extra > 0 ? <Small>Only the first {VIN_LIST_MAX} are read; {extra} more were left for the next list.</Small> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {rows ? rows.map((r, i) => (
        <Card key={`${r.vin}-${i}`} testID="vin-list-row" style={{ marginTop: space.sm }}>
          <Text selectable style={[type.body, { fontWeight: '700' }]}>{r.vin}</Text>
          <Small>{r.year ? `${r.year} ${r.make ?? ''} ${r.model ?? ''}${r.trim ? ` ${r.trim}` : ''}` : 'Not read'}</Small>
          {fleet ? (r.ok && !made ? (
            <View>
              <Select label={`Tier: ${r.vin}`} testID="vin-list-tier" value={r.lease_tier ?? ''} options={TIER} placeholder="Tier" onChange={(v) => set(r.vin, 'lease_tier', v)} />
              <Field label={`Plate: ${r.vin}`} placeholder="Plate (optional)" autoCapitalize="characters" value={r.plate ?? ''} onChangeText={(v) => set(r.vin, 'plate', v.toUpperCase())} testID="vin-list-plate" />
            </View>) : <Small>{[r.lease_tier ? TIER.find(([k]) => k === r.lease_tier)?.[1] : null, r.plate].filter(Boolean).join(', ')}</Small>)
            : r.ok && !made ? (
              <View>
                <Select label={`Owned, financed or leased: ${r.vin}`} value={r.title_status ?? 'owned_outright'} options={TITLE} onChange={(v) => set(r.vin, 'title_status', v)} />
                {r.title_status && r.title_status !== 'owned_outright' ? <Field label={`${r.title_status === 'leased' ? 'Lease company' : 'Lender'}: ${r.vin}`} placeholder={r.title_status === 'leased' ? 'Lease company' : 'Lender'} value={r.finance_party_name ?? ''} onChangeText={(v) => set(r.vin, 'finance_party_name', v)} /> : null}
                {r.title_status === 'leased' ? <Small testID="vinlist-leased-warning" style={{ color: color.red }}>{LEASED_WARNING}</Small> : null}
              </View>) : <Small>{TITLE.find(([k]) => k === r.title_status)?.[1] ?? ''}</Small>}
          {r.ok && !made ? (
            <View>
              <Field label={`Odometer (km): ${r.vin}`} placeholder="Odometer (km)" keyboardType="number-pad" value={r.odometer_km ?? ''} onChangeText={(v) => set(r.vin, 'odometer_km', v.replace(/[^\d]/g, ''))} testID="vin-list-odometer" />
              <Field label={`Next oil change due (km): ${r.vin}`} placeholder="Next oil change (km)" keyboardType="number-pad" value={r.next_oil_change_km ?? ''} onChangeText={(v) => set(r.vin, 'next_oil_change_km', v.replace(/[^\d]/g, ''))} testID="vin-list-next-oil" />
            </View>) : <Small>{r.odometer_km ? `${Number(r.odometer_km).toLocaleString('en-CA')} km` : ''}</Small>}
          {r.ok && !made ? (
            <View>
              <Field label={`Tire size (optional): ${r.vin}`} placeholder="Tire size, for example 225/45R17" autoCapitalize="characters" value={r.tire_size ?? ''} onChangeText={(v) => set(r.vin, 'tire_size', v.toUpperCase())} testID="vin-list-tire-size" />
              <Select label={`Tires on the car now: ${r.vin}`} testID="vin-list-tire-season" value={r.tire_season ?? ''} options={[['', 'Not sure'], ...TIRE_SEASONS.map(([k, l]) => [k, l] as [string, string])]} placeholder="Not sure" onChange={(v) => set(r.vin, 'tire_season', v)} />
            </View>) : r.tire_size || r.tire_season ? <Small>{[r.tire_size, TIRE_SEASONS.find(([k]) => k === r.tire_season)?.[1]].filter(Boolean).join(', ')}</Small> : null}
          <Small style={r.ok ? undefined : { color: color.red }}>{r.ok ? (made ? 'Added' : 'Will be added') : r.why}</Small>
        </Card>)) : null}
      {rows && !made ? (
        <View style={{ marginTop: space.md }}>
          <Button label={pending ? 'Adding' : `Add ${good.length} car${good.length === 1 ? '' : 's'}`} busy={pending} disabled={!!why} onPress={() => void create()} testID="vin-list-create" />
          {why ? <Small>{why}</Small> : null}
          <Small>{rows.length - good.length > 0 ? `${rows.length - good.length} not added (see why above). ` : ''}{lenderMissing ? 'Name the lender or lease company of each financed or leased car.' : ''}{fleetMissing ? 'Give each car its tier. The plate can wait until the car is registered.' : ''}{kmMissing ? ' Enter the odometer and the km of the next oil change of each car (on the oil change sticker on the windshield).' : ''}</Small>
        </View>) : null}
      {made ? <View testID="vin-list-done"><Notice tone="ok">{`${made.good} car${made.good === 1 ? '' : 's'} added${made.application_number ? ` (application ${made.application_number})` : ''}. ${fleet ? (viewer === 'owner' ? 'Each is on Schedule A of your lease: confirm them with one signature in Sign.' : 'Each is on Schedule A; the supplier confirms them with one signature.') : viewer === 'owner' ? 'We approve the terms of each next; you see every step on its page.' : 'Each waits for the Admin to approve its terms on the application.'}${done ? ` ${done}` : ''}`}</Notice></View> : null}
    </Card>
  );
};
