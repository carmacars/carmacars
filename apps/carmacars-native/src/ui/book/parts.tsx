import { WEEKDAY } from '@/ui/layout';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { SearchList } from '@/ui/search-list';
import { Bullets } from '@/ui/bullets';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, Platform, View } from 'react-native';
import { Modal } from '@/ui/modal';
import type { BookResponses } from '@/logic/book/web';
import { CAL, CHOICE, DATE_RANGE, instantWhyNot, REQUEST_ONE_LINE, REQUEST_POINTS, REQUEST_POINTS_INSURER, REQUEST_TITLE, WIZ, type BookHow } from '@/logic/book/web';
import { clock, diffDays, longDate, monthAdd, monthCells, monthTitle, shortDate, SLOTS } from '@/logic/book/dates';
import { pickDay, type DayInfo } from '@/logic/book/pick';
import { COLOR } from '@/shared';
import { TOUCH, color, font, radius, space, textSize, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { FoldCard, RAISED } from '@/ui/look';
import { Button, Notice, useReducedMotion } from '@/ui/kit';
import { Pop, SlidePill } from '@/ui/moves';

// The parts the car page and the request form share: the calendar of free days, the time list, the estimate with its
// running total, the "request, not a booking" callout, the sent moment and a pill choice.

/** The website's calendar (features/calendar/Calendar.tsx): one month, taken days crossed out on a hatch, part days half
 *  marked, today dotted, the pickup and return in red with the days between; the status line says what was picked or
 *  why not, and the legend sits under it. */
export function Calendar({ min, days, maxDays, from, to, onChange, hideTaken = false, months = 1 }: { min: string; days: Record<string, DayInfo>; maxDays: number; from: string; to: string;
  onChange: (v: { from: string; to: string }) => void; hideTaken?: boolean; months?: 1 | 2 }) {
  const [view, setView] = useState((from || min).slice(0, 7));
  const [say, setSay] = useState<{ text: string; bad: boolean }>(() => {
    if (!from || !to) return { text: '', bad: false };
    const n = Math.max(1, diffDays(from, to));
    return { text: `${shortDate(from)} to ${shortDate(to)}, ${n} ${n === 1 ? 'day' : 'days'}.`, bad: false };
  });
  const map = hideTaken ? {} : days;
  const first = view <= min.slice(0, 7);
  const tap = (iso: string) => {
    const r = pickDay(iso, { from, to }, { min, maxDays, days: map });
    setSay({ text: r.say, bad: r.bad });
    if (!r.bad) onChange({ from: r.from, to: r.to });
  };
  return (
    <View>
      <View style={s.calHead}>
        <Pressable accessibilityRole="button" accessibilityLabel={CAL.prev} disabled={first} onPress={() => setView(monthAdd(view, -1))} style={[s.icon, first && { opacity: 0.35 }]}><Icon name="prev" size={18} tint={color.ink} /></Pressable>
        <Text accessibilityLiveRegion="polite" style={s.calTitle}>{months === 2 ? `${monthTitle(view).split(' ')[0]} and ${monthTitle(monthAdd(view, 1)).split(' ')[0]}` : monthTitle(view)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={CAL.next} onPress={() => setView(monthAdd(view, 1))} style={s.icon}><Icon name="next" size={18} tint={color.ink} /></Pressable>
      </View>
      {Array.from({ length: months }, (_, mi) => monthAdd(view, mi)).map((m) => (
        <View key={m} style={{ marginBottom: months === 2 ? space.lg : 0 }}>
          <Text style={s.monthName}>{monthTitle(m)}</Text>
          <View style={s.grid}>
            {CAL.dow.map((d) => <Text key={d} style={s.dow}>{d}</Text>)}
            {monthCells(m).map((iso, i) => {
              if (!iso) return <View key={`b${i}`} style={s.cell} />;
              const info = map[iso];
              const past = iso < min;
              const start = iso === from; const end = !!to && iso === to;
              const inside = !!from && !!to && iso > from && iso < to;
              const full = !past && !!info?.full;
              return (
                <View key={iso} style={s.cell}>
                  <Pressable onPress={() => tap(iso)} disabled={past} accessibilityRole="button"
                    accessibilityLabel={`${longDate(iso)}${past ? ', in the past' : full ? ', not available' : info?.text ? `, partly available, ${info.text}` : ''}${start ? ', pickup date' : ''}${end ? ', return date' : ''}`}
                    accessibilityState={{ selected: start || end, disabled: past || full }}
                    style={({ pressed }) => [s.day, full && s.booked, inside && { backgroundColor: color.redLine, borderRadius: 0 },
                      (start || end) && { backgroundColor: color.red }, start && !end && to ? s.startR : null, end && !start ? s.endR : null,
                      pressed && !past && !full && { transform: [{ scale: 0.92 }] }]}>
                    {info && !info.full && !past ? <View style={s.partMark} /> : null}
                    <Text style={[s.dayT, past && { color: GREY[400] }, full && { color: GREY[500], textDecorationLine: 'line-through' }, (start || end) && { color: color.white, fontFamily: font.semi }]}>{Number(iso.slice(8))}</Text>
                    {iso === min ? <View style={[s.today, (start || end) && { backgroundColor: color.white }]} /> : null}
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ))}
      <Text accessibilityLiveRegion="polite" style={[s.status, say.bad && { color: color.red, fontFamily: font.semi }]}>{say.text}</Text>
      <View style={s.legend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {CAL.legend.map((l, i) => (
          <View key={l} style={s.legendItem}>
            <View style={[s.key, i === 0 && { backgroundColor: color.red }, i === 1 && { backgroundColor: GREY[200], borderWidth: 1, borderColor: GREY[300] },
              i === 2 && { borderWidth: 1, borderColor: GREY[300], overflow: 'hidden' }, i === 3 && { borderWidth: 1.5, borderColor: color.black }]}>
              {i === 2 ? <View style={s.keyHalf} /> : null}
            </View>
            <Text style={s.legendT}>{l}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The website's date range field (features/calendar/DateRange.tsx): Pickup date and Return date side by side, each
 *  "Add date" until picked; either opens the calendar in a bottom sheet with Clear dates and Done. */
export function DateRange({ from, to, min, maxDays, days = {}, onChange, error, small = false, testID }: { from: string; to: string; min: string; maxDays: number;
  days?: Record<string, DayInfo>; onChange: (v: { from: string; to: string }) => void; error?: string; small?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View testID={testID}>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        {(['from', 'to'] as const).map((k) => {
          const v = k === 'from' ? from : to;
          const label = k === 'from' ? DATE_RANGE.pickupDate : DATE_RANGE.returnDate;
          return (
            <View key={k} style={{ flex: 1, gap: 6 }}>
              <Text style={[type.label, !small && { fontSize: textSize.sub }]}>{label}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${v ? shortDate(v) : DATE_RANGE.addDate}`} onPress={() => setOpen(true)} testID={testID ? `${testID}-${k}` : undefined}
                style={({ pressed }) => [s.datefield, small && { minHeight: 46 }, !!error && { borderColor: color.red, borderWidth: 2 }, pressed && { borderColor: color.black }]}>
                <Text style={[type.body, { color: v ? color.black : color.muted, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{v ? shortDate(v) : DATE_RANGE.addDate}</Text>
                <CalIcon />
              </Pressable>
            </View>
          );
        })}
      </View>
      {error ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, fontFamily: font.semi, marginTop: 6 }]}>{error}</Text> : null}
      <Sheet open={open} onClose={() => setOpen(false)} label={DATE_RANGE.dialog}
        footer={<View style={s.popFoot}>
          <Pressable hitSlop={4} accessibilityRole="button" onPress={() => onChange({ from: '', to: '' })} style={s.quiet}><Text style={[type.button, { color: color.ink }]}>{DATE_RANGE.clear}</Text></Pressable>
          <Pressable hitSlop={4} accessibilityRole="button" onPress={() => setOpen(false)} style={s.done} testID={testID ? `${testID}-done` : undefined}><Text style={[type.button, { color: color.white }]}>{DATE_RANGE.done}</Text></Pressable>
        </View>}>
        <Calendar min={min} days={days} maxDays={maxDays} from={from} to={to} onChange={onChange} />
      </Sheet>
    </View>
  );
}
/** The small calendar drawn in the website's date field. */
function CalIcon() {
  return (
    <View style={s.calIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={s.calIconTop} /><View style={[s.calIconRing, { left: 3 }]} /><View style={[s.calIconRing, { right: 3 }]} />
    </View>
  );
}

/** The website's segmented control (.seg): two or three choices in a pill track, the chosen one black. */
export function Seg<T extends string>({ label, options, value, onChange }: { label?: string; options: ReadonlyArray<readonly [T, string]>; value: T; onChange: (v: T) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {label ? <Text style={[type.label, { marginBottom: 6 }]}>{label}</Text> : null}
      <View style={s.seg}>
        <SlidePill at={options.findIndex(([v]) => v === value)} of={options.length} pad={3} gap={3} style={s.segOn} />
        {options.map(([v, l]) => (
          <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)}
            style={({ pressed }) => [s.segItem, pressed && v !== value && { opacity: 0.6 }]}>
            <Text style={[s.segT, v === value && { color: color.white }]} numberOfLines={2}>{l}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** A time from the website's half-hour list, in a sheet. */
export function TimeSelect({ label, value, onChange, small = false }: { label: string; value: string; onChange: (v: string) => void; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1 }}>
      <Text style={[type.label, { marginBottom: 6 }, !small && { fontSize: textSize.sub }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${clock(value)}`} onPress={() => setOpen(true)} style={[s.select, small && { minHeight: 46 }]}><Text style={[type.body, { color: color.black }]}>{clock(value)}</Text><Chevron /></Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <SearchList items={SLOTS} find={clock}>{(t) => <Choice label={clock(t)} on={t === value} onPress={() => { onChange(t); setOpen(false); }} />}</SearchList>
      </Sheet>
    </View>
  );
}

/** The website's select arrow (a chevron drawn in the field). */
export const Chevron = () => <View style={s.chev} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;

/** A list of choices in a bottom sheet over a dimmed page (the website's phone filters and selects). */
export function Sheet({ open, onClose, title, label, children, footer }: { open: boolean; onClose: () => void; title?: string; label?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flexShrink: 1 }}>
        <View style={s.sheet} accessibilityViewIsModal accessibilityLabel={label ?? title}>
          <View style={s.grip} />
          {title ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm }}>
              <Text accessibilityRole="header" style={type.h2}>{title}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title.toLowerCase()}`} hitSlop={10} style={s.icon}><Icon name="close" size={22} /></Pressable>
            </View>) : null}
          <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
/** A list item as the website's <li> draws it: a small dot (or a tick for the trust lines), then the text. */
export function Item({ children, tick = false, tone = color.ink, style }: { children: ReactNode; tick?: boolean; tone?: string; style?: object }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
      {tick ? <View style={[s.tick, { borderColor: tone === color.white ? color.redOnInk : color.red }]} /> : <View style={[s.dot, { backgroundColor: tone }]} />}
      <Text style={[type.small, { color: tone, flex: 1 }, style]}>{children}</Text>
    </View>
  );
}
/** One choice of a list: a tile, black when chosen (the website's .option and filter chips). */
export function Choice({ label, body, on, onPress, disabled, testID }: { label: string; body?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={body ? `${label}. ${body}` : label} disabled={disabled} onPress={onPress}
      style={[s.option, on && { borderColor: color.black, backgroundColor: color.field }, disabled && { opacity: 0.5 }]}>
      <View style={[s.radio, on && { borderColor: color.red }]}>{on ? <Pop style={s.radioIn} /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{label}</Text>
        {body ? <Text style={type.small}>{body}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A price that runs from its last value to the new one in 280 ms (the website's Tween); still with Reduce Motion. */
export function Tween({ text, cents, style }: { text: string; cents: number; style?: object }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(cents);
  const was = useRef(cents);
  useEffect(() => {
    const start = was.current; was.current = cents;
    if (start === cents || reduce) { setShown(cents); return; }
    const t0 = Date.now(); let raf = 0;
    const step = () => { const k = 1 - Math.pow(1 - Math.min(1, (Date.now() - t0) / 280), 3); setShown(Math.round(start + (cents - start) * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [cents, reduce]);
  const money = `$${(shown / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return <Text style={[type.h2, { fontVariant: ['tabular-nums'] }, style]} accessibilityLabel={text}>{shown === cents ? text : money}</Text>;
}

type QuoteView = BookResponses['book.quote'];
/** The estimate (features/booking/Estimate.tsx): the server's lines in the website's words, the total, the deposit and km. */
export function Estimate({ words, rates, q, loading, dated, onAddDays }: { words: Record<"empty" | "checkTimes" | "noPrice" | "noPriceBody" | "plan" | "planNote" | "total" | "totalNote" | "deposit" | "km" | "pickup" | "return", string>; rates: Array<[string, string]>; q: QuoteView | null; loading: boolean; dated: boolean; onAddDays?: (n: number) => void }) {
  if (!dated) return (
    <View>
      <Text style={[type.body, { marginBottom: space.sm }]}>{words.empty}</Text>
      {rates.map(([k, v]) => <Row key={k} k={k} v={v} />)}
    </View>
  );
  return (
    <View accessibilityLiveRegion="polite">
      {q?.problem ? <Notice tone="warn" title={words.checkTimes}>{q.problem}</Notice> : null}
      {q ? (
        <View style={s.dates}>
          <View style={{ flex: 1 }}><Text style={type.small}>{words.pickup}</Text><Text style={type.h3}>{q.dates.from}</Text><Text style={type.small}>{q.dates.tf}</Text></View>
          <View style={{ flex: 1 }}><Text style={type.small}>{words.return}</Text><Text style={type.h3}>{q.dates.to}</Text><Text style={type.small}>{q.dates.tt}</Text></View>
          {q.dates.days !== null ? <View style={{ alignItems: 'center' }}><Text style={[type.h1, { marginBottom: 0 }]}>{q.dates.days}</Text><Text style={type.small}>{q.dates.unit ?? (q.dates.days === 1 ? 'day' : 'days')}</Text></View> : null}
        </View>
      ) : null}
      {q?.error ? <Notice tone="warn" title={words.noPrice}>{words.noPriceBody}</Notice> : null}
      {(q?.quote?.problems ?? []).map((p) => <Notice key={p.code} tone="warn">{p.message}</Notice>)}
      {!q && loading ? <View style={{ height: 120, borderRadius: radius.md, backgroundColor: color.field }} /> : null}
      {q?.quote ? (
        <View style={{ opacity: loading ? 0.6 : 1 }}>
          {q.lines.map((l, i) => <Row key={i} k={l.k} note={l.note} v={l.amount} />)}
          {q.nudge ? <View style={s.nudge} accessibilityRole="summary" testID="estimate-upsell"><Text style={[type.small, { color: color.ink }]}>{q.nudge.text}</Text>{onAddDays ? <Button label={q.nudge.button} variant="outline" onPress={() => onAddDays(q.nudge!.addDays)} testID="estimate-upsell-add" /> : null}</View> : null}
          {q.plan ? <Row k={words.plan} note={words.planNote} v={q.plan} /> : null}
          <Row k={`HST`} v={q.hst} />
          <View style={s.total}>
            <View style={{ flex: 1 }}><Text style={[type.h3]}>{words.total}</Text><Text style={type.small}>{words.totalNote}</Text></View>
            <Tween text={q.total} cents={q.quote.total_cents} />
          </View>
          {q.deposit ? <Row k={words.deposit} v={`${q.deposit} (${q.depositHow})`} /> : null}
          {q.km ? <Row k={words.km} v={q.km} note={q.kmAfter ?? undefined} /> : null}
        </View>
      ) : null}
    </View>
  );
}
function Row({ k, v, note }: { k: string; v: string; note?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line }}>
      <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{k}</Text>{note ? <Text style={type.small}>{note}</Text> : null}</View>
      <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'], textAlign: 'right', flexShrink: 1 }]}>{v}</Text>
    </View>
  );
}

/** REQ-NOTBOOKING: "This is a request, not a booking" (features/booking/RequestNotice.tsx). */
export function RequestNotice({ line = false, insurer = false }: { line?: boolean; insurer?: boolean }) {
  const points = insurer ? REQUEST_POINTS_INSURER : REQUEST_POINTS;
  if (line) return <Text style={[type.small, { color: color.ink, marginVertical: space.sm }]}><Text style={{ fontFamily: font.semi }}>Estimate, not final.</Text> {REQUEST_ONE_LINE}</Text>;
  return (
    <FoldCard icon="info" title={REQUEST_TITLE} sub={points[0]} style={{ marginBottom: 12, marginTop: 2 }}>
      <Bullets items={points.slice(1)} textStyle={{ fontSize: textSize.sub, lineHeight: 21, color: color.ink }} style={{ gap: space.sm }} />
    </FoldCard>
  );
}

/** The "sent" moment (features/motion/Moment.tsx): on a dim scrim a paper plane pops, then whooshes away, then it fades;
 *  about 1.5 seconds. With Reduce Motion it does not play. */
export function SentMoment() {
  const reduce = useReducedMotion();
  const [on, setOn] = useState(true);
  const pop = useRef(new Animated.Value(0)).current;
  const fly = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduce) { setOn(false); return; }
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, speed: 14, bounciness: 10, useNativeDriver: true }),
      Animated.delay(250),
      Animated.timing(fly, { toValue: 1, duration: 520, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true })
    ]).start(() => setOn(false));
  }, [reduce, pop, fly, fade]);
  if (!on) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.moment, { opacity: fade }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.Text style={{ fontSize: 72, color: color.white, transform: [{ scale: pop }, { translateX: fly.interpolate({ inputRange: [0, 1], outputRange: [0, 320] }) }, { translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, -260] }) }, { rotate: '-20deg' }] }}>✈</Animated.Text>
    </Animated.View>
  );
}

/** The Book instantly / Request to book choice (features/booking/BookChoice.tsx); Book instantly closes with the reason. */
export function BookChoice({ value, onChange, canBookNow, cardsOn, carOk = true, onRewards }: { value: BookHow; onChange: (v: BookHow) => void; canBookNow: boolean; cardsOn: boolean; carOk?: boolean; onRewards: () => void }) {
  const why = instantWhyNot({ canBookNow, carOk });
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={CHOICE.legend} style={{ marginVertical: space.sm }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{CHOICE.legend}</Text>
      <Choice label={CHOICE.request} body={CHOICE.requestBody} on={value === 'request' || !!why} onPress={() => onChange('request')} testID="how-request" />
      <Choice label={CHOICE.instant} body={why ?? (cardsOn ? CHOICE.cardsOn : CHOICE.cardsOff)} on={value === 'instant' && !why} disabled={!!why} onPress={() => onChange('instant')} testID="how-instant" />
      {why && !canBookNow ? <Text style={[type.small, s.link]} accessibilityRole="link" onPress={onRewards}>{CHOICE.rewards}</Text> : null}
    </View>
  );
}

export type AddonRow = BookResponses['book.addons'][number];
export interface AddonPick { code: string; quantity: number; hours?: number | null }
/** The add-ons (features/addons/AddonPicker.tsx): a tick for one-per-booking items, a count for seats, the hours for a
 *  chauffeur. The prices are the server's words. */
export function AddonList({ options, value, onChange, noPrice = false }: { options: AddonRow[]; value: AddonPick[]; onChange: (v: AddonPick[]) => void; noPrice?: boolean }) {
  const [hoursFor, setHoursFor] = useState('');
  const put = (code: string, next: AddonPick | null) => { const rest = value.filter((c) => c.code !== code); onChange(next && next.quantity > 0 ? [...rest, next] : rest); };
  if (!options.length) return <Text style={type.small}>{WIZ.noAddons}</Text>;
  return (
    <View>
      {options.map((o) => {
        const c = value.find((x) => x.code === o.code);
        const can = o.can || !!c;
        const n = c?.quantity ?? 0;
        const top = n >= o.max || (o.available !== null && n >= o.available);
        const hours = Array.from({ length: 13 }, (_, i) => i + Math.max(1, Math.ceil(o.min_hours ?? 1))).filter((h) => h <= 14);
        const title = <Text style={[type.body, { color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{o.name}</Text>{noPrice ? null : <Text style={[type.small, { color: color.ink }]}>{'\n'}{o.price}</Text>}</Text>;
        return (
          <View key={o.code} style={[s.addon, !!c && { borderColor: color.black }, !can && { opacity: 0.5 }]}>
            {o.max > 1 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1 }}>{title}</View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Fewer: ${o.name}`} disabled={!c} onPress={() => put(o.code, c ? { ...c, quantity: n - 1 } : null)} style={[s.icon, !c && { opacity: 0.3 }]}><Text style={s.iconT}>−</Text></Pressable>
                <Text style={[type.h3, { minWidth: 24, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{n}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`More: ${o.name}`} disabled={!can || top} onPress={() => put(o.code, { code: o.code, quantity: n + 1, hours: null })} style={[s.icon, (!can || top) && { opacity: 0.3 }]}><Text style={s.iconT}>+</Text></Pressable>
              </View>
            ) : (
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!c, disabled: !can }} disabled={!can} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}
                onPress={() => put(o.code, c ? null : { code: o.code, quantity: 1, hours: o.per_hour ? (o.min_hours ?? 1) : null })}>
                <View style={[s.box, !!c && { backgroundColor: color.black, borderColor: color.black }]}>{c ? <Icon name="tick" size={16} tint={color.white} /> : null}</View>
                <View style={{ flex: 1 }}>{title}</View>
              </Pressable>
            )}
            {o.description ? <Text style={type.small}>{o.description}</Text> : null}
            {o.notes ? <Text style={type.small}>{o.notes}</Text> : null}
            {c && o.per_hour ? (
              <View style={{ marginTop: space.sm }}>
                <Text style={type.label}>{WIZ.hours}</Text>
                <Pressable accessibilityRole="button" onPress={() => setHoursFor(o.code)} style={s.select}><Text style={[type.body, { color: color.black }]}>{WIZ.hoursN(c.hours ?? o.min_hours ?? 1)}</Text><Chevron /></Pressable>
                <Sheet open={hoursFor === o.code} onClose={() => setHoursFor('')} title={WIZ.hours}>
                  <SearchList items={hours} find={(h) => WIZ.hoursN(h)}>{(h) => <Choice label={WIZ.hoursN(h)} on={(c.hours ?? o.min_hours ?? 1) === h} onPress={() => { put(o.code, { ...c, hours: h }); setHoursFor(''); }} />}</SearchList>
                </Sheet>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** The site's greys the calendar and the date field use (web/src/styles/core.css .cal, .datefield). */
const GREY = { 200: COLOR['grey-200'], 300: COLOR['grey-300'], 400: COLOR['grey-400'], 500: COLOR['grey-500'], 600: COLOR['grey-600'], 700: COLOR['grey-700'] };
const s = StyleSheet.create({
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, marginBottom: space.md },
  calTitle: { fontFamily: font.displaySemi, fontSize: 16, lineHeight: 19, color: color.black, letterSpacing: -0.2 },
  monthName: { fontFamily: font.semi, fontSize: 14, color: color.black, marginBottom: space.sm },
  dow: { width: WEEKDAY, fontFamily: font.medium, fontSize: 11, color: GREY[600], textAlign: 'center', paddingVertical: 5 },
  day: { height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.badge },
  dayT: { fontFamily: font.medium, fontSize: 14, color: color.black, fontVariant: ['tabular-nums'] },
  booked: { backgroundColor: GREY[200], borderRadius: 0 },
  startR: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  endR: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  today: { position: 'absolute', bottom: 5, width: 4, height: 4, borderRadius: 2, backgroundColor: color.red },
  partMark: { position: 'absolute', right: 0, bottom: 0, width: 0, height: 0, borderStyle: 'solid', borderRightWidth: 14, borderTopWidth: 14, borderRightColor: GREY[300], borderTopColor: 'transparent' },
  status: { minHeight: 20, fontFamily: font.text, fontSize: 14, lineHeight: 20, color: color.black, marginTop: space.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xl, rowGap: space.sm, marginTop: space.lg, marginBottom: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendT: { fontFamily: font.text, fontSize: 13, color: GREY[600] },
  key: { width: 16, height: 16, borderRadius: radius.badge },
  keyHalf: { position: 'absolute', right: 0, bottom: 0, width: 0, height: 0, borderRightWidth: 16, borderTopWidth: 16, borderRightColor: GREY[300], borderTopColor: 'transparent' },
  datefield: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: 13, borderWidth: 1.5, borderColor: GREY[500], borderRadius: radius.sm, backgroundColor: color.white },
  calIcon: { width: 16, height: 14, borderWidth: 1.6, borderColor: GREY[600], borderRadius: 1, marginTop: 2 },
  calIconTop: { position: 'absolute', left: 0, right: 0, top: 2, height: 1.6, backgroundColor: GREY[600] },
  calIconRing: { position: 'absolute', top: -4, width: 1.6, height: 4, backgroundColor: GREY[600] },
  popFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, marginTop: space.lg, paddingTop: space.lg, borderTopWidth: 1, borderTopColor: color.line },
  quiet: { minHeight: 40, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.track },
  done: { minHeight: 40, paddingHorizontal: space.lg, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.black },
  seg: { flexDirection: 'row', padding: 3, gap: 3, backgroundColor: color.track, borderRadius: radius.pill, minHeight: 50 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, paddingHorizontal: space.md, borderRadius: radius.pill },
  segOn: { borderRadius: radius.pill, backgroundColor: color.black, borderBottomWidth: 3, borderBottomColor: color.red },
  segT: { fontFamily: font.semi, fontSize: 14, color: GREY[700], textAlign: 'center' },
  icon: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  iconT: { fontSize: 22, color: color.ink, lineHeight: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: WEEKDAY, paddingVertical: 1 },
  chev: { width: 8, height: 8, borderRightWidth: 2, borderBottomWidth: 2, borderColor: color.black, transform: [{ rotate: '45deg' }], marginTop: -4, marginRight: 4 },
  select: { minHeight: 50, borderRadius: radius.sm, borderWidth: 1.5, borderColor: GREY[500], backgroundColor: color.white, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { flexShrink: 1, backgroundColor: color.white, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.line, marginBottom: space.md },
  option: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm, minHeight: TOUCH },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  radioIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  dates: { flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: space.sm, marginBottom: space.sm },
  total: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  tick: { width: 6, height: 11, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }], marginTop: 3, marginLeft: 3, marginRight: 2 },
  nudge: { backgroundColor: color.track, borderRadius: radius.md, padding: space.md, marginVertical: space.sm, gap: space.sm },
  link: { color: color.red, marginTop: -space.xs, marginBottom: space.sm },
  addon: { ...RAISED, borderWidth: 1.5, borderColor: color.white, padding: space.md, marginBottom: 10 },
  box: { width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  moment: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', zIndex: 10 }
});
