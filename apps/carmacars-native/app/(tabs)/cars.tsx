import { BigTitle } from '@/ui/bar';
import { useBarAct } from '@/ui/head';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { COLOR, type Available } from '@/shared';
import { money, torontoDay } from '@/logic/format';
import { FLEET as W, QUIZ, QUIZ_EMPTY, QUIZ_QUESTIONS, SEATS, SORTS, TRANS, fleetRows, quizFits, quizScore, quizSummary, type Avail, type Quiz } from '@/logic/book/web';
import { shortDate } from '@/logic/book/dates';
import { color, font, radius, space, textSize, type } from '@/theme';
import { IconTile, RAISED } from '@/ui/look';
import { Icon } from '@/ui/icons';
import { FadeRow } from '@/ui/fade-row';
import { Busy, Button, Check, Chip, Failed, Notice, Wrap } from '@/ui/kit';
import { CarCard } from '@/ui/book/CarCard';
import { Chevron, Choice, DateRange, Sheet, TimeSelect } from '@/ui/book/parts';
import { useCarList } from '@/ui/book/lists';
import { PullActions } from '@/ui/screen/pull-actions';
import { useLayout } from '@/ui/layout';
import { useKiosk } from '@/ui/kiosk/context';

// Cars (/cars): the fleet with the website's dates, sorts and filters (features/fleet: the same filter rule and words),
// the car cards with their swipe and drive-off, and with dates the free cars at the price for the whole trip.
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Filters, sorting and dates, in the screen's bar. */
function CarsBar({ open, on, dated }: { open: (s: 'filters' | 'sort' | 'dates') => void; /** filters set */ on: number; dated: boolean }) {
  useBarAct('filter', { label: 'Filters', badge: on || undefined, onPress: () => open('filters') });
  useBarAct('sort', { label: 'Sort', onPress: () => open('sort') });
  useBarAct('dates', { label: dated ? 'Change the dates' : 'Add dates', onPress: () => open('dates') });
  return null;
}

export default function Cars() {
  const { api, open } = useApp();
  // REQ-1306: on the customer tablet a car is chosen here and nothing leads away
  const kiosk = useKiosk();
  const router = useRouter();
  const p = useLocalSearchParams<{ from?: string; to?: string; tf?: string; tt?: string; mode?: string }>();
  const fleet = useLoad('book.fleet', () => api.call('book.fleet'));
  const lay = useLayout();
  const saved = useCarList('saved');
  const today = torontoDay();
  const [dates, setDates] = useState({ from: p.from && p.from >= today ? p.from : '', to: p.from && p.from >= today ? p.to ?? '' : '' });
  useEffect(() => { if (p.from && p.to && p.from >= today) setDates({ from: p.from, to: p.to }); }, [p.from, p.to, today]);
  const [tf, setTf] = useState(p.tf ?? '10:00');
  const [tt, setTt] = useState(p.tt ?? '10:00');
  const [cls, setCls] = useState<string[]>([]);
  const [seats, setSeats] = useState('any');
  const [trans, setTrans] = useState('any');
  const [inst, setInst] = useState(false);
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [col, setCol] = useState<string[]>([]);
  const [max, setMax] = useState<number | null>(null);
  const [sort, setSort] = useState('featured');
  const [showBooked, setShowBooked] = useState(false);
  const [sheet, setSheet] = useState<'' | 'dates' | 'sort' | 'filters' | 'make' | 'model' | 'quiz'>('');
  // the which-car quiz (REQ-849): its answers limit the cars and, on the Trending sort, put the best match first
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [draft, setDraft] = useState<Quiz>(QUIZ_EMPTY);
  const hasDates = !!(dates.from && dates.to);
  const avail = useLoad<Available[]>(hasDates ? `avail:${dates.from}:${tf}:${dates.to}:${tt}` : null, () => api.call('cars.available', { body: { from: dates.from, to: dates.to, tf, tt } }));
  const d = fleet.data;
  const cars = useMemo(() => d?.cars ?? [], [d]);
  const labels = useMemo(() => Object.fromEntries((d?.classes ?? []).map((c) => [c.code, c.label])), [d]);
  const maxP = d?.maxP ?? 0; const minP = d?.minP ?? 0;
  const cap = max ?? maxP;
  const makes = useMemo(() => [...new Set(cars.map((c) => c.make_name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cars]);
  const models = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cars) if (!make || c.make_name === make) m.set(c.family, (m.get(c.family) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [cars, make]);
  const colours = useMemo(() => [...new Set(cars.map((c) => c.colour_name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cars]);
  const availMap = useMemo(() => (hasDates && avail.data ? new Map<string, Avail>(avail.data.map((a) => [a.vehicle_id, a])) : null), [hasDates, avail.data]);
  const rows = useMemo(() => fleetRows(cars, { cls, seats, trans, inst, make, model, col, maxDollars: cap, words: [] },
    { avail: availMap, hasDates, sort, labels, makeOf: (c) => c.make_name, familyOf: (c) => c.family, colourOf: (c) => c.colour_name,
      ...(quiz ? { fits: (c: (typeof cars)[number]) => quizFits(c, quiz), score: (c: (typeof cars)[number]) => quizScore(c, quiz) } : {}) }),
    [cars, cls, seats, trans, inst, make, model, col, cap, availMap, hasDates, sort, labels, quiz]);
  const shown = rows.filter((r) => r.ok && (!r.busy || showBooked));
  const free = shown.filter((r) => !r.busy).length;
  const booked = rows.filter((r) => r.ok && r.busy).length;
  const chips: Array<[string, string]> = [
    ...cls.map((k) => ['cls:' + k, labels[k] ?? k] as [string, string]),
    ...(seats !== 'any' ? [['seats', W.seatChip(seats)] as [string, string]] : []), ...(trans !== 'any' ? [['trans', trans] as [string, string]] : []),
    ...(inst ? [['instant', W.instant] as [string, string]] : []), ...(make ? [['make', make] as [string, string]] : []), ...(model ? [['model', model] as [string, string]] : []),
    ...col.map((k) => ['col:' + k, k] as [string, string]), ...(cap < maxP ? [['max', W.upTo(money(cap * 100))] as [string, string]] : []),
    ...(quiz ? [['quiz', quizSummary(quiz)] as [string, string]] : [])
  ];
  const clearAll = () => { setCls([]); setSeats('any'); setTrans('any'); setInst(false); setMake(''); setModel(''); setCol([]); setMax(null); setQuiz(null); };
  const removeChip = (k: string) => {
    if (k === 'make') { setMake(''); setModel(''); } else if (k === 'model') setModel(''); else if (k.startsWith('col:')) setCol(col.filter((c) => c !== k.slice(4)));
    else if (k.startsWith('cls:')) setCls(cls.filter((c) => c !== k.slice(4))); else if (k === 'seats') setSeats('any'); else if (k === 'trans') setTrans('any'); else if (k === 'instant') setInst(false); else if (k === 'quiz') setQuiz(null); else setMax(null);
  };
  const loading = hasDates && avail.loading;
  const failed = hasDates && !avail.loading && !avail.data && !!avail.error;
  const when = hasDates ? `${shortDate(dates.from)}, ${tf}  to  ${shortDate(dates.to)}, ${tt}` : W.addDates;
  const heading = W.heading(hasDates, free, hasDates ? shortDate(dates.from) : '', hasDates ? shortDate(dates.to) : '', shown.length < cars.length);
  const openCar = (slug: string) => kiosk ? kiosk.pick(slug, hasDates ? { from: dates.from, to: dates.to, tf, tt } : {}) : router.push({ pathname: '/car/[slug]', params: hasDates ? { slug, from: dates.from, to: dates.to, tf, tt, ...(p.mode === 'delivery' ? { deliver: '1', collect: '1' } : {}) } : { slug } } as never);

  if (fleet.loading) return <Busy label="Loading the cars" shape="cards" rows={2} />;
  if (!d) return <Failed message={fleet.error ?? 'The cars could not be loaded.'} onRetry={fleet.reload} />;
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const head = (
    <View>
      <BigTitle sub={W.h1(d.city)} gutter={space.lg} />
      {/* Dec 12 ("This looks rough"): the cars come first. The trip's dates and times fold into one row that opens a
          sheet; sort and filters are two pills under it (six boxes used to take most of the screen before any car). */}
      <View style={s.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${W.when}: ${when}`} onPress={() => setSheet('dates')} style={({ pressed }) => [RAISED, s.when, pressed && { backgroundColor: color.field }]} testID="fleet-dates-open">
          <IconTile icon="calendar" size={40} tone={hasDates ? 'ink' : 'light'} />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.label, { fontSize: textSize.body, lineHeight: 21 }]}>{W.when}</Text><Text style={[type.small, { fontSize: textSize.sub, lineHeight: 20, color: hasDates ? color.ink : color.muted }]} numberOfLines={2}>{when}</Text></View>
          <Icon name="next" size={16} tint={color.groupedMark} />
        </Pressable>
      </View>
      {/* sort, filters, the saved cars and the kinds of car in one line that slides */}
      <FadeRow tint={color.grouped} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: 4 }}>
        <Pressable hitSlop={4} accessibilityRole="button" onPress={() => setSheet('filters')} style={({ pressed }) => [s.pill, chips.length > 0 && s.pillOn, pressed && { transform: [{ scale: 0.97 }] }]} testID="filters">
          <View style={s.filterIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{[14, 8, 3].map((w) => <View key={w} style={[s.fl, { width: w }, chips.length > 0 && { backgroundColor: color.white }]} />)}</View>
          <Text style={[type.label, { color: chips.length ? color.white : color.ink }]}>{W.filters}{chips.length ? ` (${chips.length})` : ''}</Text></Pressable>
        <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel={`${W.sortBy}: ${SORTS.find(([v]) => v === sort)?.[1]}`} onPress={() => setSheet('sort')} style={({ pressed }) => [s.pill, pressed && { transform: [{ scale: 0.97 }] }]}>
          <Icon name="swap" size={16} /><Text style={[type.label, { color: color.ink }]} numberOfLines={1}>{SORTS.find(([v]) => v === sort)?.[1]}</Text></Pressable>
        {saved.list.length && !kiosk ? <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel={`Saved (${saved.list.length})`} onPress={() => router.push('/saved' as never)} style={({ pressed }) => [s.pill, pressed && { transform: [{ scale: 0.97 }] }]}>
          <Icon name="heartOn" size={16} tint={color.red} /><Text style={[type.label, { color: color.ink }]}>Saved ({saved.list.length})</Text></Pressable> : null}
        {d.used.map((c) => <Pressable hitSlop={4} key={c} accessibilityRole="button" accessibilityState={{ selected: cls.includes(c) }} onPress={() => setCls(toggle(cls, c))} style={({ pressed }) => [s.pill, cls.includes(c) && s.pillOn, pressed && { transform: [{ scale: 0.97 }] }]}>
          <Text style={[type.label, { color: cls.includes(c) ? color.white : color.ink }]}>{labels[c] ?? c}</Text></Pressable>)}
      </FadeRow>
      <View style={{ paddingHorizontal: space.lg }}>
        <Text accessibilityLiveRegion="polite" style={[type.h3, { marginTop: space.lg, paddingBottom: space.sm }]}>{heading}</Text>
        {chips.length ? <Wrap style={{ marginVertical: space.sm }}>{chips.map(([k, l]) => <Chip key={k} label={`${l} ×`} on={false} onPress={() => removeChip(k)} />)}{chips.length > 1 ? <Chip label={W.clearAll} on={false} onPress={clearAll} /> : null}</Wrap> : null}
        {failed ? <Notice tone="warn" title={W.noLive}>{W.noLiveBody}</Notice> : null}
        {hasDates && booked > 0 && !showBooked ? <Notice><Text style={type.body}>{W.someBooked} <Text style={s.link} onPress={() => setShowBooked(true)}>{W.showAnyway}</Text></Text></Notice> : null}
        {loading ? <Busy shape="cards" rows={1} label="Checking your dates" /> : null}
      </View>
    </View>
  );
  const foot = (
    <View>
      {makes.length ? <View style={{ padding: space.lg }}><Text style={type.h2}>{W.makes}</Text>
        <Wrap>{(d.makes ?? []).map((m) => <Chip key={m.path} label={m.name} on={false} onPress={() => open(m.path)} />)}</Wrap></View> : null}
      <View style={s.band}>
        {d.carma ? <Text style={type.eyebrow}>{d.carma}</Text> : null}
        <Text style={[type.h1, { color: color.white, marginTop: space.xs }]}>{W.band}</Text>
        <Text style={[type.lead, { color: color.quiet, marginBottom: space.md }]}>{W.bandLead}</Text>
        <Button label={W.askUs} variant="outline" style={{ backgroundColor: color.white, borderColor: color.white }} onPress={() => router.push('/info/contact' as never)} />
      </View>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: color.grouped }} testID="explore">
      <CarsBar open={setSheet} on={chips.length} dated={hasDates} />
      <PullActions grouped glide onRefresh={fleet.reload} refreshing={fleet.refreshing} testID="explore-pull" padded={false} list={(pl) => (
      <FlatList {...pl} key={`cols-${lay.cols}`} numColumns={lay.cols} columnWrapperStyle={lay.cols > 1 ? { gap: lay.split ? Math.max(space.lg, lay.split.gap) : space.lg, paddingHorizontal: space.lg } : undefined}
        data={shown} keyExtractor={(r) => r.c.slug} ListHeaderComponent={head} ListFooterComponent={kiosk ? undefined : foot}
        contentContainerStyle={{ paddingBottom: space.xxl }}
        ListEmptyComponent={loading ? undefined : (
          <View style={s.empty}>
            <Text style={[type.h2, { textAlign: 'center' }]}>{hasDates && booked ? W.emptyBooked : W.empty}</Text>
            <Text style={[type.body, { textAlign: 'center', color: color.muted }]}>{hasDates && booked ? W.emptyBookedBody : W.emptyBody}</Text>
            <Button label={W.clearFilters} variant="dark" onPress={clearAll} />
            <Button label={W.clearDates} variant="ghost" onPress={() => setDates({ from: '', to: '' })} />
            {hasDates && !kiosk ? <Button label={W.askUs} variant="outline" onPress={() => router.push('/info/contact' as never)} /> : null}
          </View>)}
        renderItem={({ item, index }) => (
          <View style={lay.cols > 1 ? { flex: 1 / lay.cols, marginBottom: space.lg } : { paddingHorizontal: space.lg }}>
            <CarCard c={item.c} index={index} booked={item.busy} onOpen={() => openCar(item.c.slug)}
              price={item.a ? money(item.a.rental_charge_cents) : undefined} unit={item.a ? W.card.days(item.a.billable_days) : undefined} />
          </View>)} />)}>{null}</PullActions>

      <Sheet open={sheet === 'dates'} onClose={() => setSheet('')} title={W.when}
        footer={<Button label={W.done} onPress={() => setSheet('')} style={{ marginTop: space.md }} testID="fleet-dates-done" />}>
        <DateRange small from={dates.from} to={dates.to} min={today} maxDays={d.maxDays} onChange={setDates} testID="fleet-dates" />
        <View style={s.barRow}><TimeSelect small label={W.pickupTime} value={tf} onChange={setTf} /><TimeSelect small label={W.returnTime} value={tt} onChange={setTt} /></View>
      </Sheet>
      <Sheet open={sheet === 'sort'} onClose={() => setSheet('')} title={W.sortBy}>
        {SORTS.map(([v, l]) => <Choice key={v} label={l} on={sort === v} onPress={() => { setSort(v); setSheet(''); }} />)}
      </Sheet>
      <Sheet open={sheet === 'filters'} onClose={() => setSheet('')} title={W.filters}
        footer={<View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}><Button label={W.clearAll} variant="ghost" onPress={clearAll} style={{ flex: 1 }} />
          <Button label={shown.length ? W.show(plural(shown.length, 'car')) : W.noneMatch} onPress={() => setSheet('')} style={{ flex: 2 }} testID="apply" /></View>}>
        <Button label={QUIZ.open} variant="outline" onPress={() => { setDraft(quiz ?? QUIZ_EMPTY); setSheet('quiz'); }} testID="fleet-quiz-open" />
        <Text style={s.legend}>{W.type} <Text style={type.small}>{W.anyOf}</Text></Text>
        {d.used.map((c) => <Check key={c} label={labels[c] ?? c} on={cls.includes(c)} onChange={() => setCls(toggle(cls, c))} />)}
        <Check label={`${W.instant} ${W.instantNote}`} on={inst} onChange={setInst} testID="filter-instant" />
        <Text style={s.legend}>{W.seats}</Text>
        <Wrap>{SEATS.map(([v, l]) => <Chip key={v} label={l} on={seats === v} onPress={() => setSeats(v)} />)}</Wrap>
        <Text style={s.legend}>{W.make}</Text>
        <Pressable accessibilityRole="button" onPress={() => setSheet('make')} style={s.select}><Text style={[type.body, { color: color.black }]}>{make || W.anyMake}</Text><Chevron /></Pressable>
        <Text style={s.legend}>{W.model}</Text>
        <Pressable accessibilityRole="button" onPress={() => setSheet('model')} style={s.select}><Text style={[type.body, { color: color.black }]}>{model || W.anyModel}</Text><Chevron /></Pressable>
        {colours.length > 1 ? <><Text style={s.legend}>{W.colour} <Text style={type.small}>{W.anyOf}</Text></Text>
          {colours.map((c) => <Check key={c} label={c} on={col.includes(c)} onChange={() => setCol(toggle(col, c))} />)}</> : null}
        <Text style={s.legend}>{W.transmission}</Text>
        <Wrap>{TRANS.map(([v, l]) => <Chip key={v} label={l} on={trans === v} onPress={() => setTrans(v)} />)}</Wrap>
        <Text style={s.legend}>{W.rate}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Lower" onPress={() => setMax(Math.max(minP, cap - 10))} style={s.step}><Text style={s.stepT}>−</Text></Pressable>
          <Text style={[type.body, { flex: 1, textAlign: 'center', fontFamily: font.semi, fontVariant: ['tabular-nums'] }]} accessibilityLiveRegion="polite">{cap >= maxP ? W.anyPrice : W.upToADay(money(cap * 100))}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Higher" onPress={() => setMax(Math.min(maxP, cap + 10))} style={s.step}><Text style={s.stepT}>+</Text></Pressable>
        </View>
        {hasDates ? <Check label={W.showBooked} on={showBooked} onChange={setShowBooked} /> : null}
      </Sheet>
      <Sheet open={sheet === 'quiz'} onClose={() => setSheet('filters')} title={QUIZ.title}
        footer={<View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}><Button label={QUIZ.reset} variant="outline" onPress={() => setDraft(QUIZ_EMPTY)} style={{ flex: 1 }} />
          <Button label={QUIZ.go} onPress={() => { setQuiz(draft); setSheet(''); }} style={{ flex: 2 }} testID="fleet-quiz-go" /></View>}>
        {QUIZ_QUESTIONS.map((q) => (
          <View key={q.key} accessibilityRole="radiogroup" accessibilityLabel={q.label}>
            <Text style={s.legend}>{q.label}</Text>
            <Wrap>{q.opts.map(([v, l]) => <Chip key={String(v)} label={l} on={String(draft[q.key]) === String(v)} onPress={() => setDraft({ ...draft, [q.key]: v } as Quiz)} />)}</Wrap>
          </View>))}
      </Sheet>
      <Sheet open={sheet === 'make'} onClose={() => setSheet('filters')} title={W.make}>
        <Choice label={W.anyMake} on={!make} onPress={() => { setMake(''); setModel(''); setSheet('filters'); }} />
        {makes.map((m) => <Choice key={m} label={m} on={make === m} onPress={() => { setMake(m); setModel(''); setSheet('filters'); }} />)}
      </Sheet>
      <Sheet open={sheet === 'model'} onClose={() => setSheet('filters')} title={W.model}>
        <Choice label={W.anyModel} on={!model} onPress={() => { setModel(''); setSheet('filters'); }} />
        {models.map(([m, n]) => <Choice key={m} label={`${m} (${n})`} on={model === m} onPress={() => { setModel(m); setSheet('filters'); }} />)}
      </Sheet>
      
    </View>
  );
}

const GREY500 = COLOR['grey-500'];
const s = StyleSheet.create({
  when: { minHeight: 64, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pill: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: color.fillLine, backgroundColor: color.white },
  pillOn: { backgroundColor: color.black, borderColor: color.black },
  bar: { paddingHorizontal: space.lg, paddingVertical: 12 },
  barRow: { flexDirection: 'row', gap: space.md, marginTop: space.md },
  select: { minHeight: 46, borderRadius: radius.sm, borderWidth: 1.5, borderColor: GREY500, backgroundColor: color.white, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  filterIcon: { width: 14, gap: 3, alignItems: 'center' },
  fl: { height: 2, backgroundColor: color.black },
  legend: { ...type.h3, marginTop: space.lg, marginBottom: space.sm },
  link: { color: color.red, fontFamily: font.semi },
  empty: { padding: space.xl, gap: space.sm, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.line, borderRadius: 16, margin: space.lg },
  band: { backgroundColor: color.black, padding: space.lg, paddingVertical: space.xxl },
  step: { width: 48, height: 48, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  stepT: { fontSize: 22, color: color.ink }
});
