import { useBarAct } from '@/ui/head';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { space, type } from '@/theme';
import { ItemRow } from '@/ui/look';
import { Busy, Button, Card, Chip, Empty, Failed, H2, Pair, Screen, Small, Wrap } from '@/ui/kit';
import { as, CarCardView, CARS, HOME, LimitsForm, LinkText, useGo, type OwnerCarsPage } from '@/ui/owner-cars';

// Cars (/owner/vehicles, web app/owner/vehicles/page.tsx): each car right now, its terms and the price limits; the
// Bookings tab is its own screen (/owner/bookings), the cars of owners you referred a third tab.
function AddCar({ label, onPress }: { label: string; onPress: () => void }) { useBarAct('add', { label, onPress }); return null; }

export default function OwnerCars() {
  const { api } = useApp();
  const router = useRouter();
  const go = useGo();
  const q = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState(q.tab === 'referred' ? 'referred' : 'cars');
  const [terms, setTerms] = useState<string | null>(null);
  const p = useLoad<OwnerCarsPage>('owner.carsPage', () => as<OwnerCarsPage>(api.call('owner.carsPage')));
  if (p.loading) return <><Stack.Screen options={{ title: CARS.title }} /><Screen grouped><Busy label="Loading your cars" shape="cards" /></Screen></>;
  if (!p.data) return <><Stack.Screen options={{ title: CARS.title }} /><Failed message={p.error ?? 'Your cars could not be loaded.'} onRetry={p.reload} /></>;
  const d = p.data;
  const shown = tab === 'referred' && d.referred.length ? 'referred' : 'cars';
  return (
    <Screen grouped onRefresh={p.reload} refreshing={p.refreshing} testID="owner-cars">
      <Stack.Screen options={{ title: CARS.title }} />
      {!d.partner ? <AddCar label={CARS.addVehicle} onPress={() => router.push('/list-your-car/apply' as never)} />
        : d.cars.length ? <AddCar label={CARS.partnerAddCar} onPress={() => router.push('/owner/partner/add' as never)} /> : null}
      <Wrap style={{ marginBottom: space.md }}>
        {d.tabs.map((t) => <Chip key={t.key} label={t.label} on={t.key === shown} onPress={() => (t.key === 'bookings' ? router.push('/owner/bookings' as never) : setTab(t.key))} testID={`owner-cars-tab-${t.key}`} />)}
      </Wrap>
      {shown === 'referred' ? <Small style={{ marginBottom: space.md }}>{CARS.purposeReferred}</Small> : null}
      {d.toSign.length ? (
        <Card testID="referral-agreement-to-sign">
          <Text style={type.h3}>{CARS.referralSign}</Text>
          {d.toSign.map((r) => <LinkText key={r.href} label={r.label} onPress={() => go(r.href)} />)}
        </Card>
      ) : null}
      {shown === 'referred' ? d.referred.map((r) => (
        <Card key={r.vehicle_id} testID="referred-car">
          <Text style={type.h3}>{r.title}</Text>
          <Small>{r.share}</Small>
          {r.rows.map(([k, v]) => <Pair key={k} k={k} v={v} />)}
          {r.booked.length ? <><Small style={{ marginTop: space.sm }}>Booked</Small>{r.booked.map((b) => <Small key={b}>{b}</Small>)}</> : null}
        </Card>
      )) : (
        <>
          {d.cars.length ? d.cars.map((c, i) => <CarCardView key={c.vehicle_id} car={c} index={i} />)
            : <Empty title={CARS.noVehicles} body={d.partner ? CARS.partnerNoCars : undefined} action={d.partner ? <Button label={HOME.partnerAdd} onPress={() => router.push('/owner/partner/add' as never)} /> : <Button label={CARS.addFirst} onPress={() => router.push('/list-your-car/apply' as never)} />} />}
          {!d.partner ? (
            <View style={{ marginBottom: space.md }}>
              {d.cars.length ? <Button label={CARS.addVehicle} onPress={() => router.push('/list-your-car/apply' as never)} testID="owner-add-vehicle" /> : null}
              <LinkText label={CARS.addFromVins} onPress={() => router.push('/owner/vehicles/add' as never)} testID="owner-add-cars" />
            </View>
          ) : null}
          {d.terms ? (
            <>
              <H2>{CARS.termsTitle}</H2>
              {d.terms.rows.map((t) => (
                <ItemRow key={t.vehicle_id} testID="owner-terms-row" title={t.name} sub={t.state} right={t.share} rightSub="Revenue Share" onPress={() => setTerms(terms === t.vehicle_id ? null : t.vehicle_id)}
                  foot={terms === t.vehicle_id ? <View><Pair k="Insurance fee a month" v={t.insurance} /><Pair k="Tracker fee a month" v={t.tracker} /><Pair k="Since" v={t.since} />
                    {typeof t.coming === 'string' ? <Pair k="Coming" v={t.coming} /> : <LinkText label={t.coming.label} onPress={() => go((t.coming as { href: string }).href)} />}</View> : undefined} />
              ))}
              <Small>{d.terms.note}</Small>
            </>
          ) : null}
          {d.limits ? (
            <Card testID="owner-price-limits">
              <Text style={type.h3}>{CARS.limitsTitle}</Text>
              <Small style={{ marginBottom: space.sm }}>{CARS.limitsBody}</Small>
              <LimitsForm limits={d.limits} />
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
