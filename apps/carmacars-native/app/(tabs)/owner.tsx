import { useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { money } from '@/logic/format';
import { openSite } from '@/native';
import { color, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Empty, Failed, H1, H2, Notice, Row, Screen, Small, Wrap } from '@/ui/kit';
import { VisitorPulse } from '@/ui/investor';
import { AppTaskCard, as, CarCardView, ChecklistCard, ComingList, FleetLeaseCard, ForecastCard, HOME, InvoiceRows, Kicker, LinkText, MonthsChart, OWNER_APP_MENU, PathCard, Photo, PillBadge, StagesCard, useGo, type OwnerHomePage } from '@/ui/owner-cars';
import { Icon } from '@/ui/icons';

// The owner portal's home (/owner, web app/owner/page.tsx): the next step, the month, the cars right now, what is coming,
// the months, the forecast and the cars; and the portal's menu, each page of it a screen of the app.
export default function OwnerHome() {
  const { api, config } = useApp();
  const router = useRouter();
  const go = useGo();
  const q = useLocalSearchParams<{ signed?: string; account?: string; applied?: string }>();
  const { busy, act } = useAct();
  const o = useLoad<OwnerHomePage>('owner.homePage', () => as<OwnerHomePage>(api.call('owner.homePage')));
  useEffect(() => { if (o.code === 'not_owner') router.replace('/owner/not-an-owner' as never); }, [o.code, router]);
  if (o.loading) return <><Stack.Screen options={{ title: HOME.kicker }} /><Busy label="Loading your owner portal" rows={4} shape="cards" /></>;
  if (!o.data) return <><Stack.Screen options={{ title: HOME.kicker }} /><Failed message={o.error ?? 'Your owner portal could not be loaded.'} onRetry={o.reload} /></>;
  const h = o.data;
  const partner = !!h.partner;
  const menu = OWNER_APP_MENU.filter((m) => (partner ? m.href !== '/owner/rewards' : m.href !== '/owner/partner')).map((m) => ({ ...m, items: m.items.filter((i) => (partner ? i.href !== '/owner/vehicles/add' : i.href !== '/owner/partner-agreement')) }));
  return (
    <Screen onRefresh={o.reload} refreshing={o.refreshing} testID="owner">
      <Stack.Screen options={{ title: HOME.kicker }} />
      <Appear>
        <Kicker>{h.kicker}</Kicker>
        <H1>{h.hello}</H1>
        {h.lead ? <Text style={type.lead}>{h.lead}</Text> : null}
      </Appear>
      {q.signed ? <Notice tone="ok" title={HOME.signed[0]}>{HOME.signed[1]}</Notice> : null}
      {q.account ? <Notice tone="ok" title={HOME.account[0]}>{HOME.account[1]}</Notice> : null}
      {q.applied ? <Notice tone="ok" title={HOME.applied[0]}>{HOME.applied[1]}</Notice> : null}
      {h.appTask ? <AppTaskCard task={h.appTask} /> : null}

      {h.noCars ? (
        h.path ? <PathCard path={h.path} />
          : h.partner ? <Empty title={HOME.partnerNoCars[0]!} body={HOME.partnerNoCars[1]} action={!h.partner.signed ? <Button label={HOME.partnerSign} onPress={() => go('/owner/partner-agreement')} testID="partner-sign" /> : undefined} />
          : <Card testID="owner-first-car"><Text style={type.h3}>{HOME.firstCar[0]}</Text><Small>{HOME.firstCar[1]}</Small><Button label={HOME.firstCar[0]!} onPress={() => router.push('/list-your-car/apply' as never)} style={{ marginTop: space.md }} testID="owner-add-first-car" /></Card>
      ) : (
        <>
          {h.path && h.showPathTop ? <PathCard path={h.path} /> : null}
          {h.stages ? <StagesCard stages={h.stages} onSaved={o.reload} /> : null}
          {h.next ? (
            <Card testID="owner-next" style={{ borderColor: color.red, borderWidth: 1.5 }}>
              <Kicker>{HOME.nextKicker}</Kicker>
              <Text style={type.h3}>{h.next.title}</Text>
              <Small>{h.next.note}</Small>
              <Button label={h.next.cta} onPress={() => go(h.next!.href)} style={{ marginTop: space.md }} testID="owner-next-action" />
              {h.next.review ? <Button label={HOME.review} variant="outline" onPress={() => go('/owner/review')} testID="owner-review-link" /> : null}
            </Card>
          ) : null}

          <Wrap style={{ marginTop: space.md }}>
            {h.stats.map((s) => (
              <Card key={s.testId} testID={s.testId} style={{ flexBasis: '47%', flexGrow: 1, marginBottom: 0 }}>
                <Small>{s.label}</Small>
                <Text style={type.h2}>{s.value}</Text>
                {s.sub ? <Small>{s.sub}</Small> : null}
              </Card>
            ))}
          </Wrap>

          <H2>{HOME.carsNow}</H2>
          {h.hero.map((v) => (
            <Card key={v.vehicle_id} onPress={() => router.push(`/owner/vehicles/${v.vehicle_id}` as never)} label={v.name} testID="owner-hero-car">
              <Row style={{ gap: space.md }}>
                <Photo photo={v.photo} alt={v.name} w={84} h={62} />
                <View style={{ flex: 1, gap: 3 }}><Text style={type.h3}>{v.name}</Text><Small>{v.plate}</Small><PillBadge pill={v.pill} /></View>
              </Row>
            </Card>
          ))}
          {h.more ? <LinkText label={HOME.more(h.more)} onPress={() => router.push('/owner/vehicles' as never)} /> : null}

          {h.attention.length ? (
            <>
              <H2>{h.attentionTitle}</H2>
              {h.attention.map((a) => (
                <Card key={a.key} testID={`owner-attention-${a.key}`} style={a.urgent ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
                  <Text style={type.h3}>{a.title}</Text><Small>{a.note}</Small>
                  <Button label={a.cta} variant="outline" onPress={() => go(a.href)} style={{ marginTop: space.sm }} />
                </Card>
              ))}
            </>
          ) : null}

          {/* REQ-677: the live visitor totals, anonymous, as on the website's owner home (web app/owner/page.tsx) */}
          <VisitorPulse />
          {h.fleetLease ? <FleetLeaseCard lease={h.fleetLease} /> : null}

          <Row style={{ justifyContent: 'space-between', marginTop: space.lg }}>
            <H2 style={{ marginTop: 0 }}>{HOME.comingUp}</H2>
            <LinkText label={HOME.allBookings} onPress={() => router.push('/owner/bookings' as never)} testID="owner-bookings" />
          </Row>
          {h.coming.length ? <ComingList rows={h.coming} testID="owner-coming" /> : <Small>{HOME.noneComing}</Small>}
          {h.trackerLater ? <Small>{h.trackerLater}</Small> : null}

          {h.months.length ? <View style={{ marginTop: space.lg }}><MonthsChart months={h.months} money={(c) => money(c)} /></View> : null}
          {h.forecast ? <ForecastCard f={h.forecast} /> : null}

          {h.pending.length ? (
            <>
              <Row style={{ justifyContent: 'space-between', marginTop: space.lg }}>
                <H2 style={{ marginTop: 0 }}>{HOME.invoicesPaid}</H2>
                <LinkText label={HOME.allInvoices} onPress={() => go('/owner/money?tab=invoices')} />
              </Row>
              <InvoiceRows rows={h.pending} />
            </>
          ) : null}

          {h.onboarding ? <ChecklistCard list={h.onboarding} /> : null}

          <Row style={{ justifyContent: 'space-between', marginTop: space.lg }}>
            <H2 style={{ marginTop: 0 }}>{HOME.yourCars(h.count)}</H2>
            {h.canAdd ? <LinkText label={HOME.addVehicle} onPress={() => router.push('/list-your-car/apply' as never)} testID="owner-add-vehicle" /> : null}
          </Row>
          {h.cars.map((c, i) => <CarCardView key={c.vehicle_id} car={c} index={i} />)}
          {h.count > 4 ? <LinkText label={HOME.allCars(h.count)} onPress={() => router.push('/owner/vehicles' as never)} /> : null}
        </>
      )}

      {Platform.OS === 'ios' && config?.wallet && !h.noCars ? <Button label="Add my earnings to Apple Wallet" variant="dark" onPress={() => void act('wallet', () => api.call('owner.wallet')).then((r) => { if (r.ok) void openSite(r.data.url); })} busy={busy === 'wallet'} style={{ marginTop: space.lg }} testID="owner-wallet" /> : null}

      <H2>Owner portal</H2>
      <View testID="owner-menu">
        {menu.map((m) => (
          <Card key={m.href} onPress={() => go(m.href)} label={m.label} testID={`owner-menu-${m.href.split('/').pop()}`}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={type.h3}>{m.label}</Text><Icon name="next" size={18} tint={color.quiet} /></Row>
            {m.items.length ? <Wrap style={{ marginTop: space.sm }}>{m.items.map((i) => <LinkText key={i.href} label={i.label} onPress={() => go(i.href)} testID={`owner-menu-item-${i.href.split('/').pop()}`} />)}</Wrap> : null}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
