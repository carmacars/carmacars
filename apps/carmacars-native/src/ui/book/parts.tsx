import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BookResponses } from '@/logic/book/web';
import { CHOICE, instantWhyNot, REQUEST_ONE_LINE, REQUEST_POINTS, REQUEST_TITLE, WIZ, type BookHow } from '@/logic/book/web';
import { clock, monthAdd, monthCells, monthTitle, SLOTS } from '@/logic/book/dates';
import { pickDay, type DayInfo } from '@/logic/book/pick';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Notice, useReducedMotion } from '@/ui/kit';

// The parts the car page and the request form share: the calendar of free days, the time list, the estimate with its
// running total, the "request, not a booking" callout, the sent moment and a pill choice.

/** The website's calendar (features/calendar/Calendar.tsx): one month, taken days crossed out, part days marked, a pickup
 *  and a return; the status line says what was picked or why not. */
export function Calendar({ min, days, maxDays, from, to, onChange, hideTaken = false }: { min: string; days: Record<string, DayInfo>; maxDays: number; from: string; to: string;
  onChange: (v: { from: string; to: string }) => void; hideTaken?: boolean }) {
  const [view, setView] = useState((from || min).slice(0, 7));
  const [say, setSay] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });
  const map = hideTaken ? {} : days;
  const tap = (iso: string) => {
    const r = pickDay(iso, { from, to }, { min, maxDays, days: map });
    setSay({ text: r.say, bad: r.bad });
    if (!r.bad) onChange({ from: r.from, to: r.to });
  };
  return (
    <View style={s.cal}>
      <View style={s.calHead}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" disabled={view <= min.slice(0, 7)} onPress={() => setView(monthAdd(view, -1))} style={[s.icon, view <= min.slice(0, 7) && { opacity: 0.3 }]}><Text style={s.iconT}>‹</Text></Pressable>
        <Text accessibilityLiveRegion="polite" style={type.h3}>{monthTitle(view)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setView(monthAdd(view, 1))} style={s.icon}><Text style={s.iconT}>›</Text></Pressable>
      </View>
      <View style={s.grid}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <Text key={i} style={[s.cell, s.dow]}>{d}</Text>)}
        {monthCells(view).map((iso, i) => {
          if (!iso) return <View key={`b${i}`} style={s.cell} />;
          const info = map[iso];
          const past = iso < min;
          const ends = iso === from || iso === to;
          const inside = !!from && !!to && iso > from && iso < to;
          return (
            <Pressable key={iso} onPress={() => tap(iso)} disabled={past} accessibilityRole="button"
              accessibilityLabel={`${iso}${info?.full ? ', booked' : info?.text ? `, ${info.text}` : ''}`} accessibilityState={{ selected: ends, disabled: past || !!info?.full }}
              style={[s.cell, inside && { backgroundColor: color.track }, ends && { backgroundColor: color.black, borderRadius: radius.pill }]}>
              <Text style={[type.body, { textAlign: 'center', fontVariant: ['tabular-nums'] }, past && { color: color.quiet }, info?.full && { color: color.quiet, textDecorationLine: 'line-through' }, ends && { color: color.white, fontFamily: font.semi }]}>{Number(iso.slice(8))}</Text>
              {info && !info.full ? <View style={s.part} /> : null}
            </Pressable>
          );
        })}
      </View>
      {say.text ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.sm, color: say.bad ? color.red : color.ink }]}>{say.text}</Text> : null}
    </View>
  );
}

/** A time from the website's half-hour list, in a sheet. */
export function TimeSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${clock(value)}`} onPress={() => setOpen(true)} style={s.select}><Text style={type.body}>{clock(value)}</Text><Text style={type.small}>▾</Text></Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {SLOTS.map((t) => <Choice key={t} label={clock(t)} on={t === value} onPress={() => { onChange(t); setOpen(false); }} />)}
      </Sheet>
    </View>
  );
}

/** A list of choices in a bottom sheet over a dimmed page (the website's phone filters and selects). */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={s.sheet}>
        <View style={s.grip} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm }}>
          <Text accessibilityRole="header" style={type.h2}>{title}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title.toLowerCase()}`} hitSlop={10} style={s.icon}><Text style={s.iconT}>×</Text></Pressable>
        </View>
        <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        {footer}
      </View>
    </Modal>
  );
}
/** One choice of a list: a tile, black when chosen (the website's .option and filter chips). */
export function Choice({ label, body, on, onPress, disabled, testID }: { label: string; body?: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} accessibilityLabel={body ? `${label}. ${body}` : label} disabled={disabled} onPress={onPress}
      style={[s.option, on && { borderColor: color.black, backgroundColor: color.field }, disabled && { opacity: 0.5 }]}>
      <View style={[s.radio, on && { borderColor: color.red }]}>{on ? <View style={s.radioIn} /> : null}</View>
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
export function Estimate({ words, rates, q, loading, dated }: { words: Record<"empty" | "checkTimes" | "noPrice" | "noPriceBody" | "plan" | "planNote" | "total" | "totalNote" | "deposit" | "km" | "pickup" | "return", string>; rates: Array<[string, string]>; q: QuoteView | null; loading: boolean; dated: boolean }) {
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
          {q.dates.days !== null ? <View style={{ alignItems: 'center' }}><Text style={[type.h1, { marginBottom: 0 }]}>{q.dates.days}</Text><Text style={type.small}>{q.dates.days === 1 ? 'day' : 'days'}</Text></View> : null}
        </View>
      ) : null}
      {q?.error ? <Notice tone="warn" title={words.noPrice}>{words.noPriceBody}</Notice> : null}
      {(q?.quote?.problems ?? []).map((p) => <Notice key={p.code} tone="warn">{p.message}</Notice>)}
      {!q && loading ? <View style={{ height: 120, borderRadius: radius.md, backgroundColor: color.field }} /> : null}
      {q?.quote ? (
        <View style={{ opacity: loading ? 0.6 : 1 }}>
          {q.lines.map((l, i) => <Row key={i} k={l.k} note={l.note} v={l.amount} />)}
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
export function RequestNotice({ line = false }: { line?: boolean }) {
  if (line) return <Text style={[type.small, { color: color.ink, marginVertical: space.sm }]}><Text style={{ fontFamily: font.semi }}>Estimate, not final.</Text> {REQUEST_ONE_LINE}</Text>;
  return (
    <View style={s.rqn} accessibilityRole="summary">
      <Text style={[type.h3, { marginBottom: space.xs }]}>{REQUEST_TITLE}</Text>
      {REQUEST_POINTS.map((t) => <Text key={t} style={[type.body, { color: color.ink }]}>• {t}</Text>)}
    </View>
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
export function AddonList({ options, value, onChange }: { options: AddonRow[]; value: AddonPick[]; onChange: (v: AddonPick[]) => void }) {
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
        const title = <Text style={[type.body, { color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{o.name}</Text> <Text style={type.small}>{o.price}</Text></Text>;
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
                <View style={[s.box, !!c && { backgroundColor: color.black, borderColor: color.black }]}>{c ? <Text style={{ color: color.white, fontFamily: font.semi }}>✓</Text> : null}</View>
                <View style={{ flex: 1 }}>{title}</View>
              </Pressable>
            )}
            {o.description ? <Text style={type.small}>{o.description}</Text> : null}
            {o.notes ? <Text style={type.small}>{o.notes}</Text> : null}
            {c && o.per_hour ? (
              <View style={{ marginTop: space.sm }}>
                <Text style={type.label}>{WIZ.hours}</Text>
                <Pressable accessibilityRole="button" onPress={() => setHoursFor(o.code)} style={s.select}><Text style={type.body}>{WIZ.hoursN(c.hours ?? o.min_hours ?? 1)}</Text><Text style={type.small}>▾</Text></Pressable>
                <Sheet open={hoursFor === o.code} onClose={() => setHoursFor('')} title={WIZ.hours}>
                  {hours.map((h) => <Choice key={h} label={WIZ.hoursN(h)} on={(c.hours ?? o.min_hours ?? 1) === h} onPress={() => { put(o.code, { ...c, hours: h }); setHoursFor(''); }} />)}
                </Sheet>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  cal: { borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, marginBottom: space.md },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  icon: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  iconT: { fontSize: 22, color: color.ink, lineHeight: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: TOUCH - 4, alignItems: 'center', justifyContent: 'center' },
  dow: { ...type.label, color: color.muted, textAlign: 'center', textAlignVertical: 'center', lineHeight: TOUCH - 4 },
  part: { position: 'absolute', bottom: 6, width: 4, height: 4, borderRadius: 2, backgroundColor: color.warn },
  select: { minHeight: TOUCH + 2, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: color.white, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.line, marginBottom: space.md },
  option: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm, minHeight: TOUCH },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  radioIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  dates: { flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: space.sm, marginBottom: space.sm },
  total: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  rqn: { borderLeftWidth: 4, borderLeftColor: color.red, backgroundColor: color.redSoft, borderRadius: radius.md, padding: space.md, marginVertical: space.md },
  link: { color: color.red, textDecorationLine: 'underline', marginTop: -space.xs, marginBottom: space.sm },
  addon: { borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm },
  box: { width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  moment: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', zIndex: 10 }
});
