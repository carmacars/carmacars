import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { money } from '@/logic/format';
import { color, space, type } from '@/theme';
import { CarPhoto } from '@/ui/car-photo';
import { ItemRow } from '@/ui/look';
import { Appear, Badge, Button, Card, Check, Empty, Failed, Field, H1, H2, Notice, Pair, Row, Screen, Small, Busy } from '@/ui/kit';
// build once (REQ-791): the same Start a listing button the staff screens draw (web features/listing/StartListing.tsx)
import { StartListing } from '@/ui/clients/ssales/StartListing';
import { ListingCapture, ListingSteps } from '@/ui/clients/cars/listing';
import { as, ChecklistCard, ComingList, EXIT, InvoiceRows, Kicker, LimitsForm, LinkText, MonthsChart, OwnBookingForm, PillBadge, StagesCard, UploadTiles, useGo, VEHICLE, type OwnerVehiclePage } from '@/ui/owner-cars';

// One car (/owner/vehicles/[id], web app/owner/vehicles/[id]/page.tsx): its steps and documents, its months and
// bookings, where it is, its service, invoices and terms, its price limits, and leaving the program.
function PlateForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { api } = useApp();
  const { busy, error, fieldErrors, act } = useAct();
  const [plate, setPlate] = useState('');
  const [done, setDone] = useState<string | null>(null);
  if (done) return <Notice tone="ok">{VEHICLE.plateAdded(done)}</Notice>;
  return (
    <Card testID="owner-plate-form">
      <Text style={type.h3}>{VEHICLE.plateTitle}</Text>
      <Small style={{ marginBottom: space.sm }}>{VEHICLE.plateBody}</Small>
      <Field label={VEHICLE.plate} help={VEHICLE.plateHint} value={plate} onChangeText={(x) => setPlate(x.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={10} error={fieldErrors.plate} testID="owner-plate" />
      {error && !fieldErrors.plate ? <Notice tone="bad">{error}</Notice> : null}
      <Button label={busy ? VEHICLE.plateAdding : VEHICLE.plateAdd} busy={busy === 'plate'} onPress={() => void act('plate', () => api.call('owner.plate', { params: { id }, body: { plate } })).then((r) => { if (r.ok) { setDone((r.data as { plate: string }).plate); onDone(); } })} testID="owner-plate-save" />
    </Card>
  );
}

function ExitForm({ id, text, confirm, onDone }: { id: string; text: string; confirm: string; onDone: () => void }) {
  const { api } = useApp();
  const { busy, error, fieldErrors, act } = useAct();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [to, setTo] = useState('');
  const [ok, setOk] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  if (done) return <Notice tone="ok">{EXIT.received(done)}</Notice>;
  if (!open) return <View><Small>{text}</Small><Button label={EXIT.give} variant="outline" onPress={() => setOpen(true)} testID="exit-open" /></View>;
  return (
    <View testID="exit-form">
      <Field label={EXIT.reason} value={reason} onChangeText={setReason} maxLength={500} />
      <Field label={EXIT.to} help={EXIT.toHint} value={to} onChangeText={setTo} maxLength={500} />
      <Check label={confirm} on={ok} onChange={setOk} error={fieldErrors.confirm} testID="exit-confirm" />
      {error && !fieldErrors.confirm ? <Notice tone="bad">{error}</Notice> : null}
      <Button label={busy ? EXIT.sending : EXIT.give} variant="danger" busy={busy === 'exit'} onPress={() => void act('exit', () => api.call('owner.exitNotice', { params: { id }, body: { reason, returnTo: to, confirmed: ok } })).then((r) => { if (r.ok) { setDone((r.data as { exit_date: string }).exit_date); onDone(); } })} testID="exit-send" />
      <Button label={EXIT.cancel} variant="ghost" onPress={() => setOpen(false)} />
    </View>
  );
}

function BuyoutForm({ id, text, confirm, onDone }: { id: string; text: string; confirm: string; onDone: () => void }) {
  const { api } = useApp();
  const { busy, error, fieldErrors, act } = useAct();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [ok, setOk] = useState(false);
  if (!open) return <View style={{ marginTop: space.md }}><Small>{text}</Small><Button label={EXIT.ask} variant="outline" onPress={() => setOpen(true)} testID="buyout-open" /></View>;
  return (
    <View style={{ marginTop: space.md }} testID="buyout-form">
      <Field label={EXIT.buyNote} value={note} onChangeText={setNote} maxLength={500} />
      <Check label={confirm} on={ok} onChange={setOk} error={fieldErrors.confirm} testID="buyout-confirm" />
      {error && !fieldErrors.confirm ? <Notice tone="bad">{error}</Notice> : null}
      <Button label={busy ? EXIT.sending : EXIT.buySend} busy={busy === 'buy'} onPress={() => void act('buy', () => api.call('owner.buyout', { params: { id }, body: { note, confirmed: ok } })).then((r) => { if (r.ok) onDone(); })} testID="buyout-send" />
      <Button label={EXIT.cancel} variant="ghost" onPress={() => setOpen(false)} />
    </View>
  );
}

export default function OwnerVehicle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, open } = useApp();
  const go = useGo();
  const [book, setBook] = useState(false);
  const p = useLoad<OwnerVehiclePage>(`owner.vehiclePage:${id}`, () => as<OwnerVehiclePage>(api.call('owner.vehiclePage', { params: { id } })));
  if (p.loading) return <><Stack.Screen options={{ title: VEHICLE.back }} /><Screen grouped><Busy label="Loading the car" shape="cards" rows={2} /></Screen></>;
  if (!p.data) return <><Stack.Screen options={{ title: VEHICLE.back }} /><Failed message={p.error ?? 'This car could not be loaded.'} onRetry={p.reload} /></>;
  const v = p.data;
  const L = v.leaving;
  return (
    <Screen grouped onRefresh={p.reload} refreshing={p.refreshing} testID="owner-vehicle">
      <Stack.Screen options={{ title: v.name }} />
      <Appear>
        <CarPhoto uri={v.photo?.url} alt={v.photo?.alt || v.name} icon={56} style={{ width: '100%', aspectRatio: 3 / 2, borderRadius: 16, marginBottom: space.md }} />
        <Kicker>{v.kicker}</Kicker>
        <H1>{v.name}</H1>
        <Row style={{ marginBottom: 12 }}><PillBadge pill={v.pill} />{v.badge.toLowerCase() === v.pill.label.toLowerCase() ? null : <Badge label={v.badge} tone="muted" />}</Row>
      </Appear>

      {v.plateStep && !v.plateLast ? <PlateForm id={v.vehicle_id} onDone={p.reload} /> : null}
      {v.stages ? <StagesCard stages={v.stages} onSaved={p.reload} /> : null}
      {v.onboarding ? <ChecklistCard list={v.onboarding} /> : null}
      {v.uploads ? <><H2>{VEHICLE.docsTitle}</H2><Small style={{ marginBottom: space.sm }}>{VEHICLE.docsBody}</Small><UploadTiles vehicleId={v.vehicle_id} tiles={v.uploads} onDone={p.reload} /></> : null}
      {v.plateStep && v.plateLast ? <PlateForm id={v.vehicle_id} onDone={p.reload} /> : null}
      {v.photos ? <><H2>{VEHICLE.photosTitle}</H2><UploadTiles vehicleId={v.vehicle_id} tiles={v.photos} onDone={p.reload} /></> : null}
      {v.estimate ? <Small>{v.estimate}</Small> : null}
      {v.listing ? (
        <Card testID="owner-listing">
          <Text style={type.h3}>{VEHICLE.listingTitle}</Text>
          <Small style={{ marginBottom: space.sm }}>{v.listing}</Small>
          <StartListing p={{ vehicleId: v.vehicle_id, label: v.listingPath ? 'Take new photos' : 'Add listing photos' }} ctx={{ open, reload: p.reload, path: `/owner/vehicles/${v.vehicle_id}` }} />
          {v.listingPath ? <LinkText label={VEHICLE.seeListing} onPress={() => go(v.listingPath!)} /> : null}
        </Card>
      ) : null}
      {v.capture?.steps ? <ListingSteps p={{ initial: v.capture.steps as never, progress: v.capture.progress as never, refresh: [`/owner/vehicles/${v.vehicle_id}`] }} ctx={{ open, reload: p.reload, path: `/owner/vehicles/${v.vehicle_id}` }} /> : null}
      {v.capture ? <ListingCapture p={{ initial: v.capture.cap as never, refresh: [`/owner/vehicles/${v.vehicle_id}`] }} ctx={{ open, reload: p.reload, path: `/owner/vehicles/${v.vehicle_id}` }} /> : null}

      {v.months ? <View style={{ marginTop: space.lg }}><MonthsChart months={v.months} only={v.vehicle_id} money={(c) => money(c)} /></View> : null}
      {v.coming.length ? <><H2>{VEHICLE.comingUp}</H2><ComingList rows={v.coming} testID="owner-car-coming" /></> : null}

      {v.handoffs ? (
        <>
          <H2>{VEHICLE.handoffsTitle}</H2>
          <Small style={{ marginBottom: space.sm }}>{VEHICLE.handoffsBody}</Small>
          {v.handoffs.map((h) => <Card key={h.title}><Text style={[type.body, { color: color.ink }]}>{h.title}</Text>{h.notes ? <Small>{h.notes}</Small> : null}{h.photos ? <Small>{h.photos} photo{h.photos === 1 ? '' : 's'}</Small> : null}</Card>)}
        </>
      ) : null}

      {v.location ? (
        <Card testID="owner-location">
          <Text style={type.h3}>{VEHICLE.locationTitle}</Text>
          <Small>{v.location.line}</Small>
          {v.location.at ? <Small>{v.location.at}</Small> : null}
          {v.location.map ? <LinkText label="Open in Maps" onPress={() => void Linking.openURL(v.location!.map!)} /> : null}
          {v.location.tripsTitle ? <Small style={{ marginTop: space.sm }}>{v.location.tripsTitle}</Small> : null}
          {v.location.trips.map((t) => <Small key={t}>{t}</Small>)}
          {v.location.note ? <Small>{v.location.note}</Small> : null}
        </Card>
      ) : null}
      {v.tracker || v.trackerNote ? (
        <Card testID="owner-tracker">
          <Text style={type.h3}>{VEHICLE.trackerTitle}</Text>
          {(v.tracker ?? []).map((t) => <Small key={t}>{t}</Small>)}
          {v.trackerNote ? <Small>{v.trackerNote}</Small> : null}
        </Card>
      ) : null}

      <H2>{VEHICLE.bookingsTitle}</H2>
      {v.bookings.length ? v.bookings.map((b) => (
        <ItemRow key={b.id} testID="owner-car-booking" title={b.title} sub={b.meta.join('\n')} right={b.amount || null} />
      )) : <Empty title={VEHICLE.noBookings} />}
      {<Button label={VEHICLE.bookSelf} variant={book ? 'ghost' : 'outline'} onPress={() => setBook((x) => !x)} testID="owner-book-self" />}
      {book ? <Card><OwnBookingForm cars={[{ id: v.vehicle_id, name: v.name }]} initial={v.vehicle_id} /></Card> : null}

      {v.service ? (
        <>
          <H2>{VEHICLE.serviceTitle}</H2>
          <Small style={{ marginBottom: space.sm }}>{VEHICLE.serviceBody}</Small>
          <Card testID="owner-service">
            {v.service.km.map((k) => <Small key={k}>{k}</Small>)}
            {v.service.tires ? <Small>{v.service.tires}</Small> : null}
            {v.service.due.map((d) => <Small key={d} style={{ color: color.red }}>{d}</Small>)}
            {!v.service.records.length ? <Small>{VEHICLE.noService}</Small> : null}
          </Card>
          {v.service.records.map((r, i) => (
            <Card key={`${r.title}-${i}`}><Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { flex: 1 }]}>{r.title}</Text>{r.amount ? <Text style={type.body}>{r.amount}</Text> : null}</Row><Small>{r.meta.join(' · ')}</Small></Card>
          ))}
          {v.service.checkins.length ? <><Text style={[type.h3, { marginTop: space.sm }]}>{VEHICLE.checkins}</Text>{v.service.checkins.map((c, i) => <Card key={`${c.title}-${i}`}><Text style={type.body}>{c.title}</Text><Small>{c.meta.join(' · ')}</Small></Card>)}</> : null}
        </>
      ) : null}

      {v.invoices ? <><H2>{VEHICLE.invoicesTitle}</H2>{v.invoices.length ? <InvoiceRows rows={v.invoices} /> : <Small>{VEHICLE.noInvoices}</Small>}</> : null}

      {v.fleet ? <><H2>{VEHICLE.fleetTitle}</H2><Card>{v.fleet.map(([k, x]) => <Pair key={k} k={k} v={x} />)}</Card><Small>{VEHICLE.fleetNote}</Small></> : null}
      {v.terms ? (
        <>
          <H2>{VEHICLE.termsTitle}</H2>
          <Card testID="owner-terms">
            {v.terms.map(([k, x]) => (k === 'Listing' && v.listingPath ? <Row key={k} style={{ justifyContent: 'space-between' }}><Small>{k}</Small><LinkText label={x} onPress={() => go(v.listingPath!)} /></Row> : <Pair key={k} k={k} v={x} />))}
            {v.termsHistory.map((t) => <Small key={t}>{t}</Small>)}
          </Card>
          {v.trackerLater ? <Small>{v.trackerLater}</Small> : null}
        </>
      ) : null}
      {v.limits ? <><H2>{VEHICLE.limitsTitle}</H2><Small style={{ marginBottom: space.sm }}>{VEHICLE.limitsBody}</Small><LimitsForm limits={v.limits.car} vehicleId={v.vehicle_id} inherited={v.limits.owner} /></> : null}

      <H2>{VEHICLE.leavingTitle}</H2>
      <Card testID="owner-leaving">
        {L.notice ? <Notice tone="warn">{L.notice}</Notice> : null}
        {L.buyout ? L.buyout.map((x) => <Small key={x}>{x}</Small>) : null}
        {L.declined ? <Small>{L.declined}</Small> : null}
        {L.stop ? <Small>{L.stop}</Small> : null}
        {L.canGive ? <ExitForm id={v.vehicle_id} text={L.noticeText} confirm={L.confirmNotice} onDone={p.reload} /> : null}
        {L.canBuy ? <BuyoutForm id={v.vehicle_id} text={L.buyText} confirm={L.confirmBuy} onDone={p.reload} /> : null}
      </Card>
    </Screen>
  );
}
