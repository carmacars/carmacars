import { useState, type ReactNode } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { targetFor } from '@/logic/links';
import { torontoDay } from '@/logic/format';
import { API_URL, fileBlob, openSite, photoProblem, takePhoto } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Chip, Field, H2, Notice, Pair, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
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
  const { config } = useApp();
  return (href: string) => {
    const t = targetFor(href);
    if (!t) { if (/^https:\/\//.test(href)) void Linking.openURL(href); return; }
    if (t.kind === 'screen') router.push((href.split(/[?#]/)[0] === t.href ? href : t.href) as never);
    else void openSite(t.path, config?.site_url);
  };
}

const TONE: Record<Tone, 'red' | 'ok' | 'dark' | 'muted'> = { live: 'red', ready: 'ok', accent: 'red', service: 'dark', muted: 'muted' };
export const PillBadge = ({ pill }: { pill: Pill }) => (pill.label ? <Badge label={pill.label} tone={TONE[pill.tone]} /> : null);
export const Photo = ({ photo, alt, w, h }: { photo: PhotoView | null; alt: string; w: number | `${number}%`; h: number }) => (photo
  ? <Image source={{ uri: photo.url }} style={{ width: w, height: h, borderRadius: radius.sm, backgroundColor: color.track }} contentFit="cover" accessibilityLabel={photo.alt || alt} />
  : <View style={{ width: w, height: h, borderRadius: radius.sm, backgroundColor: color.track }} />);
export const Kicker = ({ children }: { children: ReactNode }) => <Text style={[type.eyebrow, { color: color.red, marginBottom: 2 }]}>{children}</Text>;
const LinkText = ({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) => (
  <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} testID={testID}><Text style={[type.body, { color: color.red, fontFamily: font.semi }]}>{label}</Text></Pressable>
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
  return (
    <Card testID="owner-path">
      <Kicker>{path.kicker}</Kicker>
      <Text style={type.h3}>{path.label}</Text>
      <Small>{path.note}</Small>
      {path.action ? <Button label={path.action.label} onPress={() => go(path.action!.href)} style={{ marginTop: space.md }} testID="owner-path-action" /> : null}
      <Steps steps={path.steps} />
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
  return (
    <Appear delay={Math.min(index, 6) * 40}>
      <Card onPress={() => router.push(`/owner/vehicles/${car.vehicle_id}` as never)} label={car.name} testID="owner-car" style={{ padding: 0, overflow: 'hidden' }}>
        <Photo photo={car.photo} alt={car.name} w="100%" h={170} />
        <View style={{ padding: space.lg, gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={[type.h3, { flex: 1 }]}>{car.name}</Text>
            <PillBadge pill={car.pill} />
          </Row>
          <Small>{car.meta}</Small>
          {car.badge ? <Badge label={car.badge} tone="muted" /> : null}
          {car.month ? (
            <View style={{ marginTop: space.sm }}>
              <Pair k={CARS.daysRented} v={String(car.month.days)} />
              <Pair k={CARS.bookings} v={String(car.month.bookings)} />
              <Pair k={CARS.rentalCharges} v={car.month.rental} />
            </View>
          ) : null}
          {car.next ? <Pair k={car.next.lead} v={car.next.when} /> : car.noNext ? <Small>{CARS.noneComing}</Small> : null}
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
    <Card testID={testID}>
      {rows.map((b, i) => (
        <View key={b.id} style={{ paddingVertical: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: color.line }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{b.date} · {b.title}</Text>
              <Small>{b.range}</Small>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              {b.amount ? <Text style={type.body}>{b.amount}</Text> : null}
              <Badge label={b.now ? HOME.onRentNow : b.status} tone={b.now ? 'red' : 'muted'} />
            </View>
          </Row>
        </View>
      ))}
    </Card>
  );
}

/** The months bar chart (owner/OwnerMonths): rental charges a month, the current month marked; a month opens its cars. */
export function MonthsChart({ months: all, money, only }: { months: MonthView[]; money: (c: number | null) => string; only?: string }) {
  const router = useRouter();
  // one car's page: that car's share of each month (the payout and statement are the owner's, so not shown)
  const months = only ? all.map((m) => { const c = m.cars.find((x) => x.vehicle_id === only); return { ...m, rental_cents: c?.rental_cents ?? 0, days: c?.days ?? 0, bookings: c?.bookings ?? 0, fees_cents: c?.fees_cents ?? 0, held: 0, payout_cents: null, statement_id: null, cars: [] }; }) : all;
  const [open, setOpen] = useState<string | null>(months.find((m) => m.current)?.key ?? months[months.length - 1]?.key ?? null);
  const top = Math.max(1, ...months.map((m) => m.rental_cents));
  const m = months.find((x) => x.key === open) ?? null;
  if (!months.length) return null;
  return (
    <Card testID="owner-months">
      <Row style={{ alignItems: 'flex-end', height: 120, gap: 4 }}>
        {months.map((x) => (
          <Pressable key={x.key} accessibilityRole="button" accessibilityLabel={`${x.label}: ${money(x.rental_cents)}`} accessibilityState={{ selected: x.key === open }} onPress={() => setOpen(x.key)} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
            <View style={{ width: '70%', height: `${Math.max(3, Math.round((x.rental_cents / top) * 100))}%`, borderRadius: radius.badge, backgroundColor: x.key === open ? color.red : x.current ? color.black : color.line }} />
            <Text style={[type.small, { fontSize: 10 }]}>{x.short}</Text>
          </Pressable>
        ))}
      </Row>
      {m ? (
        <View style={{ marginTop: space.md }}>
          <Text style={type.h3}>{m.label}</Text>
          <Pair k={CARS.rentalCharges} v={money(m.rental_cents)} />
          <Pair k={CARS.daysRented} v={String(m.days)} />
          <Pair k={CARS.bookings} v={String(m.bookings)} />
          {m.fees_cents ? <Pair k="Fees" v={money(m.fees_cents)} /> : null}
          {m.payout_cents !== null ? <Pair k="Payout" v={money(m.payout_cents)} strong /> : null}
          {m.held ? <Small>{m.held} booking{m.held === 1 ? '' : 's'}: amounts on the statement once approved.</Small> : null}
          {m.cars.length > 1 ? m.cars.map((c) => <Pair key={c.vehicle_id} k={c.name} v={`${money(c.rental_cents)} · ${c.days} d`} />) : null}
          {m.statement_id ? <LinkText label="Open the statement" onPress={() => router.push(`/owner/statements/${m.statement_id}` as never)} /> : null}
        </View>
      ) : null}
    </Card>
  );
}

/** The forecast (owner/Forecast): projected occupancy and revenue a car, month by month. */
export function ForecastCard({ f }: { f: ForecastView }) {
  return (
    <View testID="owner-forecast">
      <H2>Forecast</H2>
      <Small style={{ marginBottom: space.sm }}>{f.intro}</Small>
      {f.empty ? <Small>{f.empty}</Small> : null}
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
            <Button label="Choose a photo" variant="ghost" disabled={!!busy} onPress={() => void upload(t.kind, true)} style={{ flex: 1 }} testID={`upload-${t.kind}-library`} />
          </Row>
        </Card>
      ))}
    </View>
  );
}

const BAR: Record<string, string> = { trip: color.red, upcoming: color.black, past: color.quiet, own: color.okStrong, unavailable: color.line };
/** The six-week timeline (owner/vehicles/BookingsTab): each car a row, each booking a bar; a bar opens nothing on the phone. */
export function Timeline({ t }: { t: TimelineView }) {
  return (
    <Card testID="owner-timeline">
      <Text style={type.h3}>{t.title}</Text>
      <View style={{ marginTop: space.sm, height: 14 }}>
        {t.weeks.map((w) => <Text key={w.label} style={[type.small, { fontSize: 10, position: 'absolute', left: `${w.left}%` }]}>{w.label}</Text>)}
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
    </Card>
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
      <Wrap style={{ marginVertical: space.sm }}>{cars.map((c) => <Chip key={c.id} label={c.name} on={c.id === car} onPress={() => setCar(c.id)} />)}</Wrap>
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
