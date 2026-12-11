import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { color, space, type } from '@/theme';
import { Appear, Badge, Busy, Button, Card, Failed, Field, Notice, Pair, Row, Screen, Small } from '@/ui/kit';
import { AddressLookup, CardTitle, Said } from '@/ui/owner-account';
import { money } from '../../../../web/src/lib/format.ts';
import { REVIEW as W } from '../../../../web/src/features/app-words/owner-account.ts';

// Review your details (web app/owner/review/page.tsx, OwnerReview): what CarmaCars entered for the owner and their
// cars, to check and correct before signing. Saved through the same server action (ownerCorrect); the database decides
// what can still change (a car whose Vehicle Schedule is signed cannot).
interface Terms { schedule_number: string; insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; first_last_cents: number; one_off_fees: Array<{ description: string; amount_cents: number }> }
interface ReviewCar { vehicle_id: string; name: string; vin: string; plate: string | null; colour: string | null; odometer_km: number | null; current_insurer: string | null; finance_party_name: string | null;
  title_status: string | null; editable: boolean; entered_by_staff: boolean; terms: Terms | null }
interface ReviewData { owner: { legal_name: string; email: string | null; phone: string | null; address_line1: string | null; address_line2: string | null; city: string | null; province: string | null; postal_code: string | null };
  cars: ReviewCar[]; editable: boolean }
interface Data { data: ReviewData; trackers: boolean }
const cents = (c: number) => money(c, { cents: true });

export default function OwnerReview() {
  const { api, open } = useApp();
  const r = useLoad<Data>('owner.review', () => api.call('owner.review') as Promise<{ ok: true; data: Data } | { ok: false; code: string; message: string }>);
  const [o, setO] = useState<Record<string, string>>({});
  const [cars, setCars] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const d = r.data?.data;
    if (!d) return;
    setO({ phone: d.owner.phone ?? '', address_line1: d.owner.address_line1 ?? '', address_line2: d.owner.address_line2 ?? '', city: d.owner.city ?? '', province: d.owner.province ?? 'ON', postal_code: d.owner.postal_code ?? '' });
    setCars(Object.fromEntries(d.cars.map((c) => [c.vehicle_id, { plate: c.plate ?? '', colour: c.colour ?? '', odometer_km: c.odometer_km ? String(c.odometer_km) : '', current_insurer: c.current_insurer ?? '', finance_party_name: c.finance_party_name ?? '' }])));
  }, [r.data]);
  const title = <Stack.Screen options={{ title: W.title }} />;
  if (r.loading) return <>{title}<Busy label={W.title} /></>;
  if (!r.data) return <>{title}<Failed message={r.error ?? 'Your details could not be loaded.'} onRetry={r.reload} /></>;
  const { data, trackers } = r.data;
  const nothing = !data.editable && !data.cars.some((c) => c.editable);
  const save = async () => {
    setBusy(true); setRes(null);
    const x = await api.call('owner.reviewSave', { body: { owner: data.editable ? o : undefined, cars: data.cars.filter((c) => c.editable).map((c) => ({ vehicle_id: c.vehicle_id, ...cars[c.vehicle_id] })) } });
    setBusy(false);
    setRes(x.ok ? { ok: true, text: W.saved } : { ok: false, text: x.message });
    if (x.ok) r.reload();
  };
  const input = (label: string, value: string | undefined, set: (v: string) => void, editable: boolean, testID: string, mode?: 'numeric' | 'phone-pad') => (
    <Field label={label} value={value ?? ''} onChangeText={set} editable={editable} keyboardType={mode} testID={`review-${testID}`} style={!editable ? { color: color.muted } : undefined} />);

  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="owner-review"
      footer={<View>
        <Button label={busy ? W.saving : W.save} variant="outline" onPress={() => void save()} busy={busy} disabled={nothing} hint={nothing ? W.nothing : undefined} testID="review-save" />
        <Button label={W.sign} onPress={() => open('/owner/sign')} testID="review-sign" />
      </View>}>
      {title}
      <Button label={W.back} variant="ghost" onPress={() => open('/owner')} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
      <Text style={[type.eyebrow, { color: color.red }]}>{W.kicker}</Text>
      <Text accessibilityRole="header" style={type.h1}>{W.title}</Text>
      <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{W.lead}</Text>
      <Appear>
        <Card>
          <CardTitle>{W.you}</CardTitle>
          <Small style={{ marginBottom: space.md }}>{data.owner.legal_name}{data.owner.email ? ` · ${data.owner.email}` : ''}. {W.youNote}</Small>
          {input(W.phone, o.phone, (v) => setO({ ...o, phone: v }), data.editable, 'phone', 'phone-pad')}
          {data.editable ? <AddressLookup hint={undefined} onParts={(p) => setO((x) => ({ ...x, address_line1: p.street || x.address_line1!, address_line2: p.unit || x.address_line2!, city: p.city || x.city!, province: p.province || x.province!, postal_code: p.postal_code || x.postal_code! }))} testID="review-lookup" /> : null}
          {input(W.street, o.address_line1, (v) => setO({ ...o, address_line1: v }), data.editable, 'address_line1')}
          {input(W.unit, o.address_line2, (v) => setO({ ...o, address_line2: v }), data.editable, 'address_line2')}
          {input(W.city, o.city, (v) => setO({ ...o, city: v }), data.editable, 'city')}
          {input(W.postal, o.postal_code, (v) => setO({ ...o, postal_code: v }), data.editable, 'postal_code')}
        </Card>
      </Appear>
      {data.cars.map((c, i) => {
        const v = cars[c.vehicle_id] ?? {};
        const set = (k: string) => (x: string) => setCars({ ...cars, [c.vehicle_id]: { ...v, [k]: x } });
        return (
          <Appear key={c.vehicle_id} delay={(i + 1) * 40}>
            <Card testID="review-car">
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Text style={[type.h3, { flex: 1 }]}>{c.name}</Text>
                {c.entered_by_staff ? <Badge label={W.setUp} tone="muted" /> : null}
              </Row>
              <Small style={{ marginBottom: space.md }}>{W.vin(c.vin)}</Small>
              {input(W.plate, v.plate, set('plate'), c.editable, 'plate')}
              {input(W.colour, v.colour, set('colour'), c.editable, 'colour')}
              {input(W.odometer, v.odometer_km, set('odometer_km'), c.editable, 'odometer_km', 'numeric')}
              {input(W.insurer, v.current_insurer, set('current_insurer'), c.editable, 'current_insurer')}
              {c.title_status !== 'owned_outright' ? input(c.title_status === 'leased' ? W.lease : W.lender, v.finance_party_name, set('finance_party_name'), c.editable, 'finance_party_name') : null}
              {c.terms ? (
                <View testID="review-terms">
                  <Pair k={W.insuranceFee} v={cents(c.terms.insurance_fee_cents)} />
                  {trackers ? <Pair k={W.trackerFee} v={cents(c.terms.tracker_fee_cents)} /> : null}
                  <Pair k={W.share} v={`${+(c.terms.revenue_share_bps / 100).toFixed(2)}%`} />
                  <Pair k={W.firstLast} v={cents(c.terms.first_last_cents)} />
                  {c.terms.one_off_fees.map((f, k) => <Pair key={k} k={f.description} v={cents(f.amount_cents)} />)}
                </View>
              ) : null}
              {!c.editable ? <Small style={{ marginTop: space.sm }}>{W.signed}</Small> : null}
            </Card>
          </Appear>
        );
      })}
      {res && !res.ok ? <Notice tone="bad">{res.text}</Notice> : null}
      {res?.ok ? <View testID="review-saved"><Said msg={res} /></View> : null}
      <Small>{W.terms}</Small>
    </Screen>
  );
}
