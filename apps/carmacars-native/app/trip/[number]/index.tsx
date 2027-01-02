import { useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { ASK, REQUEST_POINTS, REQUEST_POINTS_INSURER, REQUEST_TITLE, moneyOf } from '@/logic/renter/shared';
import { TripMessages } from '@/ui/renter/messages';
import { RenterTop } from '@/ui/account/top';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Notice, P, Pair, Row, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { CheckinLine, Docs, HeroCard, MoneyCard, NextPanel, OwedList, PickupCountdown, PriceLines, QuickTiles, Section, Todos, Tracker, Vh, useGo } from '@/ui/renter/parts';
import { EtransferBox, TipPicker } from '@/ui/renter/money';
import { InfoReply, RequestNotes, Withdraw } from '@/ui/renter/forms';
import { forgetTrip, useView } from '@/ui/renter/load';
import { Icon } from '@/ui/icons';
import { FoldCard, IconTile } from '@/ui/look';
import { AddToCalendar, Addons, DetailsForm, DriverLink, Protection, PushInvite, SecondaryForm } from '@/ui/renter/booking';
import { DonePanel, TripMoment, useOnce } from '@/ui/renter/moments';
import { OnTheRoad } from '@/ui/renter/on-the-road';
import { BookNowPopup } from '@/ui/renter/book-now';
import { useRateApp } from '@/ui/renter/rate-app';
import { AccidentReport } from '../../account/incident';

// One booking (the site's /account/bookings/[number]), section by section in the site's order: Do this next, the pickup
// countdown, the steps and to-dos, the trip hero, the request notice, the check-in visit, the deposit and balance, a
// change or a question waiting, the walkthrough, Manage your trip, notes, the tip, the accident card, the return
// receipt, add-ons, drivers, changes and extensions, More, messages, documents, then the money card with its price.
const money = (c: number) => moneyOf(c, { cents: true });

export default function TripScreen() {
  const { number, paid, changed, declined, ask } = useLocalSearchParams<{ number: string; paid?: string; changed?: string; declined?: string; ask?: string }>();
  const { api, config } = useApp();
  const go = useGo();
  const v = useView('renter.booking', number);
  const { busy, error, act } = useAct();
  const [priceOpen, setPriceOpen] = useState<boolean | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const m = v.data?.moments;
  // the moments once per booking on this phone, with the site's own keys
  const confirmedFirst = useOnce(`cc-confirmed-${number}`, !!m?.confirmed);
  const doneFirst = useOnce(`cc-trip-done:${number}`, !!m?.done);
  const vaultFirst = useOnce(`cc-vault:${number}`, !!m?.vault);
  useRateApp(doneFirst);
  if (v.loading) return <Screen grouped><Busy label="Loading your trip" shape="cards" /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This trip could not be loaded." />;
  const b = v.data;
  const again = () => { forgetTrip(); v.reload(); };
  const path = (sub = '') => `/account/bookings/${b.number}${sub ? `/${sub}` : ''}`;
  const addToWallet = async () => {
    const r = await act('wallet', () => api.call('trip.wallet', { params: { number } }));
    if (r.ok) await openSite(r.data.url);
  };
  // REQ-1122: Android's Google Wallet: the save page opens in Google's own app
  const addToGoogleWallet = async () => {
    const r = await act('gwallet', () => api.call('trip.googleWallet', { params: { number } }));
    if (r.ok) await Linking.openURL(r.data.url).catch(() => undefined);
  };
  const changeAct = async (id: string) => { const r = await act(`chg-${id}`, () => api.call('renter.changeWithdraw', { params: { number, id } })); if (r.ok) again(); };
  const laterPay = async () => { const r = await act('later', () => api.call('renter.laterPay', { params: { number } })); if (r.ok) { if (r.next) go(r.next); again(); } };
  const balancePay = async () => { const r = await act('balance', () => api.call('renter.balancePay', { params: { number } })); if (r.ok) { if (r.next) go(r.next); again(); } };
  const showPrice = priceOpen ?? b.money.price_open;
  const calendar = b.pickup_countdown ? <AddToCalendar number={b.number} c={b.pickup_countdown.calendar} site={config?.site_url ?? 'https://carmacars.ca'} /> : null;

  return (
    <Screen onRefresh={again} refreshing={v.refreshing} testID="trip" grouped>
      <Stack.Screen options={{ title: b.number }} />
      <RenterTop />
      {v.error ? <Notice tone="warn">{v.error}</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {changed ? <DonePanel testID="changed-panel" title="Booking updated" text="Your booking has the new details. The signed amendment is under Documents, and we emailed you a copy." /> : null}
      {declined ? <DonePanel testID="declined-panel" title="Change declined" text="Your booking stays as it was. We let our team know." /> : null}
      {paid && b.moments.paid_live ? <DonePanel testID="paid-live-panel" title="Paid, thank you" text={b.moments.paid_live} /> : null}
      {b.moments.push ? <PushInvite /> : null}
      <TripMoment kind="receipt" play={!!paid && (b.status === 'confirmed' || b.status === 'on_rent')} />
      <TripMoment kind="confirmed" play={confirmedFirst && !paid} />
      <TripMoment kind="route" play={doneFirst} />
      <TripMoment kind="vault" play={vaultFirst && !doneFirst} />
      {doneFirst ? <DonePanel testID="trip-done" title="Trip complete" text="Thank you for renting with us. Your receipt is below, and a review helps the next renter." /> : null}
      {paid && b.moments.paid ? <DonePanel testID="paid-panel" title="Booking confirmed" text={b.moments.paid} /> : null}

      <NextPanel a={b.next} car={b.hero} />
      <BookNowPopup number={b.number} path={b.book_now} car={b.hero.car} />
      {b.pickup_countdown ? (
        <View testID="pickup-block">
          {b.pickup_countdown.on ? (
            <PickupCountdown until={b.pickup_countdown.until} place={b.pickup_countdown.place} map={b.hero.tiles.find((t) => t.key === 'pickup')?.href}>{calendar}</PickupCountdown>
          ) : <View style={{ alignItems: 'flex-start', marginBottom: space.md }}>{calendar}</View>}
        </View>
      ) : null}
      {b.track ? <Tracker t={b.track}>{b.track.details ? <DetailsBox d={b.track.details} number={b.number} onDone={again} /> : null}</Tracker> : null}
      {b.still_needed ? <Section testID="still-needed"><Todos list={b.still_needed} /></Section> : null}

      <HeroCard h={b.pickup_countdown?.on ? { ...b.hero, clock: null } : b.hero} bare><Small style={{ marginTop: space.md }}>{b.hero.status.blurb}</Small></HeroCard>
      {Platform.OS === 'ios' && config?.wallet && b.wallet.apple ? <Button label="Add to Apple Wallet" variant="dark" onPress={() => void addToWallet()} busy={busy === 'wallet'} testID="add-to-wallet" /> : null}
      {Platform.OS === 'android' && b.wallet.google ? <Button label="Add to Google Wallet" variant="dark" onPress={() => void addToGoogleWallet()} busy={busy === 'gwallet'} testID="add-to-google-wallet" /> : null}

      {b.status === 'on_rent' ? <OnTheRoad number={b.number} back={b.hero.tiles.find((t) => t.key === 'return')?.href ?? null} /> : null}

      {b.request_notice ? (
        <Appear><Notice title={REQUEST_TITLE}>{(b.money.price_note ? REQUEST_POINTS_INSURER : REQUEST_POINTS).map((p) => <P key={p}>{`• ${p}`}</P>)}</Notice></Appear>
      ) : null}
      {b.checkin ? <CheckinLine line={b.checkin} number={b.number} /> : null}

      {b.etransfer ? <EtransferBox s={b.etransfer} title="Send the deposit by e-Transfer" onDone={again} /> : null}
      {b.deposit_owed ? (
        <Section title={`Deposit still owed: ${b.deposit_owed}`} next testID="renter-deposit-owed">
          <P>You have the car, but the deposit hold is not placed yet. It is a hold on your credit card, not a charge, and it is released after the rental. We try your saved card each morning; if that does not work, we send you a secure link by text or email. Tap the link to place the hold, or call us{b.phone ? ` at ${b.phone.display}` : ''}.</P>
        </Section>
      ) : null}
      {b.balance ? (
        <Section title={`Balance due: ${money(b.balance.cents)}`} next testID="renter-balance">
          {b.balance.card_off
            ? <P>Your booking changed, or a charge was added: this is what is still owing. Card payments are paused for a short while: send it by Interac e-Transfer to <Text selectable style={{ fontFamily: font.semi }}>{b.balance.e_transfer_email ?? 'our e-Transfer email'}</Text> with <Text selectable style={{ fontFamily: font.semi }}>{b.number}</Text> as the message, or pay our team in cash.</P>
            : (<>
              <P>Your booking changed, or a charge was added: this is what is still owing. Pay it by card now (the price lines are below), or pay our team by e-Transfer or cash.</P>
              <Button label={`Pay ${money(b.balance.cents)}`} variant="outline" busy={busy === 'balance'} onPress={() => void balancePay()} testID="renter-pay-balance" />
            </>)}
        </Section>
      ) : null}
      {b.owed ? <OwedList rows={b.owed.rows} go={go} busy={busy === 'later'} onLater={() => void laterPay()}
        etransfer={b.owed.card_off ? `by Interac e-Transfer to ${b.owed.e_transfer_email ?? 'our e-Transfer email'} with ${b.number} as the message` : null} /> : null}
      {b.credit ? <View testID="renter-credit"><Notice tone="ok">{b.credit}</Notice></View> : null}
      {b.change_waiting ? (
        <Section title={b.change_waiting.title} next testID="change-waiting">
          <P>{b.change_waiting.note}</P>
          <Button label="Review and answer" onPress={() => go(path('change'))} />
        </Section>
      ) : null}
      {b.questions.length ? (
        <Section title="A question from our team" next testID="questions">
          {b.questions.map((q) => <View key={q.id} style={{ marginBottom: space.md }}><P>{q.question}</P>{q.reply_by ? <Small>{q.reply_by}</Small> : null}<InfoReply number={b.number} id={q.id} onDone={again} /></View>)}
        </Section>
      ) : null}

      {b.walk ? (
        <Section title="Your rental, step by step" testID="walk-card">
          <Row style={{ alignItems: 'flex-start', gap: space.md }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 7, borderColor: b.walk.done ? color.red : color.track, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`${b.walk.done} of ${b.walk.total} steps done`}>
              <Text style={[type.label, { color: color.ink }]}>{b.walk.done}/{b.walk.total}</Text>
            </View>
            <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{b.walk.stage}</Text><Small>Pickup, the walk-around of the car, the road rules and the return, one step at a time.</Small></View>
          </Row>
          <Button label={b.walk.started ? 'Continue' : 'Start the walkthrough'} variant="outline" onPress={() => go(path('walkthrough'))} style={{ marginTop: space.md }} testID="walk-open" />
        </Section>
      ) : null}

      <Section title="Manage your trip" testID="trip-actions">
        <QuickTiles list={b.actions} />
        {b.can_withdraw ? <View style={{ marginTop: space.md }}><Withdraw number={b.number} onDone={again} /></View> : null}
      </Section>

      {b.request_notes ? <Section title="Notes to our team" testID="renter-request-notes"><RequestNotes number={b.number} notes={b.request_notes} /></Section> : null}
      {b.tips ? <TipPicker number={b.number} options={b.tips} source="receipt" onDone={again} /> : null}

      {b.protection ? <Section title="Protection" testID="renter-protection"><Protection number={b.number} x={b.protection} onDone={again} /></Section> : null}

      {b.accident ? (
        <Section title="Accident card" testID="renter-accident">
          <Row style={{ gap: 12, alignItems: 'flex-start', marginBottom: space.md }}><IconTile icon="alert" /><Small style={{ flex: 1 }}>{b.accident.steps[0]}</Small></Row>
          <Button label="Open the digital incident card" variant="outline" onPress={() => go(b.accident!.incident)} testID="incident-card-open" />
          <Button label="Print it" variant="text" onPress={() => go(path('accident-card'))} testID="accident-card-open" />
          {b.accident_report?.on ? <AccidentReport booking={b.id} number={b.number} phone={b.accident_report.phone} /> : null}
        </Section>
      ) : null}
      {b.accident ? (
        <FoldCard icon="shield" title="What to do and your coverage" testID="accident-more" style={{ marginBottom: space.md }}>
          <View accessibilityRole="list" testID="accident-summary">{b.accident.steps.map((s, i) => (
            <Row key={s} style={{ alignItems: 'flex-start', gap: space.sm, marginBottom: 6 }}><Small style={{ width: 18 }}>{`${i + 1}.`}</Small><Small style={{ flex: 1 }}>{s}</Small></Row>))}</View>
          <View testID="accident-summary-coverage" style={{ marginTop: space.sm }}>
            <P><Text style={{ fontFamily: font.semi }}>{b.accident.coverage.title}</Text>{b.accident.coverage.waiting ? ' (waiting for our check)' : ''}</P>
            <Small>{b.accident.coverage.lead}</Small>
            {b.accident.coverage.rows.map(([k, val]) => /^https:\/\//.test(val)
              ? <Row key={k} style={{ justifyContent: 'space-between' }}><Small>{k}</Small><Text style={[type.small, { color: color.red, flexShrink: 1 }]} onPress={() => go(val)}>{val.replace(/^https:\/\/(www\.)?/, '')}</Text></Row>
              : <Pair key={k} k={k} v={val} />)}
          </View>
        </FoldCard>
      ) : null}

      {b.return_receipt ? (
        <Section title="Your return: km and fuel" testID="return-receipt">
          <Small>{b.return_receipt.line}</Small>
          {b.return_receipt.charges.length ? b.return_receipt.charges.map((c) => <Pair key={c.label} k={c.label} v={money(c.amount_cents)} />) : <Small style={{ color: color.muted }}>No extra km or fuel charge.</Small>}
          <Text style={[type.small, { color: color.red, marginTop: space.sm }]} onPress={() => go(path('condition-report'))}>See what was recorded</Text>
        </Section>
      ) : null}

      {b.addon_box ? <Section title="Add-ons" testID="renter-addons"><Addons number={b.number} data={b.addon_box} onDone={again} onPay={() => go(path('addons/pay'))} /></Section> : null}

      {b.drivers.length ? (
        <Section title="Drivers" testID="trip-drivers">
          {b.drivers.map((d) => (
            <View key={d.id} style={{ marginBottom: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink, flexShrink: 1 }]}>{d.name}</Text><Small>{d.role}</Small></Row>
              <Small>{d.line}</Small>
              {b.driver_links.filter((l) => l.driver_id === d.id).map((l) => <DriverLink key={l.signer_id} number={b.number} l={l} />)}
            </View>
          ))}
        </Section>
      ) : null}

      {b.changes.length || b.extensions.length ? (
        <Section title="Changes and extensions" testID="trip-changes">
          {b.changes.map((c) => (
            <View key={c.id} style={{ marginBottom: space.sm }}>
              <P><Text style={{ fontFamily: font.semi }}>Change:</Text> {c.text}</P>
              {c.status === 'proposed' || c.status === 'approved' ? <Button label="Review and answer" onPress={() => go(path('change'))} /> : null}
              {c.status === 'requested' ? <Button label="Withdraw" variant="outline" busy={busy === `chg-${c.id}`} onPress={() => void changeAct(c.id)} /> : null}
            </View>
          ))}
          {b.extensions.map((e) => (
            <View key={e.id} style={{ marginBottom: space.sm }}>
              <P>{e.text}</P>
              {e.approved ? <Button label="Pay for the extension" onPress={() => go(path('extend'))} /> : null}
            </View>
          ))}
        </Section>
      ) : null}

      {b.more ? (
        <Section testID="trip-more">
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(!moreOpen)} testID="trip-more-menu" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
            <IconTile icon="list" /><Text style={[type.body, { fontFamily: font.semi, color: color.ink, flex: 1 }]}>More options for this trip</Text>
            <View style={moreOpen ? { transform: [{ rotate: '180deg' }] } : undefined}><Icon name="down" size={18} tint={color.onDark} /></View>
          </Pressable>
          {moreOpen ? <Appear style={{ marginTop: space.md }}>
            {b.more.secondary ? <View testID="trip-secondary-contact" style={{ marginBottom: space.md }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>Secondary contact</Text><Small style={{ marginBottom: space.sm }}>{b.more.secondary}</Small>
              <SecondaryForm number={b.number} initial={b.secondary} /></View> : null}
            {b.more.rideshare ? <View><Text style={[type.body, { color: color.red }]} onPress={() => go(path('rideshare'))} testID="trip-rideshare-link">Rideshare or delivery documents</Text>
              <Small>For Uber, Lyft, DoorDash, Uber Eats, Instacart and others.</Small></View> : null}
          </Appear> : null}
        </Section>
      ) : null}

      <TripMessages key={ask ?? 'none'} number={b.number} thread={b.thread} prefill={ask ? ASK[ask] : undefined} onSent={again} />

      <Section title="Documents" testID="booking-documents">
        {b.documents.length ? <Docs list={b.documents} /> : <Small style={{ color: color.muted }}>Your agreement, receipts and statements appear here.</Small>}
      </Section>

      <MoneyCard paid={b.money.paid_cents} owing={b.money.owing_cents} none={b.money.none} parts={b.money.parts} pay={b.money.pay}>
        {/* REQ-1171: an insurance replacement request has no price to show */}
        {b.money.price_note ? <Small testID="price-insurer">{b.money.price_note}</Small> : (<>
          <Button label={b.money.price_title} variant="outline" onPress={() => setPriceOpen(!showPrice)} testID="price-details" />
          {showPrice ? <Appear><PriceLines p={b.money.price} /></Appear> : null}</>)}
        {b.money.receipts.length ? <View testID="money-receipts" style={{ marginTop: space.md }}><Text style={[type.eyebrow, { color: color.muted }]}>Receipts</Text><Docs list={b.money.receipts} accent /></View> : null}
      </MoneyCard>
    </Screen>
  );
}

/** "Your details for the agreement", open in the to-do list (the site's Disclosure with the Needed pill). */
function DetailsBox({ d, number, onDone }: { d: import('@/logic/renter/shared').DetailsView; number: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View testID="todo-details" style={{ marginTop: space.md }}>
      <Vh>Complete your details</Vh>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: color.line }}>
        <IconTile icon="pencil" /><Text style={[type.body, { fontFamily: font.semi, color: color.ink, flex: 1 }]}>Your details for the agreement</Text><Text style={[type.label, { color: color.red }]}>Needed</Text>
        <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}><Icon name="down" size={18} tint={color.onDark} /></View>
      </Pressable>
      {open ? <Appear><DetailsForm number={number} d={d} onDone={onDone} /></Appear> : null}
    </View>
  );
}
