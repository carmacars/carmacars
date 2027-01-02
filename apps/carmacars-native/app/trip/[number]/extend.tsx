import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { minutesToClock, moneyOf, shortDate, torontoParts, whenTo as when, type ExtendOutcome, type ExtOffers } from '@/logic/renter/shared';
import { RenterTop } from '@/ui/account/top';

// the site's money on this page: always with cents ($0.00)
const money = (c: number | null | undefined) => moneyOf(c ?? 0, { cents: true });
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Field, H1, Notice, P, Pair, Row, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { WhenField } from '@/ui/inputs';
import { Section, useGo } from '@/ui/renter/parts';
import { PayOffline } from '@/ui/renter/money';
import { forgetTrip, useView } from '@/ui/renter/load';

// Extend your rental (the site's /account/bookings/[number]/extend): a request waiting, an approved extension to pay
// (card on file, another card, or e-Transfer when card payments are off), the one-tap offers with their prices and
// savings, or another date and time priced first and then asked for. Every number comes from the server.
const at = (iso: string) => { const p = torontoParts(iso); return `${shortDate(p.date)}, ${minutesToClock(p.minutes)}`; };
const brand = (b: string) => (b ? b.charAt(0).toUpperCase() + b.slice(1) : 'Card');
const late = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} minutes`);

export default function Extend() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.extend', number);
  if (v.loading) return <Screen grouped><Busy label="Loading the extension" /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const e = v.data;
  const again = () => { forgetTrip(); v.reload(); };
  const open = e.approved;
  return (
    <Screen grouped testID="extend" onRefresh={again} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${e.number}` }} />
      <RenterTop />
      <H1>Extend your rental</H1>
      <P>{e.discount}Your return: {when(e.return_at)}</P>
      <Section title={e.status === 'approved' ? 'Pay for your extension' : open ? 'Your request' : 'How much longer do you need?'} testID="extend-panel">
        {open && e.status === 'requested' ? <><P>You asked to return on {when(open.new_return_at)} ({money(open.total_cents)}). {e.waits ?? 'Our team is looking at it now. You pay here as soon as it is approved.'}</P><Again number={e.number} id={open.id} asked onDone={again} /></>
          : open && e.status === 'approved' && e.offline ? <><PayOffline email={e.offline.email} directDeposit={null} reference={e.number} amount={e.offline.amount} title="Pay for your extension by e-Transfer or direct deposit" testID="extend-pay-offline" />{open.rolling ? null : <Again number={e.number} id={open.id} onDone={again} />}</>
          : open && e.status === 'approved' ? <PayApproved number={e.number} approved={open} hasCard={e.has_card} onDone={again} />
          : e.offers ? <Offers data={e.offers} onDone={again}><Custom e={e} onDone={again} folded /></Offers>
          : <>{e.message ? <Small>{e.message}</Small> : null}<Custom e={e} onDone={again} /></>}
      </Section>
    </Screen>
  );
}

/** Asked for or approved, and not paid: take it back and choose again (one open extension at a time). */
function Again({ number, id, asked = false, disabled = false, onDone }: { number: string; id: string; asked?: boolean; disabled?: boolean; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const back = async () => { const r = await a.act('back', () => api.call('renter.extendWithdraw', { params: { number, id } })); if (r.ok) onDone(); };
  return (
    <>
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label={a.busy ? 'One moment' : asked ? 'Take back this request' : 'Choose another length'} variant="ghost" busy={!!a.busy} disabled={disabled} onPress={() => void back()} testID="extend-again" />
    </>
  );
}

function PayApproved({ number, approved, hasCard, onDone }: { number: string; approved: { id: string; total_cents: number; new_return_at: string; rolling?: boolean }; hasCard: boolean; onDone: () => void }) {
  const { api } = useApp();
  const go = useGo();
  const a = useAct();
  const [paid, setPaid] = useState(false);
  const pay = async () => { const r = await a.act('pay', () => api.call('trip.extendPay', { params: { number, id: approved.id } })); if (r.ok) { setPaid(true); onDone(); } };
  const link = async () => { const r = await a.act('link', () => api.call('renter.extendLink', { params: { number, id: approved.id } })); if (r.ok) go(r.data.url); };
  return (
    <View>
      <P>Your extension to <Text style={{ fontFamily: font.semi }}>{when(approved.new_return_at)}</Text> is approved. Pay {money(approved.total_cents)} to confirm it.</P>
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      {paid ? <Notice tone="ok">Paid. Your new return time is confirmed.</Notice> : (<>
        {hasCard ? <Button label={a.busy === 'pay' ? 'Paying' : `Pay ${money(approved.total_cents)} with your card on file`} busy={a.busy === 'pay'} disabled={!!a.busy} onPress={() => void pay()} testID="pay-extension" /> : null}
        <Button label={a.busy === 'link' ? 'Opening' : hasCard ? 'Pay with another card' : `Pay ${money(approved.total_cents)} by card`} variant={hasCard ? 'ghost' : 'primary'} busy={a.busy === 'link'} disabled={!!a.busy} onPress={() => void link()} testID="extend-pay-link" />
        {approved.rolling ? null : <Again number={number} id={approved.id} disabled={!!a.busy} onDone={onDone} />}
      </>)}
    </View>
  );
}

function Offers({ data, onDone, children }: { data: ExtOffers; onDone: () => void; children: React.ReactNode }) {
  const { api, config } = useApp();
  const go = useGo();
  const router = useRouter();
  const shown = data.options.filter((o) => !o.fallback_to);
  const cheaperThan = data.options.filter((o) => o.fallback_to).map((o) => o.label);
  const [pick, setPick] = useState(shown.find((o) => o.available)?.code ?? '');
  const a = useAct();
  const [done, setDone] = useState<ExtendOutcome | null>(null);
  const [another, setAnother] = useState(false);
  const o = shown.find((x) => x.code === pick);
  const $ = money;
  const run = async () => {
    if (!o) return;
    const r = await a.act('go', () => api.call('renter.extendOption', { params: { number: data.booking_number }, body: { option: o.code as never } }));
    if (!r.ok) return;
    setDone(r.data);
    if (r.data.state === 'link' && r.data.url) go(r.data.url); else onDone();
  };
  const link = async () => { const r = await a.act('link', () => api.call('renter.extendLink', { params: { number: data.booking_number, id: done?.extensionId ?? '' } })); if (r.ok) go(r.data.url); };

  if (done && (done.state === 'paid' || done.state === 'requested')) return (
    <Appear><View testID="extend-done">
      <Text style={[type.eyebrow, { color: color.red }]}>{done.state === 'paid' ? 'Extended' : 'Request sent'}</Text>
      <Text style={type.h2}>{at(done.newReturnAt)}</Text>
      <P>{done.state === 'paid' ? `Paid ${$(done.totalCents)}. Your new return time is confirmed, and the reminders follow it.` : 'Your extension page says what it waits for. You pay there as soon as it is approved. Until then your return time stays as it was.'}</P>
      <Button label="Back to the booking" onPress={() => router.replace(`/trip/${data.booking_number}` as never)} />
    </View></Appear>
  );
  return (
    <View>
      {data.late && data.late.minutes > 0 ? <Notice tone="warn" title={`You are ${late(data.late.minutes)} past your return time`}>Late charges so far: {$(data.late.owed_cents)} before HST. They stay owed until an extension is paid. Each option below counts from your original return time.</Notice> : null}
      {data.available_until_text ? <Small>{data.available_until_text}</Small> : null}
      {data.per_day_cents ? <Small>Each added day: <Text style={{ fontFamily: font.semi }}>{$(data.per_day_cents)}</Text>, your booking's price a day with its fees and HST included. Delivery is not charged again. A few hours cost the hourly rate, never more than a day.</Small> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginVertical: space.md }} accessibilityRole="radiogroup">
        {shown.map((x) => {
          const on = pick === x.code;
          const save = x.available && x.save_pct > 0 && (x.regular_total_cents ?? 0) > (x.total_cents ?? 0);
          return (
            <Pressable key={x.code} disabled={!x.available || !!a.busy} onPress={() => setPick(x.code)} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !x.available }} testID={`extend-opt-${x.code}`}
              style={[{ width: '48%', flexGrow: 1, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: on ? color.red : color.line, backgroundColor: on ? color.redSoft : color.white, opacity: x.available ? 1 : 0.55 }]}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{x.label}</Text>
              <Small>Until {at(x.new_return_at)}</Small>
              {x.available ? (<Row style={{ flexWrap: 'wrap', gap: space.xs }}>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{x.total_cents ? $(x.total_cents) : 'Call us for the price'}</Text>
                {data.per_day_cents && x.days > 1 && x.days * data.per_day_cents === x.total_cents ? <Small>{x.days} x {$(data.per_day_cents)}</Small> : null}
                {save ? <Text style={[type.small, { textDecorationLine: 'line-through', color: color.muted }]} accessibilityLabel={`Regular price ${$(x.regular_total_cents)}`}>{$(x.regular_total_cents)}</Text> : null}
              </Row>) : <Small>{x.reason}</Small>}
              {save ? <Text style={[type.small, { color: color.red, fontFamily: font.semi }]}>You save {x.save_pct}%</Text> : null}
              {x.available && x.total_cents && x.code === '1d' && cheaperThan.length ? <Small>Costs less than being {cheaperThan.at(-1)} late</Small> : null}
            </Pressable>
          );
        })}
      </View>
      {o?.available && o.late_cost_cents ? <Small>Being {o.label} late would cost {$(o.late_cost_cents)}{data.per_day_cents && o.late_cost_cents >= data.per_day_cents ? ' (the late fee and an extra day of rental)' : ' in late fees'}.</Small> : null}
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      {done?.state === 'link' ? <Small>Approved. Opening the secure payment page.</Small> : null}
      {done?.state === 'approved' ? (
        <View testID="extend-declined">
          <Notice tone="bad">{done.message ?? 'The card was not charged.'} Your extension to {at(done.newReturnAt)} is approved: pay with another card.</Notice>
          <Button label={a.busy === 'link' ? 'Opening' : `Pay ${$(done.totalCents)} with another card`} busy={a.busy === 'link'} onPress={() => void link()} testID="extend-pay-link" />
        </View>
      ) : null}
      {o?.available && !done && !(o.total_cents ?? 0) ? <>
        <Notice tone="warn">This option has no price yet. Call us and we extend it for you.</Notice>
        {config?.phone ? <Button label="Call us" onPress={() => void Linking.openURL(`tel:${config.phone}`).catch(() => undefined)} testID="extend-call" /> : null}
      </> : null}
      {o?.available && !done && (o.total_cents ?? 0) > 0 ? (
        <View>
          <Button label={a.busy ? 'Working' : data.card ? `Pay ${$(o.total_cents)} with ${brand(data.card.brand)} ending ${data.card.last4}` : `Pay ${$(o.total_cents)} by card`} busy={!!a.busy} onPress={() => void run()} testID="extend-pay" />
          <Small><Text style={{ fontFamily: font.semi }}>New return: {at(o.new_return_at)}</Text>{data.per_day_cents && o.days > 0 && o.pricing !== 'short' ? ` (${o.days} ${o.days === 1 ? 'day' : 'days'} at ${$(data.per_day_cents)} a day: ${$(o.total_cents)})` : ''}</Small>
          <Small style={{ color: color.muted, marginBottom: space.md }}>HST included. Approved at once when the car is available; otherwise our team confirms it first and nothing is charged until then.{data.card ? '' : ' You enter the card on the secure card page.'}</Small>
        </View>
      ) : null}
      <Button label="Another date and time" variant="outline" onPress={() => setAnother(!another)} testID="extend-custom" />
      {another ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** Another date and time: price it first, then ask (the site's ExtendForm). */
function Custom({ e, onDone }: { e: { number: string; return_date: string; return_time: string }; onDone: () => void; folded?: boolean }) {
  const { api } = useApp();
  const a = useAct();
  const [day, setDay] = useState(e.return_date);
  const [time, setTime] = useState(e.return_time);
  const [note, setNote] = useState('');
  const [p, setP] = useState<Record<string, unknown> | null>(null);
  const [sent, setSent] = useState(false);
  const newReturn = `${day}T${time}`;
  const n = (k: string) => (typeof p?.[k] === 'number' ? (p[k] as number) : 0);
  const price = async () => { setP(null); const r = await a.act('preview', () => api.call('trip.extendPreview', { params: { number: e.number }, body: { newReturn } })); if (r.ok) setP(r.data as Record<string, unknown>); };
  const ask = async () => { const r = await a.act('ask', () => api.call('trip.extend', { params: { number: e.number }, body: { newReturn, note: note.trim() || undefined } })); if (r.ok) { setSent(true); onDone(); } };
  if (sent) return <Notice tone="ok" title="Extension requested">It is approved at once when the car is available; otherwise we confirm it shortly. Once approved, you pay here.</Notice>;
  const problems = p && (p.ok === false || (Array.isArray(p.problems) && p.problems.length)) ? String(p.message ?? (p.problems as Array<{ message: string }>).map((x) => x.message).join(' ')) : null;
  return (
    <View>
      <Text style={[type.label, { marginBottom: space.xs }]}>New return date and time</Text>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label="Date" mode="date" value={day} min={e.return_date} onChange={(x) => { setDay(x); setP(null); }} testID="new-day" />
        <WhenField label="Time" mode="time" value={time} onChange={(x) => { setTime(x); setP(null); }} />
      </Row>
      <Button label={a.busy === 'preview' ? 'Pricing' : 'See the price'} variant="outline" busy={a.busy === 'preview'} onPress={() => void price()} testID="preview" />
      {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
      {problems ? <Notice tone="warn">{problems}</Notice> : null}
      {p && p.ok !== false ? (<Appear>
        {n('per_day_cents') ? <Small><Text style={{ fontFamily: font.semi }}>{money(n('per_day_cents'))} a day</Text>, the price a day of your booking with its fees and HST included{n('added_whole_days') ? `: ${n('added_whole_days')} added ${n('added_whole_days') === 1 ? 'day' : 'days'}` : ''}{n('added_part_hours') ? `${n('added_whole_days') ? ' and' : ':'} ${n('added_part_hours')} ${n('added_part_hours') === 1 ? 'hour' : 'hours'} at the hourly rate, never more than a day` : ''}. Total to pay: <Text style={{ fontFamily: font.semi }}>{money(n('total_cents'))}</Text>, HST included.</Small>
          : p.same_rate ? <Small>Same rate as the booked period.</Small> : null}
        <View testID="preview-lines" style={{ marginVertical: space.sm }}>
          {((p.lines ?? []) as Array<{ label?: string; description?: string; amount_cents: number }>).map((l, i) => <Pair key={i} k={l.description ?? l.label ?? ''} v={money(l.amount_cents)} />)}
          <Pair k="HST" v={money(n('hst_cents'))} />
          <Pair k={`To pay for ${n('new_days')} days in total`} v={money(n('total_cents'))} strong />
        </View>
        <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} multiline />
        <Button label={a.busy === 'ask' ? 'Sending' : 'Request extension'} busy={a.busy === 'ask'} onPress={() => void ask()} testID="ask" />
      </Appear>) : null}
    </View>
  );
}
