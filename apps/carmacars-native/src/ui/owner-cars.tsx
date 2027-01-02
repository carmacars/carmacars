import { useState, type ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { CarPhoto } from '@/ui/car-photo';
import { useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { ownMessages, targetFor } from '@/logic/links';
import { torontoDay } from '@/logic/format';
import { API_URL, fileBlob, openSite, photoProblem, takePhoto } from '@/native';
import { color, font, radius, space, textSize, type, TOUCH } from '@/theme';
import { Appear, Badge, Button, Card, Check, Chip, Field, H2, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { Icon } from '@/ui/icons';
import { IconTile, ItemRow, Pill as StatePill } from '@/ui/look';
import { useWindow } from '@/ui/layout';
import { FadeRow } from '@/ui/fade-row';
import { WhenField } from '@/ui/inputs';
import { Milestones } from '@/ui/clients/booking/changes';
import { APP_TASK, BOOKINGS, CARS, HOME, LIMITS, OWN_BOOKING, VEHICLE } from '../../../../web/src/features/app-words/owner-cars.ts';
import type { AppTaskView, CarCard, ChecklistView, CheckStep, ComingView, FleetLeaseView, ForecastView, InvoiceView, Limits, MonthView, PathView, PhotoView, Pill, StagesView, StepView, TimelineView, Tone, UploadTile } from '../../../../web/src/features/app-words/owner-cars-view.ts';

// The owner portal's parts (REQ-844 slice 4), drawn from what the server worked out with the website's own rules
// (src/server/mobile/areas/owner-cars-view.ts). The screens under app/owner and app/(tabs)/owner.tsx use them.
export * from '../../../../web/src/features/app-words/owner-cars.ts';
export type * from '../../../../web/src/features/app-words/owner-cars-view.ts';

/** A route of this area answers a page model the contract does not type: the screen names it. */
export type Answer<T> = Promise<{ ok: true; data: T } | { ok: false; code: string; message: string }>;
export const as = <T,>(p: Promise<unknown>) => p as Answer<T>;

/** Opens a link of the portal: a screen of the app at the same path, a site page in the in-app browser, or a map. */
export function useGo() {
  const router = useRouter();
  const { config, me } = useApp();
  return (href: string) => {
    const t = targetFor(href);
    if (!t) { if (/^https:\/\//.test(href)) void Linking.openURL(href); return; }
    if (t.kind === 'screen') router.push((href.split(/[?#]/)[0] === t.href ? href : ownMessages(t.href, me?.roles as never)) as never);
    else void openSite(t.path, config?.site_url);
  };
}

const TONE: Record<Tone, 'red' | 'ok' | 'dark' | 'muted'> = { live: 'red', ready: 'ok', accent: 'red', service: 'dark', muted: 'muted' };
const STATE_TONE: Record<Tone, 'red' | 'ok' | 'ink' | 'grey' | 'warn'> = { live: 'ink', ready: 'ok', accent: 'red', service: 'warn', muted: 'grey' };
export const PillBadge = ({ pill }: { pill: Pill }) => (pill.label ? <Badge label={pill.label} tone={TONE[pill.tone]} /> : null);
export const Photo = ({ photo, alt, w, h }: { photo: PhotoView | null; alt: string; w: number | `${number}%`; h: number }) => <CarPhoto uri={photo?.url} alt={photo?.alt || alt} icon={Math.min(56, h / 3)} style={{ width: w, height: h, borderRadius: radius.sm }} />;
export const Kicker = ({ children }: { children: ReactNode }) => <Text style={[type.eyebrow, { color: color.red, marginBottom: 2 }]}>{children}</Text>;
const LinkText = ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) => (
  <Pressable accessibilityRole="link" onPress={onPress} testID={testID} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }]}>{label}</Text></Pressable>
);
export { LinkText };

/** The stepped tracker (portal-ui/Milestones): each step, done, now or later, with its note. */
export function Steps({ steps, testID }: { steps: StepView[]; testID?: string }) {
  return (
    <View testID={testID} style={{ marginTop: space.sm }}>
      {steps.map((s, i) => (
        <Row key={s.key} style={{ alignItems: 'flex-start', gap: space.md }}>
          <View style={{ alignItems: 'center', width: 22 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2,
              borderColor: s.state === 'later' ? color.line : s.state === 'now' ? color.red : color.black,
              backgroundColor: s.state === 'done' ? (s.skipped ? color.line : color.black) : color.white }}>
              {s.state === 'done' ? <Text style={{ color: color.white, fontSize: 12, fontFamily: font.semi }}>{s.skipped ? '–' : '✓'}</Text> : <Text style={{ fontSize: 11, fontFamily: font.semi, color: s.state === 'now' ? color.red : color.quiet }}>{i + 1}</Text>}
            </View>
            {i < steps.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 14, backgroundColor: s.state === 'done' ? color.black : color.line }} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: space.md }}>
            <Text style={[type.body, { color: s.state === 'later' ? color.muted : color.ink, fontFamily: s.state === 'now' ? font.semi : font.text }]}>{s.label}{s.yours ? ' · Yours' : ''}</Text>
            {s.hint && s.state !== 'done' ? <Small>{s.hint}</Small> : null}
          </View>
        </Row>
      ))}
    </View>
  );
}

/** Sign first, then cars (owner-path/OwnerPath). */
export function PathCard({ path }: { path: PathView }) {
  const go = useGo();
  const [steps, setSteps] = useState(false);
  return (
    <Card testID="owner-path">
      <Kicker>{path.kicker}</Kicker>
      <Text style={type.h3}>{path.label}</Text>
      <Small>{path.note}</Small>
      {path.action ? <Button label={path.action.label} onPress={() => go(path.action!.href)} style={{ marginTop: space.md }} testID="owner-path-action" /> : null}
      {/* the website's stepped tracker (portal-ui/Milestones), drawn by its native port */}
      {steps ? <View style={{ marginTop: space.md }}><Milestones p={{ steps: path.steps, storageKey: 'owner-path', testId: 'owner-path-ms', label: 'Your steps with CarmaCars', finish: 'Ready for your first car' }} ctx={{ open: go, reload: () => undefined, path: '/owner' }} /></View> : null}
      <Button label={steps ? 'Hide the steps' : `Show all ${path.steps.length} steps`} variant="outline" size="sm" flat onPress={() => setSteps(!steps)} testID="owner-path-all" style={{ alignSelf: 'flex-start' }} />
    </Card>
  );
}

/** The owner pipeline (owner-stages/StageTracker): the one thing to do now, and the owner's two records on the transfer step. */
export function StagesCard({ stages, onSaved }: { stages: StagesView; onSaved: () => void }) {
  const go = useGo();
  return (
    <View testID="owner-stages">
      <H2>{stages.title}</H2>
      <Small style={{ marginBottom: space.sm }}>{stages.intro}</Small>
      {stages.cars.map((t) => (
        <Card key={t.vehicle_id} testID={`os-${t.vehicle_id}`}>
          <Text style={type.h3}>{t.name}{t.plate ? ` · ${t.plate}` : ''}</Text>
          <Small>{t.route}</Small>
          <Small>{t.progress}</Small>
          {t.now ? (
            <View style={{ marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: t.now.mine ? color.redSoft : color.field }} testID="os-now">
              <Kicker>{t.now.kicker}</Kicker>
              <Text style={type.h3}>{t.now.label}</Text>
              {t.now.blockers.length ? <Notice tone="warn" title="First">{t.now.blockers.join(' ')}</Notice> : null}
              {t.now.wait ? <Small>{t.now.wait}</Small> : null}
              {t.now.bring ? <Pair k="Bring" v={t.now.bring} /> : null}
              {t.now.where ? <Pair k="Where" v={t.now.where} /> : null}
              {t.now.whereUrl ? <LinkText label="Find a centre" onPress={() => void Linking.openURL(t.now!.whereUrl!)} testID="os-where" /> : null}
              <Pair k="Expected" v={t.now.expected} />
              {t.now.items.map((i) => <Small key={i.label}>{i.done ? '✓ ' : '○ '}{i.label}</Small>)}
              {t.now.action?.op === 'appointment' ? <AppointmentForm vehicleId={t.vehicle_id} finderUrl={t.now.finderUrl} onSaved={onSaved} />
                : t.now.action?.op === 'visited' ? <VisitedForm vehicleId={t.vehicle_id} payer={t.now.feesPayer} onSaved={onSaved} />
                : t.now.action?.href ? <Button label={t.now.action.label} onPress={() => (t.now!.action!.external ? void Linking.openURL(t.now!.action!.href!) : go(t.now!.action!.href!))} style={{ marginTop: space.md }} testID="os-action" /> : null}
            </View>
          ) : null}
          <Steps steps={t.steps} testID={`os-ms-${t.vehicle_id}`} />
        </Card>
      ))}
    </View>
  );
}

function AppointmentForm({ vehicleId, finderUrl, onSaved }: { vehicleId: string; finderUrl: string; onSaved: () => void }) {
  const { api } = useApp();
  const { busy, error, act } = useAct();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const save = () => void act('appointment', () => api.call('owner.stage', { params: { id: vehicleId }, body: { op: 'appointment', at: date && time ? `${date}T${time}` : '', place, fees_paid: undefined } })).then((r) => { if (r.ok) { setOpen(false); onSaved(); } });
  return (
    <View style={{ marginTop: space.md }} testID="os-appointment">
      <Button label="Find a ServiceOntario centre" onPress={() => void Linking.openURL(finderUrl)} testID="os-finder" />
      <Button label="I booked it" variant="outline" onPress={() => setOpen((x) => !x)} testID="os-booked-open" />
      {open ? (
        <View>
          <Row style={{ alignItems: 'flex-start' }}>
            <WhenField label="Date" mode="date" value={date} min={torontoDay()} onChange={setDate} testID="os-at" />
            <WhenField label="Time" mode="time" value={time} onChange={setTime} testID="os-at-time" />
          </Row>
          <Field label="ServiceOntario centre" value={place} onChangeText={setPlace} maxLength={200} placeholder="Its name or address" testID="os-place" />
          <Button label="Save my appointment" onPress={save} busy={busy === 'appointment'} testID="os-save" />
        </View>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </View>
  );
}

function VisitedForm({ vehicleId, payer, onSaved }: { vehicleId: string; payer: string; onSaved: () => void }) {
  const { api } = useApp();
  const { busy, error, act } = useAct();
  const [paid, setPaid] = useState(false);
  return (
    <View style={{ marginTop: space.md }} testID="os-visited">
      <Check label={`The fees are paid. ${payer}.`} on={paid} onChange={setPaid} testID="os-fees" />
      <Button label="Transfer done" busy={busy === 'visited'} onPress={() => void act('visited', () => api.call('owner.stage', { params: { id: vehicleId }, body: { op: 'visited', at: undefined, place: undefined, fees_paid: paid } })).then((r) => { if (r.ok) onSaved(); })} testID="os-visited-save" />
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </View>
  );
}

const CHECK_TONE: Record<CheckStep['state'], 'ok' | 'dark' | 'red' | 'muted'> = { done: 'ok', waiting: 'dark', blocked: 'red', not_needed: 'muted' };
function CheckRow({ s }: { s: CheckStep }) {
  const go = useGo();
  return (
    <View style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }} testID={`ob-step-${s.code}`}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={[type.body, { flex: 1, color: color.ink }]}>{s.label}</Text>
        <Badge label={s.stateText} tone={CHECK_TONE[s.state]} />
      </Row>
      {s.why ? <Small>{s.why}</Small> : null}
      {s.action ? <LinkText label={s.action.label} onPress={() => go(s.action!.href)} /> : null}
    </View>
  );
}
/** The Onboarding checklist (onboarding/OnboardingChecklist). */
export function ChecklistCard({ list }: { list: ChecklistView }) {
  return (
    <View testID="onboarding-checklist">
      <H2>{list.title}</H2>
      <Small style={{ marginBottom: space.sm }}>{list.intro}</Small>
      {list.me ? <Card><CheckRow s={list.me} /></Card> : null}
      {list.none ? <Small>{list.none}</Small> : null}
      {list.cars.map((c) => (
        <Card key={c.vehicle_id}>
          <Text style={type.h3}>{c.name}{c.plate ? ` · ${c.plate}` : ''}</Text>
          <Small>{c.progress}</Small>
          {c.steps.map((s) => <CheckRow key={s.code} s={s} />)}
        </Card>
      ))}
    </View>
  );
}

/** A car of the owner (owner/VehicleCard): photo, where it is, this month, the next booking and its next step. */
export function CarCardView({ car, index = 0 }: { car: CarCard; index?: number }) {
  const router = useRouter();
  const big = useWindow().fontScale > 1.2;
  return (
    <Appear delay={Math.min(index, 6) * 40}>
      <Card onPress={() => router.push(`/owner/vehicles/${car.vehicle_id}` as never)} label={car.name} testID="owner-car" style={{ padding: 0, overflow: 'hidden' }}>
        <CarPhoto uri={car.photo?.url} alt={car.photo?.alt || car.name} icon={56} style={{ width: '100%', aspectRatio: 3 / 2 }} />
        <View style={{ padding: 16, gap: 6 }}>
          <Text style={[type.h3, { fontSize: textSize.d4, lineHeight: 24 }]}>{car.name}</Text>
          <Small>{car.meta}</Small>
          <Wrap style={{ gap: 6, marginTop: 2 }}>{car.pill.label ? <StatePill label={car.pill.label} tone={STATE_TONE[car.pill.tone]} /> : null}{car.badge ? <StatePill label={car.badge} /> : null}</Wrap>
          {car.month ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space.sm }}>
              {([[CARS.rentalCharges, car.month.rental], [CARS.daysRented, String(car.month.days)], [CARS.bookings, String(car.month.bookings)]] as const).map(([k, v]) => (
                <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexGrow: 1, width: big ? '46%' : '28%', backgroundColor: color.wash, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 }}>
                  <Text style={{ fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: v === '0' || v === '$0' ? color.quiet : color.ink, fontVariant: ['tabular-nums'] }}>{v}</Text><Text style={{ fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: color.groupedText }}>{k}</Text>
                </View>))}
            </View>
          ) : null}
          {car.next ? <Row style={{ gap: 10, marginTop: space.sm }}><Icon name="calendar" size={20} /><Text style={[type.body, { flex: 1, color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{car.next.lead}</Text>  {car.next.when.replace(/,? 20\d\d/, '')}</Text></Row> : car.noNext ? <Row style={{ gap: 10, marginTop: space.sm }}><Icon name="calendar" size={20} tint={color.quiet} /><Small style={{ flex: 1 }}>{CARS.noneComing}</Small></Row> : null}
          {car.km.map((k) => <Small key={k}>{k}</Small>)}
          {car.step ? (
            <View style={{ marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: car.step.mine ? color.redSoft : color.field }}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{car.step.title}</Text>
              <Small>{car.step.waits}</Small>
            </View>
          ) : null}
          {car.everyStep ? <Small style={{ color: color.red }}>{CARS.everyStep}</Small> : null}
        </View>
      </Card>
    </Appear>
  );
}

/** An owner invoice line (owner/InvoiceRow): its number and period, what it is for, the amount and its status. */
export function InvoiceRows({ rows }: { rows: InvoiceView[] }) {
  const go = useGo();
  return (
    <>
      {rows.map((i) => (
        <Card key={i.number} onPress={() => go(i.href)} label={i.title} testID="owner-invoice">
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{i.title}</Text>
              {i.meta.map((m) => <Small key={m}>{m}</Small>)}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Text style={type.h3}>{i.amount}</Text>
              <Badge label={i.status} tone={i.tone} />
              {i.payable ? <LinkText label="Pay now" onPress={() => go(i.href)} /> : null}
            </View>
          </Row>
        </Card>
      ))}
    </>
  );
}

/** The bookings coming up (owner/Coming): the date, what, the amount and whether it is on rent now. */
export function ComingList({ rows, testID }: { rows: ComingView[]; testID?: string }) {
  return (
    <View testID={testID}>
      {rows.map((b) => <ItemRow key={b.id} lead={b.photo ? <CarPhoto uri={b.photo.url} alt={b.photo.alt ?? b.title} icon={24} style={{ width: 84, height: 60, borderRadius: radius.md }} /> : <IconTile icon="calendar" size={40} tone={b.now ? 'ink' : 'light'} />} title={b.title} sub={b.range.replace(/,? 20\d\d/g, '')} right={b.amount || null} badge={<StatePill label={b.now ? HOME.onRentNow : b.status} tone={b.now ? 'ink' : 'grey'} />} />)}
    </View>
  );
}

/** The months (features/owner/OwnerMonths.tsx, the same words): rental charges or payouts a month, a car filter, the chosen
 *  month's figures and each car. With one car (`only`) it is that car's drilldown. */
const cents2 = (c: number | null) => (c === null ? '' : `${c < 0 ? '-' : ''}$${Math.abs(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export function MonthsChart({ months, money, only }: { months: MonthView[]; money: (c: number | null) => string; only?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(months.find((m) => m.current)?.key ?? months[months.length - 1]?.key ?? null);
  const [car, setCar] = useState<string>(only ?? 'all');
  const [view, setView] = useState<'rental' | 'payout'>('rental');
  const [allCars, setAllCars] = useState(false);
  const cars = months[0]?.cars ?? [];
  const pick = (x: MonthView) => (car === 'all' ? { bookings: x.bookings, days: x.days, rental_cents: x.rental_cents, fees_cents: x.fees_cents } : x.cars.find((c) => c.vehicle_id === car) ?? { bookings: 0, days: 0, rental_cents: 0, fees_cents: 0 });
  const payouts = view === 'payout' && car === 'all';
  const value = (x: MonthView) => (payouts ? x.payout_cents ?? 0 : pick(x).rental_cents);
  const top = Math.max(1, ...months.map(value));
  const m = months.find((x) => x.key === open) ?? null;
  if (!months.length || !m) return null;
  const st = pick(m);
  const carName = cars.find((c) => c.vehicle_id === car)?.name;
  return (
    <View testID="owner-months">
      <Kicker>{only ? 'This car by month' : 'Your earnings'}</Kicker>
      <H2 style={{ marginTop: 0 }}>{payouts ? 'Payouts by month' : `Rental charges by month${carName && !only ? `: ${carName}` : ''}`}</H2>
      {!only ? <Wrap style={{ marginBottom: space.sm }}><Chip label="Rental charges" on={view === 'rental'} onPress={() => setView('rental')} /><Chip label="Payouts" on={view === 'payout'} onPress={() => { setView('payout'); setCar('all'); }} testID="months-payouts" /></Wrap> : null}
      {!only && cars.length > 1 && view === 'rental' ? (
        <FadeRow tint={color.grouped} style={{ marginBottom: space.sm }} contentContainerStyle={{ gap: space.sm }}>
          <Chip label="All cars" on={car === 'all'} onPress={() => setCar('all')} />
          {cars.map((c) => <Chip key={c.vehicle_id} label={c.name} on={car === c.vehicle_id} onPress={() => setCar(c.vehicle_id)} testID="months-car" />)}
        </FadeRow>
      ) : null}
      <Card>
        <Row style={{ alignItems: 'flex-end', height: 140, gap: 4 }}>
          {months.map((x) => (
            <Pressable key={x.key} accessibilityRole="button" accessibilityLabel={`${x.label}: ${money(value(x))}`} accessibilityState={{ selected: x.key === open }} onPress={() => setOpen(x.key)} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <Text maxFontSizeMultiplier={1} style={[type.small, { fontSize: 9, lineHeight: 12 }]} numberOfLines={1}>{payouts && x.payout_cents === null ? 'No statement' : money(value(x))}</Text>
              <View style={{ width: '70%', height: `${Math.max(3, Math.round((value(x) / top) * 65))}%`, borderRadius: radius.badge, backgroundColor: x.key === open ? color.red : x.current ? color.black : color.line }} />
              <Text maxFontSizeMultiplier={1.2} style={[type.small, { fontSize: 10 }]}>{x.short.toUpperCase()}</Text>
            </Pressable>
          ))}
        </Row>
        <View style={{ marginTop: space.md }}>
          <Row style={{ flexWrap: 'wrap', marginBottom: space.xs }}>
            <Step name="prev" label="Earlier month" to={months[months.indexOf(m) - 1]} go={setOpen} />
            <Text style={[type.h3, { minWidth: 150, textAlign: 'center', flexShrink: 1 }]} testID="months-current">{m.label}{carName ? `, ${carName}` : ''}</Text>
            <Step name="next" label="Later month" to={months[months.indexOf(m) + 1]} go={setOpen} />
            {m.current ? <Badge label="So far this month" tone="muted" /> : null}
          </Row>
          <Tiles rows={[[CARS.bookings, String(st.bookings)], [CARS.daysRented, String(st.days)], ['Rental charges, before tax', cents2(st.rental_cents)], ['Fees billed, before HST', cents2(st.fees_cents)]]} />
          {car === 'all' ? <Pair k="Payout on the statement" v={m.statement_id ? cents2(m.payout_cents) : m.current ? 'After the month ends' : 'No statement'} strong /> : null}
          {m.statement_id && car === 'all' ? <LinkText label="Open the statement" onPress={() => router.push(`/owner/statements/${m.statement_id}` as never)} /> : null}
          {m.held > 0 ? <Small>{m.held === 1 ? 'One more booking' : `${m.held} more bookings`} this month will show {m.held === 1 ? 'its' : 'their'} figures once CarmaCars approves the statement that covers {m.held === 1 ? 'it' : 'them'}. Your statement always includes every booking.</Small> : null}
        </View>
        {!only && car === 'all' && cars.length > 1 ? (
          <View style={{ marginTop: space.md }} accessibilityLabel={`Each car in ${m.label}`}>
            {/* REQ-1323: the cars that earned, a figure each; the others behind one line */}
            {(allCars ? m.cars : m.cars.filter((c) => c.bookings > 0 || c.rental_cents > 0 || c.fees_cents > 0).slice(0, 3)).map((c) => (
              <Pressable key={c.vehicle_id} accessibilityRole="button" onPress={() => setCar(c.vehicle_id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderTopWidth: 1, borderColor: color.line }}>
                <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink, lineHeight: 21 }]}>{c.name}</Text>
                  <Small>Days {c.days} · Bookings {c.bookings} · Fees {cents2(c.fees_cents)}</Small></View>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink, fontVariant: ['tabular-nums'] }]}>{cents2(c.rental_cents)}</Text>
              </Pressable>
            ))}
            <LinkText label={allCars ? 'Show fewer' : `Show all ${m.cars.length} cars`} onPress={() => setAllCars(!allCars)} testID="months-all-cars" />
          </View>
        ) : null}
        <Small style={{ marginTop: space.sm }}>Rental charges are before tax and after discounts, counted by rental day, so a rental over two months counts in each. Your monthly statement has the final numbers.</Small>
      </Card>
    </View>
  );
}

/** One round arrow of the month stepper (.pu-stepper). */
const Step = ({ name, label, to, go }: { name: 'prev' | 'next'; label: string; to?: MonthView; go: (key: string) => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !to }} disabled={!to} onPress={() => to && go(to.key)}
    style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, borderWidth: 1, borderColor: color.line, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center', opacity: to ? 1 : 0.4 }}>
    <Icon name={name} size={16} tint={color.ink} />
  </Pressable>
);

/** Figures of a card, two a row: the number, its words under it (REQ-1323). */
export function Tiles({ rows }: { rows: Array<[string, string]> }) {
  const big = useWindow().fontScale > 1.2;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: space.sm }}>
      {rows.map(([k, v]) => (
        <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexGrow: 1, flexBasis: big && rows.some(([, v]) => v.length > 8) ? '100%' : '45%', backgroundColor: color.wash, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 }}>
          <Text style={{ fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: /^\$?0(\.00)?$/.test(v) ? color.quiet : color.ink, fontVariant: ['tabular-nums'] }}>{v}</Text><Text style={{ fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: color.groupedText }}>{k}</Text>
        </View>))}
    </View>
  );
}

/** The forecast (owner/Forecast): projected occupancy and revenue a car, month by month. */
export function ForecastCard({ f }: { f: ForecastView }) {
  return (
    <View testID="owner-forecast" style={{ marginTop: space.lg }}>
      <Kicker>The next 12 months</Kicker>
      <H2 style={{ marginTop: 0 }}>Forecast</H2>
      {f.empty ? <Small style={{ marginBottom: space.md }}>{f.empty}</Small> : <Small style={{ marginBottom: space.sm }}>{f.intro}</Small>}
      {f.total ? <Pair k="Next months, every car" v={f.total} strong /> : null}
      {f.cars.map((c) => (
        <Card key={c.name}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{c.name}</Text><Text style={type.h3}>{c.sum}</Text></Row>
          <Small>{c.basis}</Small>
          {c.months.map((mo) => (
            <View key={mo.label} style={{ marginTop: space.xs }}>
              <Row style={{ justifyContent: 'space-between' }}><Small>{mo.label} · {mo.pct}</Small><Small>{mo.revenue}</Small></Row>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: color.track }}><View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, mo.bps / 100)}%`, backgroundColor: color.red }} /></View>
            </View>
          ))}
        </Card>
      ))}
    </View>
  );
}

/** A fleet supplier's lease (owner/FleetLease). */
export function FleetLeaseCard({ lease }: { lease: FleetLeaseView }) {
  return (
    <View testID="owner-fleet-lease">
      <H2>Fleet lease</H2>
      <Small style={{ marginBottom: space.sm }}>{lease.summary}</Small>
      {lease.cars.map((c) => (
        <Card key={c.vehicle_id}>
          <Text style={type.h3}>{c.name}{c.plate ? ` · ${c.plate}` : ''}</Text>
          <Pair k="Tier" v={c.tier} /><Pair k="Lease a month" v={c.monthly} /><Pair k="On the lease since" v={c.since} /><Pair k="Next payment" v={c.next} />
        </Card>
      ))}
      <Small>{lease.note}</Small>
    </View>
  );
}

/** "We need a little more" (owner/ApplicationTask): the team's question on the application and the owner's answer. */
export function AppTaskCard({ task }: { task: AppTaskView }) {
  const { api } = useApp();
  const { busy, error, act } = useAct();
  const [reply, setReply] = useState('');
  const [sent, setSent] = useState(task.answered);
  return (
    <Card testID="owner-app-task" style={{ borderColor: color.red, borderWidth: 1.5 }}>
      <Kicker>{APP_TASK.kicker(task.number)}</Kicker>
      {sent ? <Notice tone="ok" title={APP_TASK.thanks[0]}>{APP_TASK.thanks[1]}</Notice> : (
        <>
          <Text style={type.h3}>{APP_TASK.title}</Text>
          {task.items.map((i) => <Small key={i}>• {i}</Small>)}
          {task.message ? <Small>{APP_TASK.note} {task.message}</Small> : null}
          <Small>{APP_TASK.how}</Small>
          <Field label={APP_TASK.answer} value={reply} onChangeText={setReply} multiline maxLength={4000} testID="owner-app-answer" />
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button label={busy ? APP_TASK.sending : APP_TASK.send} busy={busy === 'answer'} disabled={!reply.trim()} onPress={() => void act('answer', () => api.call('owner.appAnswer', { params: { id: task.id }, body: { reply } })).then((r) => { if (r.ok) setSent(true); })} testID="owner-app-send" />
        </>
      )}
    </Card>
  );
}

const dollars = (c: number | null) => (c === null ? '' : String(c / 100));
const centsOf = (s: string): number | null | 'bad' => { const t = s.trim(); if (!t) return null; if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return 'bad'; return Math.round(Number(t) * 100); };
/** Price limits (rates/PriceLimitsForm): the lowest and highest daily rate, for every car or one car. */
export function LimitsForm({ limits, vehicleId, inherited }: { limits: Limits; vehicleId?: string; inherited?: string | null }) {
  const { api } = useApp();
  const { busy, error, act, setError } = useAct();
  const [min, setMin] = useState(dollars(limits.min_daily_cents));
  const [max, setMax] = useState(dollars(limits.max_daily_cents));
  const [saved, setSaved] = useState(false);
  const save = () => {
    setSaved(false);
    const a = centsOf(min), b = centsOf(max);
    if (a === 'bad' || b === 'bad') { setError(LIMITS.typeAmount); return; }
    if (a !== null && b !== null && a > b) { setError(LIMITS.minAboveMax); return; }
    void act('limits', () => api.call('owner.priceLimits', { body: { scope: vehicleId ? 'car' : 'owner', vehicle_id: vehicleId, min_daily_cents: a ?? undefined, max_daily_cents: b ?? undefined } })).then((r) => { if (r.ok) setSaved(true); });
  };
  return (
    <View testID="price-limits">
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><Field label={LIMITS.min} value={min} onChangeText={(t) => { setMin(t); setSaved(false); }} keyboardType="decimal-pad" placeholder={LIMITS.noMin} testID="limits-min" /></View>
        <View style={{ flex: 1 }}><Field label={LIMITS.max} value={max} onChangeText={(t) => { setMax(t); setSaved(false); }} keyboardType="decimal-pad" placeholder={LIMITS.noMax} testID="limits-max" /></View>
      </Row>
      {inherited && !min && !max ? <Small>{LIMITS.inherited(inherited)}</Small> : null}
      <Small style={{ marginBottom: space.sm }}>{LIMITS.note}</Small>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {saved ? <Notice tone="ok">{LIMITS.saved}</Notice> : null}
      <Button label={busy ? LIMITS.saving : LIMITS.save} variant="outline" busy={busy === 'limits'} onPress={save} testID="limits-save" />
    </View>
  );
}

/** The documents a car's route asks for (owner-stages/OwnerUploads): a photo with the phone, or a PDF page. */
export function UploadTiles({ vehicleId, tiles, onDone }: { vehicleId: string; tiles: UploadTile[]; onDone: () => void }) {
  const { api } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const upload = async (kind: string, library: boolean) => {
    setBusy(kind); setMsg((m) => ({ ...m, [kind]: { ok: true, text: VEHICLE.uploading } }));
    const shot = await takePhoto({ library });
    if (!shot.ok) { setBusy(null); const p = photoProblem(shot); setMsg((m) => ({ ...m, [kind]: { ok: !p, text: p ?? '' } })); return; }
    const fail = (text: string) => { setBusy(null); setMsg((m) => ({ ...m, [kind]: { ok: false, text } })); };
    try {
      const blob = await fileBlob(shot.shot.uri);
      const slot = await as<{ url: string; headers: Record<string, string>; ticket: string }>(api.call('owner.uploadStart', { params: { id: vehicleId }, body: { kind: kind as never, contentType: 'image/jpeg', size: blob.size } }));
      if (!slot.ok) { fail(slot.message); return; }
      const url = slot.data.url.startsWith('/') ? `${API_URL}${slot.data.url}` : slot.data.url;
      const put = await fetch(url, { method: 'PUT', headers: { ...slot.data.headers, 'content-type': 'image/jpeg' }, body: blob });
      if (!put.ok) { fail('The file did not arrive. Try again.'); return; }
      const done = await api.call('owner.uploadDone', { body: { ticket: slot.data.ticket } });
      if (!done.ok) { fail(done.message); return; }
      setBusy(null); setMsg((m) => ({ ...m, [kind]: { ok: true, text: VEHICLE.uploadReceived } })); onDone();
    } catch { fail('The file did not arrive. Check your connection and try again.'); }
  };
  return (
    <View testID="owner-uploads">
      {tiles.map((t) => (
        <Card key={t.kind} testID={`upload-${t.kind}`}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={[type.h3, { flex: 1 }]}>{t.title}</Text>
            {t.done ? <Badge label={VEHICLE.uploadReceived} tone="ok" /> : null}
          </Row>
          <Small>{t.hint}</Small>
          {msg[t.kind]?.text ? <Notice tone={msg[t.kind]!.ok ? 'ok' : 'bad'}>{msg[t.kind]!.text}</Notice> : null}
          <Row style={{ marginTop: space.sm }}>
            <Button label={t.done ? VEHICLE.addPage : 'Take a photo'} variant={t.done ? 'outline' : 'primary'} busy={busy === t.kind} disabled={!!busy} onPress={() => void upload(t.kind, false)} style={{ flex: 1 }} testID={`upload-${t.kind}-camera`} />
            <Button label="Choose a photo" variant="outline" disabled={!!busy} onPress={() => void upload(t.kind, true)} style={{ flex: 1 }} testID={`upload-${t.kind}-library`} />
          </Row>
        </Card>
      ))}
    </View>
  );
}

const BAR: Record<string, string> = { trip: color.red, upcoming: color.black, past: color.quiet, own: color.okStrong, unavailable: color.line };
/** The six-week timeline (owner/vehicles/BookingsTab): each car a row, each booking a bar; a bar opens nothing on the phone. */
export function Timeline({ t, bare = false }: { t: TimelineView; /** in a card that already has its title */ bare?: boolean }) {
  const Box = bare ? View : Card;
  return (
    <Box testID="owner-timeline">
      {bare ? null : <Text style={type.h3}>{t.title}</Text>}
      <View style={{ marginTop: space.sm, height: 18 }}>
        {t.weeks.map((w) => <Text key={w.label} maxFontSizeMultiplier={1} style={[type.small, { fontSize: 10, position: 'absolute', left: `${w.left}%` }]}>{w.label}</Text>)}
      </View>
      {t.rows.map((r) => (
        <View key={r.vehicle_id} style={{ marginTop: space.sm }}>
          <Small>{r.name}</Small>
          <View style={{ height: 16, borderRadius: radius.badge, backgroundColor: color.track, overflow: 'hidden' }}>
            {r.bars.map((b) => <View key={b.id} accessibilityLabel={b.title} style={{ position: 'absolute', top: 0, bottom: 0, left: `${b.left}%`, width: `${Math.max(1, b.width)}%`, backgroundColor: BAR[b.kind] ?? color.black, borderRadius: 3 }} />)}
            {t.today !== null ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${t.today}%`, width: 2, backgroundColor: color.ink }} /> : null}
          </View>
        </View>
      ))}
      <Wrap style={{ marginTop: space.sm }}>
        {BOOKINGS.key.map(([k, l]) => <Row key={k} style={{ gap: 4 }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: BAR[k] }} /><Small>{l}</Small></Row>)}
      </Wrap>
    </Box>
  );
}

/** Book my own car (owner/OwnerForms OwnBookingForm): the car, the dates, who drives and the owner's responsibility. */
export function OwnBookingForm({ cars, initial }: { cars: Array<{ id: string; name: string }>; initial?: string }) {
  const { api } = useApp();
  const router = useRouter();
  const { busy, error, fieldErrors, act } = useAct();
  const [car, setCar] = useState(initial && cars.some((c) => c.id === initial) ? initial : cars[0]?.id ?? '');
  const [from, setFrom] = useState({ d: '', t: '' });
  const [to, setTo] = useState({ d: '', t: '' });
  const [who, setWho] = useState<'self' | 'other'>('self');
  const [drv, setDrv] = useState({ full_name: '', email: '', mobile: '', date_of_birth: '' });
  const [note, setNote] = useState('');
  const [ack, setAck] = useState(false);
  const [done, setDone] = useState<string | null | undefined>(undefined);
  if (!cars.length) return <Small>{OWN_BOOKING.none}</Small>;
  const today = torontoDay();
  const send = () => void act('own', () => api.call('owner.bookOwn', { body: { vehicle_id: car, pickup: from.d && from.t ? `${from.d}T${from.t}` : '', ret: to.d && to.t ? `${to.d}T${to.t}` : '', note, who, driver: who === 'other' ? drv : undefined, ack } }))
    .then((r) => { if (r.ok) setDone((r.data as { bookingNumber?: string } | null)?.bookingNumber ?? null); });
  if (done !== undefined) return (
    <Notice tone="ok" title={OWN_BOOKING.requested}>
      <Small>{done ? OWN_BOOKING.booking(done) : OWN_BOOKING.soon}</Small>
      {done ? <LinkText label="Your trips" onPress={() => router.push('/trips' as never)} /> : null}
    </Notice>
  );
  return (
    <View testID="own-booking">
      <Small>{OWN_BOOKING.vehicle}</Small>
      <FadeRow tint={color.white} style={{ marginVertical: space.sm }} contentContainerStyle={{ gap: space.sm }}>{cars.map((c) => <Chip key={c.id} label={c.name} on={c.id === car} onPress={() => setCar(c.id)} />)}</FadeRow>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label={OWN_BOOKING.pickup} mode="date" value={from.d} min={today} onChange={(d) => setFrom({ ...from, d })} error={fieldErrors.pickup} testID="own-from" />
        <WhenField label="Time" mode="time" value={from.t} onChange={(t) => setFrom({ ...from, t })} testID="own-from-time" />
      </Row>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label={OWN_BOOKING.ret} mode="date" value={to.d} min={from.d || today} onChange={(d) => setTo({ ...to, d })} error={fieldErrors.ret} testID="own-to" />
        <WhenField label="Time" mode="time" value={to.t} onChange={(t) => setTo({ ...to, t })} testID="own-to-time" />
      </Row>
      <Small>{OWN_BOOKING.who}</Small>
      <Wrap style={{ marginVertical: space.sm }} >
        <Chip label={OWN_BOOKING.me} on={who === 'self'} onPress={() => setWho('self')} />
        <Chip label={OWN_BOOKING.other} on={who === 'other'} onPress={() => setWho('other')} testID="own-who-other" />
      </Wrap>
      {who === 'other' ? (
        <View testID="own-driver">
          <Field label={OWN_BOOKING.name} value={drv.full_name} onChangeText={(x) => setDrv({ ...drv, full_name: x })} error={fieldErrors.driver} autoComplete="name" />
          <Field label={OWN_BOOKING.email} value={drv.email} onChangeText={(x) => setDrv({ ...drv, email: x })} keyboardType="email-address" autoCapitalize="none" />
          <Field label={OWN_BOOKING.phone} value={drv.mobile} onChangeText={(x) => setDrv({ ...drv, mobile: x })} keyboardType="phone-pad" />
          <WhenField label={OWN_BOOKING.dob} mode="date" value={drv.date_of_birth} min="1930-01-01" onChange={(x) => setDrv({ ...drv, date_of_birth: x })} />
          <Small>{OWN_BOOKING.driverNote}</Small>
        </View>
      ) : null}
      <Field label={OWN_BOOKING.note} value={note} onChangeText={setNote} maxLength={500} />
      <Check label={OWN_BOOKING.ack(who === 'other')} on={ack} onChange={setAck} error={fieldErrors.ack} testID="own-ack" />
      <Small style={{ marginBottom: space.sm }}>{OWN_BOOKING.rules(who === 'other')}</Small>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button label={busy ? OWN_BOOKING.sending : OWN_BOOKING.send} busy={busy === 'own'} onPress={send} testID="own-send" />
    </View>
  );
}
