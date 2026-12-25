import { useEffect } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { money } from '@/logic/format';
import { openSite } from '@/native';
import { color, space, type } from '@/theme';
import { Busy, Button, Card, Empty, Failed, Notice, PortalHero, Screen, Small, Wrap } from '@/ui/kit';
import { IconTile, ItemRow, SectionHead, FoldCard } from '@/ui/look';
import { ListGroup, ListRow } from '@/ui/list';
import { CarRailCard } from '@/ui/owner-money';
import { Stat } from '@/ui/investor';
import { VisitorPulse } from '@/ui/investor';
import { AppTaskCard, as, CarCardView, ChecklistCard, ComingList, FleetLeaseCard, ForecastCard, HOME, InvoiceRows, Kicker, LinkText, MonthsChart, OWNER_APP_MENU, PathCard, StagesCard, useGo, type OwnerHomePage } from '@/ui/owner-cars';
import { Icon, type IconName } from '@/ui/icons';

const MENU_ICON = (href: string): IconName => (/vehicle|car/.test(href) ? 'car' : /booking/.test(href) ? 'calendar' : /money|payout|bank|statement|invoice/.test(href) ? 'wallet' : /document|sign|agreement/.test(href) ? 'file' : /reward/.test(href) ? 'gift' : /partner/.test(href) ? 'briefcase' : /guide|help/.test(href) ? 'book' : /account|profile/.test(href) ? 'user' : 'list');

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
  if (o.loading) return <><Stack.Screen options={{ title: HOME.kicker }} /><Screen grouped><Busy label="Loading your owner portal" rows={4} shape="cards" /></Screen></>;
  if (!o.data) return <><Stack.Screen options={{ title: HOME.kicker }} /><Failed message={o.error ?? 'Your owner portal could not be loaded.'} onRetry={o.reload} /></>;
  const h = o.data;
  const partner = !!h.partner;
  const menu = OWNER_APP_MENU.filter((m) => (partner ? m.href !== '/owner/rewards' : m.href !== '/owner/partner')).map((m) => ({ ...m, items: m.items.filter((i) => (partner ? i.href !== '/owner/vehicles/add' : i.href !== '/owner/partner-agreement')) }));
  return (
    <Screen onRefresh={o.reload} refreshing={o.refreshing} testID="owner" grouped>
      <Stack.Screen options={{ title: HOME.kicker }} />
      {/* REQ-1039: the owner's greeting and figures on the shared black hero, as the investor's */}
      <PortalHero testID="owner-hero" kicker={h.kicker} title={h.hello} lead={h.lead}
        stats={!h.noCars && h.stats.length ? <Wrap>{h.stats.map((x) => <Stat key={x.testId} ink label={x.label} value={x.value} sub={x.sub} testID={x.testId} />)}</Wrap> : undefined} />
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
          {/* REQ-1323: the cars themselves come first, in a row; a tap opens one */}
          <SectionHead title={HOME.carsNow} style={{ marginTop: 8 }} action={h.more ? HOME.more(h.more) : undefined} onAction={h.more ? () => router.push('/owner/vehicles' as never) : undefined} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 12, paddingBottom: 18 }}>
            {h.hero.map((v) => <CarRailCard key={v.vehicle_id} photo={v.photo?.url} name={v.name} sub={v.plate} pill={v.pill} onPress={() => router.push(`/owner/vehicles/${v.vehicle_id}` as never)} testID="owner-hero-car" />)}
          </ScrollView>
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

          {h.attention.length ? (
            <>
              <SectionHead title={h.attentionTitle} />
              {h.attention.map((a) => <ItemRow key={a.key} testID={`owner-attention-${a.key}`} lead={<IconTile icon={/bank|pay|invoice|money/i.test(`${a.title} ${a.href}`) ? 'wallet' : /sign|form|document|agree/i.test(`${a.title} ${a.href}`) ? 'file' : 'alert'} size={44} tone={a.urgent ? 'red' : 'light'} />}
                title={a.title} sub={a.note} label={`${a.title}. ${a.cta}`} onPress={() => go(a.href)} />)}
            </>
          ) : null}

          {h.fleetLease ? <FleetLeaseCard lease={h.fleetLease} /> : null}

          <SectionHead title={HOME.comingUp} action={HOME.allBookings} onAction={() => router.push('/owner/bookings' as never)} actionID="owner-bookings" />
          {h.coming.length ? <ComingList rows={h.coming.slice(0, 3)} testID="owner-coming" /> : <Small>{HOME.noneComing}</Small>}
          {h.trackerLater ? <Small>{h.trackerLater}</Small> : null}

          {h.months.length ? <View style={{ marginTop: space.lg }}><MonthsChart months={h.months} money={(c) => money(c)} /></View> : null}
          {h.forecast ? <ForecastCard f={h.forecast} /> : null}

          {h.pending.length ? (
            <>
              <SectionHead title={HOME.invoicesPaid} action={HOME.allInvoices} onAction={() => go('/owner/money?tab=invoices')} />
              <InvoiceRows rows={h.pending} />
            </>
          ) : null}

          {/* REQ-677: the live visitor totals, anonymous, as on the website's owner home (web app/owner/page.tsx) */}
          <VisitorPulse />
          {h.onboarding ? <ChecklistCard list={h.onboarding} /> : null}

          <SectionHead title={HOME.yourCars(h.count)} action={h.count > 2 ? HOME.allCars(h.count) : undefined} onAction={() => router.push('/owner/vehicles' as never)} />
          {h.cars.slice(0, 2).map((c, i) => <CarCardView key={c.vehicle_id} car={c} index={i} />)}
          {h.canAdd ? <ItemRow testID="owner-add-vehicle" lead={<IconTile icon="plus" />} title={HOME.addVehicle} onPress={() => router.push('/list-your-car/apply' as never)} /> : null}
          
        </>
      )}

      {Platform.OS === 'ios' && config?.wallet && !h.noCars ? <Button label="Add my earnings to Apple Wallet" variant="dark" onPress={() => void act('wallet', () => api.call('owner.wallet')).then((r) => { if (r.ok) void openSite(r.data.url); })} busy={busy === 'wallet'} style={{ marginTop: space.lg }} testID="owner-wallet" /> : null}

      <SectionHead title="Owner portal" />
      <View testID="owner-menu">
        {menu.filter((m) => !m.items.length).length ? <ListGroup>{menu.filter((m) => !m.items.length).map((m) => <ListRow key={m.href} icon={MENU_ICON(m.href)} label={m.label} onPress={() => go(m.href)} testID={`owner-menu-${m.href.split('/').pop()}`} />)}</ListGroup> : null}
        {menu.filter((m) => m.items.length).map((m) => (
          <FoldCard key={m.href} icon={MENU_ICON(m.href)} title={m.label}>
            {[{ label: m.label, href: m.href, id: `owner-menu-${m.href.split('/').pop()}` }, ...m.items.filter((i) => i.href !== m.href).map((i) => ({ ...i, id: `owner-menu-item-${i.href.split('/').pop()}` }))].map((i) => (
              <Pressable key={i.id} accessibilityRole="link" testID={i.id} onPress={() => go(i.href)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }}>
                <Text style={[type.body, { flex: 1, color: color.ink }]}>{i.label}</Text><Icon name="next" size={16} tint="#C4C4C7" /></Pressable>))}
          </FoldCard>
        ))}
      </View>
    </Screen>
  );
}
