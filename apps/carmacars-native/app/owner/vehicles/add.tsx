import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { space, type } from '@/theme';
import { Busy, Button, Card, Chip, Failed, Field, Notice, Screen, Small, Wrap } from '@/ui/kit';
import { ADD_CARS, as, CARS, LinkText } from '@/ui/owner-cars';
import { LEASED_NOT_ADVISED } from '../../../../../web/src/features/app-words/owner-apply.ts';

// Cars > Add cars (/owner/vehicles/add, web features/onboarding/VinList.tsx): several cars at once from their VINs. The
// preview reads each VIN and says what will be added and why not; Add makes every good car in one step.
interface Row { vin: string; ok: boolean; why?: string; year?: number; make?: string; model?: string; trim?: string; title_status?: string; finance_party_name?: string; lease_tier?: string; plate?: string; odometer_km?: string; next_oil_change_km?: string }
interface Result { rows: Row[]; good: number; application_number?: string }
const TITLE: Array<[string, string]> = [['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']];
const TIER: Array<[string, string]> = [['regular', 'Regular'], ['troubled', 'Troubled']];
const MAX = 50;

export default function AddCars() {
  const { api } = useApp();
  const router = useRouter();
  const { busy, error, act } = useAct();
  const p = useLoad<{ ownerId: string; fleet: boolean; partner: boolean }>('owner.addPage', () => as(api.call('owner.addPage')));
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [made, setMade] = useState<Result | null>(null);
  if (p.loading) return <><Stack.Screen options={{ title: ADD_CARS.title }} /><Busy label="Loading" /></>;
  if (!p.data) return <><Stack.Screen options={{ title: ADD_CARS.title }} /><Failed message={p.error ?? 'This page could not be loaded.'} onRetry={p.reload} /></>;
  const { ownerId, fleet, partner } = p.data;
  const vins = text.split(/[\s,;]+/).filter(Boolean);
  const good = (rows ?? []).filter((r) => r.ok);
  const lenderMissing = !fleet && good.some((r) => r.title_status && r.title_status !== 'owned_outright' && !(r.finance_party_name ?? '').trim());
  const fleetMissing = fleet && good.some((r) => !r.lease_tier);
  const kmMissing = good.some((r) => !(Number(r.odometer_km) >= 1) || !(Number(r.next_oil_change_km) >= 1));
  const set = (vin: string, k: keyof Row, v: string) => setRows((rs) => (rs ?? []).map((x) => (x.vin === vin ? { ...x, [k]: v } : x)));
  const preview = () => { setMade(null); void act('preview', () => api.call('owner.vinPreview', { body: { owner_id: ownerId, vins: vins.slice(0, MAX) } })).then((r) => { if (r.ok) setRows((r.data as Result).rows.map((x) => ({ ...x, title_status: x.title_status ?? 'owned_outright' }))); }); };
  const create = () => void act('create', () => api.call('owner.vinCreate', { body: { owner_id: ownerId, rows: good.map((x) => ({ ...(fleet ? { vin: x.vin, lease_tier: x.lease_tier, plate: x.plate } : { vin: x.vin, title_status: x.title_status, finance_party_name: x.finance_party_name }), odometer_km: x.odometer_km, next_oil_change_km: x.next_oil_change_km })) } }))
    .then((r) => { if (r.ok) { const d = r.data as Result; setMade(d); setRows(d.rows); } });
  return (
    <Screen onRefresh={p.reload} refreshing={p.refreshing} testID="owner-add-cars">
      <Stack.Screen options={{ title: ADD_CARS.title }} />
      <Small style={{ marginBottom: space.md }}>{ADD_CARS.purpose}</Small>
      {partner ? <Notice>{CARS.partnerNoCars}</Notice> : (
        <>
          <Card testID="vin-list">
            <Text style={type.h3}>Add cars from a list of VINs</Text>
            <Small style={{ marginBottom: space.sm }}>Paste the VINs (one a line, or separated by commas). Up to {MAX} at a time. We read the year, make and model from each VIN; a typo, a car already with us or one listed twice is shown and not added.{fleet ? ' Give each car its tier (it is set once and does not change) and its plate. Each car goes on Schedule A of the lease; a car not yet registered to the corporation is added one at a time.' : ''}</Small>
            <Field label="VINs" value={text} onChangeText={(t) => { setText(t.toUpperCase()); setRows(null); setMade(null); }} multiline autoCapitalize="characters" autoCorrect={false} placeholder={'1HGCM82633A004352\n2T1BURHE0JC000000'} testID="vin-list-text" />
            {vins.length > MAX ? <Small>Only the first {MAX} are read; {vins.length - MAX} more were left for the next list.</Small> : null}
            <Button label={busy === 'preview' ? 'Reading the VINs' : 'Preview'} variant="outline" busy={busy === 'preview'} disabled={!vins.length} onPress={preview} testID="vin-list-preview" />
          </Card>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {(rows ?? []).map((r, i) => (
            <Card key={`${r.vin}-${i}`} testID="vin-list-row">
              <Text style={type.h3}>{r.year ? `${r.year} ${r.make ?? ''} ${r.model ?? ''}${r.trim ? ` ${r.trim}` : ''}` : 'Not read'}</Text>
              <Small>{r.vin}</Small>
              <Small style={{ marginBottom: space.sm }}>{r.ok ? (made ? 'Added' : 'Will be added') : r.why}</Small>
              {r.ok && !made ? (
                <View>
                  {fleet ? (
                    <>
                      <Wrap style={{ marginBottom: space.sm }}>{TIER.map(([k, l]) => <Chip key={k} label={l} on={r.lease_tier === k} onPress={() => set(r.vin, 'lease_tier', k)} testID="vin-list-tier" />)}</Wrap>
                      <Field label="Plate (optional)" value={r.plate ?? ''} onChangeText={(x) => set(r.vin, 'plate', x.toUpperCase())} autoCapitalize="characters" testID="vin-list-plate" />
                    </>
                  ) : (
                    <>
                      <Wrap style={{ marginBottom: space.sm }}>{TITLE.map(([k, l]) => <Chip key={k} label={l} on={(r.title_status ?? 'owned_outright') === k} onPress={() => set(r.vin, 'title_status', k)} />)}</Wrap>
                      {r.title_status && r.title_status !== 'owned_outright' ? <Field label={r.title_status === 'leased' ? 'Lease company' : 'Lender'} value={r.finance_party_name ?? ''} onChangeText={(x) => set(r.vin, 'finance_party_name', x)} /> : null}
                      {r.title_status === 'leased' ? <Notice tone="warn">{LEASED_NOT_ADVISED}</Notice> : null}
                    </>
                  )}
                  <Field label="Odometer (km)" value={r.odometer_km ?? ''} onChangeText={(x) => set(r.vin, 'odometer_km', x.replace(/[^\d]/g, ''))} keyboardType="number-pad" testID="vin-list-odometer" />
                  <Field label="Next oil change due (km)" value={r.next_oil_change_km ?? ''} onChangeText={(x) => set(r.vin, 'next_oil_change_km', x.replace(/[^\d]/g, ''))} keyboardType="number-pad" testID="vin-list-next-oil" />
                </View>
              ) : null}
            </Card>
          ))}
          {rows && !made ? (
            <View>
              <Small style={{ marginBottom: space.sm }}>{rows.length - good.length > 0 ? `${rows.length - good.length} not added (see why above). ` : ''}{lenderMissing ? 'Name the lender or lease company of each financed or leased car.' : ''}{fleetMissing ? 'Give each car its tier. The plate can wait until the car is registered.' : ''}{kmMissing ? ' Enter the odometer and the km of the next oil change of each car (on the oil change sticker on the windshield).' : ''}</Small>
              <Button label={busy === 'create' ? 'Adding' : `Add ${good.length} car${good.length === 1 ? '' : 's'}`} busy={busy === 'create'} disabled={!good.length || lenderMissing || fleetMissing || kmMissing} onPress={create} testID="vin-list-create" />
            </View>
          ) : null}
          {made ? <Notice tone="ok">{`${made.good} car${made.good === 1 ? '' : 's'} added${made.application_number ? ` (application ${made.application_number})` : ''}. ${fleet ? 'Each is on Schedule A of your lease: confirm them with one signature in Sign.' : 'We approve the terms of each next; you see every step on its page.'} ${ADD_CARS.done}`}</Notice> : null}
          <LinkText label={ADD_CARS.one} onPress={() => router.push('/list-your-car/apply' as never)} />
        </>
      )}
    </Screen>
  );
}
