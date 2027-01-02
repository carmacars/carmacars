import { lookOf } from '@/logic/bar-look';
import { UnderBig, useBarAct, type BarItem } from '@/ui/head';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CarPic } from '../../../../../../web/src/features/phone/Phone.tsx';
import type { WorkFigure, WorkLink, WorkRow } from '../../../../../../web/src/features/phone/Work.tsx';
import { color, font, lift, radius, textSize } from '@/theme';
import { Avatar, CarStage, GAP, IconTile, PAD, Pill, RAISED, SectionHead, carHeight, EDGE, picOf } from '@/ui/look';
import { useWindow } from '@/ui/layout';
import { keep } from '@/logic/keep';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/kit';
import { FadeRow } from '@/ui/fade-row';
import { RowMore, RowPlace } from '@/ui/screen/place';
import type { ClientComp, ClientCtx } from '../types';
import { CountChip } from '../todo/parts';
import { CarPathBar, useCarKeeps } from '../common/car-filter';
import { SlidePill } from '@/ui/moves';

// REQ-1323: the work screens in the app (web/src/features/phone/Work.tsx says what each part is; the website shows its
// own page there). One look for To do, Overview, every staff home, the field day, requests and leads: the day in one
// line, four small figures, then the work itself, each row with its picture, its words and its own buttons as quiet
// grey chips. The first urgent thing is large, with the screen's one red button.
/** A car's picture as the server names it: its cutout on the stage, else its photo, else a line car. */
export { picOf };
export const CarThumb = ({ pic, w = 96 }: { pic?: CarPic | null; w?: number }) => <CarStage {...picOf(pic)} style={{ width: w, height: Math.round(w * 0.66) }} icon={Math.round(w * 0.32)} />;
const GREY = color.groupedText, FAINT = color.groupedMark;
type Ctx = Pick<ClientCtx, 'open'>;
/** Text that is large on this phone gets the row's whole width. */
const useBig = () => useWindow().fontScale > 1.3;

// ---------------------------------------------------------------- the top
function FigureTile({ f, open, bare }: { f: WorkFigure; open: Ctx['open']; /** no room for the icon beside a long amount */ bare?: boolean }) {
  const quiet = String(f.value) === '0' || f.value === '-';
  return (
    <Pressable testID={f.testId} disabled={!f.href} onPress={f.href ? () => open(f.href!) : undefined} accessibilityRole={f.href ? 'button' : 'text'} accessibilityLabel={`${f.label}: ${f.value}${f.hint ? `, ${f.hint}` : ''}`}
      style={({ pressed }) => [RAISED, s.fig, pressed && { backgroundColor: color.field }]}>
      {bare ? null : <IconTile icon={f.icon as IconName} size={36} tint={f.urgent ? color.red : undefined} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 }}>
          <Text style={[s.figN, f.urgent && !f.hint && { color: color.red }, quiet && { color: color.quiet }]}>{f.value}</Text>
          {f.hint ? <Text style={[s.figHint, f.urgent && { color: color.red }]}>{f.hint}</Text> : null}
        </View>
        <Text style={s.figL}>{f.label}</Text>
      </View>
    </Pressable>
  );
}
/** Small figures two a line (four on a wide screen, one when the words are very large). */
export function FigureGrid({ items, open }: { items: WorkFigure[]; open: Ctx['open'] }) {
  const { width, fontScale } = useWindow();
  const n = width >= 700 ? 4 : fontScale > 1.3 && width < 460 ? 1 : 2;
  // an amount is never cut: the longest one of the tiles says whether the icons still fit beside them (about 13 points a digit, 6 a dot)
  const bare = Math.max(0, ...items.map((f) => [...String(f.value)].reduce((w, x) => w + (/[.,]/.test(x) ? 6 : 13), 0))) * fontScale + 70 > (width - 32 - 10 * (n - 1)) / n;
  const lines = Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, i * n + n));
  return <View style={{ gap: 10 }}>{lines.map((l, i) => <View key={i} style={{ flexDirection: 'row', gap: 10 }}>{l.map((f) => <View key={f.key} style={{ flex: 1, minWidth: 0 }}><FigureTile f={f} open={open} bare={bare} /></View>)}{l.length < n && i > 0 ? <View style={{ flex: n - l.length, minWidth: 0, marginLeft: 10 * (n - l.length - 1) }} /> : null}</View>)}</View>;
}

export const PhoneTop: ClientComp<{ section?: boolean; day?: string; lead?: string; figures?: WorkFigure[]; periods?: Array<[string, WorkFigure[]]>; menu?: WorkLink[]; act?: ReactNode; testId?: string }> = ({ p, ctx }) => {
  // under a tab's large title the page's first line is its subtitle
  const under = useContext(UnderBig);
  // the page's other places are in the menu of the screen's bar
  useBarAct('page', p.menu?.length ? { label: 'Go to', sf: 'square.grid.2x2', icon: 'grid', items: p.menu.map((m) => ({ label: m.label, ...lookOf(m.label), icon: m.icon, onPress: () => ctx.open(m.href) }) as BarItem) } : null);
  const [all, setAll] = useState(false);
  const [at, setAt] = useState(0);
  const figures = (p.periods ? p.periods[at]?.[1] : p.figures) ?? [];
  const rest = figures.slice(4);
  return (
    <View testID={p.testId} style={{ gap: GAP }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {p.lead ? <Text accessibilityRole="header" style={[s.lead, under && !p.section && s.leadUnder, p.section && { fontSize: textSize.title, lineHeight: 25, letterSpacing: -0.2, fontFamily: font.display }]}>{p.lead}</Text> : null}
          {p.day ? <Text style={s.day}>{p.day}</Text> : null}
        </View>
        {p.act}
      </View>
      {p.periods ? <View style={s.seg} accessibilityRole="tablist"><SlidePill at={at} of={p.periods.length} pad={2} style={s.segOn} />{p.periods.map(([l], i) => (
        <Pressable key={l} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => setAt(i)} hitSlop={4} style={s.segB}><Text style={[s.segT, i === at && { color: color.ink }]}>{l}</Text></Pressable>))}</View> : null}
      {figures.length ? <FigureGrid items={all ? figures : figures.slice(0, 4)} open={ctx.open} /> : null}
      {rest.length ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} style={s.rest}>
          <Text style={s.restT}>{all ? 'Fewer figures' : `${rest.length} more ${rest.length === 1 ? 'figure' : 'figures'}`}</Text>
          {!all && rest.some((f) => f.urgent) ? <View style={s.dot} /> : null}
          <View style={{ transform: [{ rotate: all ? '180deg' : '0deg' }] }}><Icon name="down" size={14} tint={GREY} /></View>
        </Pressable>) : null}
    </View>
  );
};

// ---------------------------------------------------------------- the rows
/** A car's row; with no picture at all, a row that names a person or an icon shows those. */
const isCar = (r: WorkRow) => !!r.pic || (!r.name && !r.icon);
const Lead = ({ r, size = 40 }: { r: WorkRow; size?: number }) => (isCar(r) ? <CarThumb pic={r.pic} w={size === 40 ? 92 : 76} /> : r.name ? <Avatar name={r.name} size={size} /> : <IconTile icon={(r.icon ?? 'list') as IconName} size={size} tint={r.urgent ? color.red : undefined} />);
const Pills = ({ r }: { r: WorkRow }) => (r.pills?.length ? <View style={s.pills}>{r.pills.map((x) => <Pill key={x.label} label={x.label} tone={x.tone ?? 'grey'} />)}</View> : null);
const said = (r: WorkRow) => [r.title, r.sub, r.note, [r.right, r.rightSub].filter(Boolean).join(' '), ...(r.pills ?? []).map((x) => x.label)].filter(Boolean).join(', ');
/** A row's own buttons on one line, and "..." for the rest of them. */
function Acts({ r, kind = 'row' }: { r: WorkRow; kind?: 'row' | 'hero' }) {
  const [more, setMore] = useState(false);
  if (!r.act && !r.more) return null;
  const hero = kind === 'hero';
  return (
    <RowPlace.Provider value={kind}><RowMore.Provider value={more}>
      <View style={{ marginTop: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={[s.acts, { flex: 1 }]}>{r.act}</View>
          {r.more ? <Pressable accessibilityRole="button" accessibilityLabel={`More for ${r.title}`} accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} hitSlop={4} testID="row-more"
            style={({ pressed }) => [s.dots, hero && { backgroundColor: color.glass }, (pressed || more) && { opacity: 0.6 }]}><Icon name="more" size={20} tint={hero ? color.white : color.ink} /></Pressable> : null}
        </View>
        {more ? <View style={s.acts}>{r.more}</View> : null}
      </View>
    </RowMore.Provider></RowPlace.Provider>
  );
}
/** A person's own words. */
function Quote({ text, dark }: { text: string; dark?: boolean }) {
  const [all, setAll] = useState(false);
  const long = text.length > 140;
  return (
    <Pressable disabled={!long} accessibilityRole={long ? 'button' : undefined} accessibilityState={long ? { expanded: all } : undefined} onPress={() => setAll(!all)} style={[s.quote, dark && { backgroundColor: color.glassSoft }]}>
      <Text style={[s.quoteT, dark && { color: color.hair }]} numberOfLines={long && !all ? 3 : undefined}>{text}</Text>
      {long ? <Text style={[s.quoteT, { fontFamily: font.semi, marginTop: 4 }, dark && { color: color.white }]}>{all ? 'Show less' : 'Show all'}</Text> : null}
    </Pressable>
  );
}

/** What is inside a row: its picture, its words and the one figure at the right, then its states and its own buttons under them. */
function RowBody({ r, ctx, small = false }: { r: WorkRow; ctx: Ctx; small?: boolean }) {
  const big = useBig();
  const size = small || big ? 36 : 40;
  // an icon's or a face's row keeps its states and buttons under the words; a car's has the whole width for them
  const car = isCar(r);
  const inset = car || big ? 0 : size + 12;
  const plain = !r.note && !r.act && !r.pills?.length;
  const hot = r.urgent && !r.rightCalm;
  const figure = r.right ? <View style={{ alignItems: big ? 'flex-start' : 'flex-end', maxWidth: big || car ? '100%' : 120 }}><Text style={[s.right, !big && { textAlign: 'right' }, hot && { color: color.red }, r.right === '0' && { color: color.quiet }]}>{r.right}</Text>{r.rightSub ? <Text style={[s.sub, !big && { textAlign: 'right' }, hot && { color: color.red }]}>{r.rightSub}</Text> : null}</View> : null;
  return (
    <View>
      {r.pick}
      <Pressable testID={r.testId} disabled={!r.href} onPress={r.href ? () => ctx.open(r.href!) : undefined} accessibilityRole={r.href ? 'button' : undefined} accessibilityLabel={said(r)} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        <View style={{ flexDirection: 'row', alignItems: plain || car ? 'center' : 'flex-start', gap: 12 }}>
          <Lead r={r} size={size} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={s.title}>{keep(r.title)}</Text>
            {/* a car's picture takes its room: the name has the first line to itself, the figure stands on the second, or under it when the two do not fit */}
            {car && figure && !big ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 10 }}>{r.sub ? <Text style={[s.sub, { flexShrink: 1 }]}>{keep(r.sub)}</Text> : null}<View style={{ marginLeft: 'auto' }}>{figure}</View></View> : r.sub ? <Text style={s.sub}>{keep(r.sub)}</Text> : null}
            {r.note && !car ? <Text style={s.note}>{keep(r.note)}</Text> : null}
            {big ? figure : null}
          </View>
          {big || car ? null : figure}
          {r.href && !r.act && !(car && r.right) ? <Icon name="next" size={16} tint={FAINT} /> : null}
        </View>
        {r.note && car ? <Text style={[s.note, { marginTop: 8 }]}>{keep(r.note)}</Text> : null}
        {r.pills?.length ? <View style={{ marginLeft: inset, marginTop: 2 }}><Pills r={r} /></View> : null}
      </Pressable>
      {r.quote ? <View style={{ marginLeft: inset }}><Quote text={r.quote} /></View> : null}
      <View style={{ marginLeft: inset }}><Acts r={r} /></View>
    </View>
  );
}
/** The one thing to do first: its car on a dark stage, what it is, and the screen's one red button. */
export function LeadRow({ r, ctx }: { r: WorkRow; ctx: Ctx }) {
  const car = !!(r.pic?.cut || r.pic?.photo);
  const { width } = useWindow();
  return (
    <View testID={r.testId} style={s.hero}>
      {car ? <CarStage dark {...picOf(r.pic)} alt={r.title} style={{ height: carHeight(width - EDGE * 2, 240), borderRadius: 0 }} icon={48} /> : null}
      <View style={{ padding: 16, gap: 4 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          {car ? null : <IconTile icon={(r.icon ?? 'check') as IconName} size={40} tone="light" />}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, justifyContent: 'space-between' }}><Text style={[s.heroT, { flexShrink: 1 }]}>{keep(r.title)}</Text>{r.right ? <Text style={s.heroT}>{r.right}</Text> : null}</View>
            {r.sub ? <Text style={s.heroS}>{keep(r.sub)}</Text> : null}
            {r.note ? <Text style={s.heroS}>{keep(r.note)}</Text> : null}
            <Pills r={r} />
          </View>
        </View>
        {r.quote ? <Quote text={r.quote} dark /> : null}
        <Acts r={r} kind="hero" />
      </View>
    </View>
  );
}
/** Rows in one white card with a line between them. */
export const Grouped = ({ rows, ctx }: { rows: WorkRow[]; ctx: Ctx }) => (
  <View style={[RAISED, { paddingHorizontal: PAD }]}>{rows.map((r, i) => <View key={r.id} style={[{ paddingVertical: 12, minHeight: 60, justifyContent: 'center' }, i > 0 && s.hair]}><RowBody r={r} ctx={ctx} small /></View>)}</View>
);
/** Rows each raised on its own. */
export const Raised = ({ rows, ctx }: { rows: WorkRow[]; ctx: Ctx }) => <View style={{ gap: 10 }}>{rows.map((r) => (r.lead ? <LeadRow key={r.id} r={r} ctx={ctx} /> : <View key={r.id} style={[RAISED, { padding: 12 }]}><RowBody r={r} ctx={ctx} /></View>))}</View>;

/** How many rows are drawn before "Show more". */
const STEP = 12;
export const PhoneWork: ClientComp<{ title?: string; count?: number | null; hint?: string | null; icon?: string; urgent?: boolean; action?: { label: string; href: string } | null; rows: WorkRow[]; grouped?: boolean; fold?: boolean; empty?: { icon: string; title: string } | null; cars?: Array<string | null> | null; carBar?: boolean; states?: Array<{ label: string; n: number }>; testId?: string }> = ({ p, ctx }) => {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(STEP);
  const every = p.rows ?? [];
  // REQ-1356: the website's car filter, by the choice in the address
  const keeps = useCarKeeps(ctx.path, p.cars ?? null);
  const rows = p.cars ? every.filter((_, i) => keeps(i)) : every;
  const cut = rows.length !== every.length;
  const bar = p.cars && p.carBar !== false ? <CarPathBar refs={p.cars} ctx={ctx} /> : null;
  const count = cut && p.count === every.length ? rows.length : p.count;
  const [state, setState] = useState<string | null>(null);
  const states = (p.states ?? []).map((x) => (cut ? { label: x.label, n: rows.filter((r) => r.pills?.some((y) => y.label === x.label)).length } : x)).filter((x) => x.n > 0);
  const shown = state ? rows.filter((r) => r.pills?.some((x) => x.label === state)) : rows;
  // a zero of a grouped list says nothing: the rows with something first, the clear ones together on one line
  const list = <>
    {bar}
    {states.length > 1 && rows.length > 6 ? <FadeRow contentContainerStyle={{ flexDirection: 'row', gap: 8, paddingBottom: 12 }} accessibilityRole="radiogroup" accessibilityLabel="Show by state">
      {[{ label: 'All', n: rows.length }, ...states].map((x, i) => <CountChip key={x.label} label={x.label} n={x.n} on={i === 0 ? !state : state === x.label} onPress={() => { setState(i === 0 ? null : x.label); setN(STEP); }} />)}</FadeRow> : null}
    {p.grouped ? <Zeros rows={shown} ctx={ctx} /> : <Raised rows={shown.slice(0, n)} ctx={ctx} />}
    {!p.grouped && shown.length > n ? <Button label={`Show more (${shown.length - n})`} variant="outline" onPress={() => setN(n + STEP * 2)} style={{ marginTop: 10, marginBottom: 0 }} /> : null}
  </>;
  if (p.fold) return (
    <View testID={p.testId} style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={[p.title, count, p.hint].filter((x) => x !== null && x !== undefined).join(', ')} accessibilityState={{ expanded: open }} disabled={!every.length} onPress={() => setOpen(!open)}
        style={({ pressed }) => [RAISED, s.fold, pressed && { backgroundColor: color.field }]}>
        <IconTile icon={(p.icon ?? 'list') as IconName} size={36} tint={p.urgent ? color.red : undefined} />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.title}>{p.title}</Text>{p.hint ? <Text style={[s.sub, p.urgent && { color: color.red }]}>{p.hint}</Text> : null}</View>
        {typeof count === 'number' ? <Text style={[s.right, p.urgent && { color: color.red }, !count && { color: color.quiet }]}>{count}</Text> : null}
        {every.length ? <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={16} tint={FAINT} /></View> : null}
      </Pressable>
      {open ? <>{list}{p.action ? <Pressable accessibilityRole="button" onPress={() => ctx.open(p.action!.href)} hitSlop={8} style={{ alignSelf: 'flex-end' }}><Text style={s.link}>{p.action.label}</Text></Pressable> : null}</> : null}
    </View>);
  if (!every.length && !p.empty) return null;
  return (
    <View testID={p.testId}>
      {p.title ? <SectionHead title={p.title} count={count || null} action={p.action?.label} onAction={p.action ? () => ctx.open(p.action!.href) : undefined} style={{ marginTop: 8 }} /> : null}
      {rows.length ? list : <>{every.length ? bar : null}{p.empty ? <View style={[RAISED, s.fold]}><IconTile icon={p.empty.icon as IconName} size={36} tone={p.empty.icon === 'tick' ? 'ok' : 'light'} /><Text style={[s.sub, { flex: 1, fontSize: textSize.sub }]}>{p.empty.title}</Text></View> : null}</>}
    </View>
  );
};
/** A long list of counts: the ones with something, then "4 clear", which opens to the rest. */
function Zeros({ rows, ctx }: { rows: WorkRow[]; ctx: Ctx }) {
  const [all, setAll] = useState(false);
  const zero = rows.filter((r) => r.right === '0' && !r.sub);
  if (rows.length < 5 || zero.length < 2) return <Grouped rows={rows} ctx={ctx} />;
  const busy = rows.filter((r) => !zero.includes(r));
  return (
    <View style={{ gap: 10 }}>
      {busy.length ? <Grouped rows={busy} ctx={ctx} /> : null}
      {all ? <Grouped rows={zero} ctx={ctx} /> : (
        <Pressable accessibilityRole="button" accessibilityLabel={`${zero.length} with nothing waiting: ${zero.map((r) => r.title).join(', ')}`} onPress={() => setAll(true)} style={({ pressed }) => [RAISED, s.fold, pressed && { backgroundColor: color.field }]}>
          <IconTile icon="tick" size={36} tone="ok" />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={s.title}>Nothing waiting</Text><Text style={s.sub}>{zero.map((r) => r.title).join(', ')}</Text></View>
          <Icon name="down" size={16} tint={FAINT} />
        </Pressable>)}
    </View>
  );
}

/** Set by a list the page draws itself (todo/areas.tsx): how its lines look here. */
export const LineCtx = createContext<{ lead?: boolean; hideNote?: boolean }>({});
export const PhoneLine: ClientComp<{ row: WorkRow }> = ({ p, ctx }) => {
  const at = useContext(LineCtx);
  const r = at.hideNote ? { ...p.row, note: null } : p.row;
  return at.lead ? <LeadRow r={r} ctx={ctx} /> : <View style={{ paddingVertical: 12 }}><RowBody r={r} ctx={ctx} /></View>;
};


const s = StyleSheet.create({
  leadUnder: { fontFamily: font.semi, fontSize: textSize.lead, lineHeight: 22, letterSpacing: -0.2 },
  lead: { fontFamily: font.displayHeavy, fontSize: textSize.figure, lineHeight: 31, letterSpacing: -0.5, color: color.ink },
  day: { fontFamily: font.text, fontSize: textSize.sub, lineHeight: 20, color: GREY, marginTop: 2 },
  hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.fillLine },
  fig: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 66, flexGrow: 1 },
  figN: { fontFamily: font.displayHeavy, fontSize: textSize.d3, lineHeight: 26, letterSpacing: -0.4, color: color.ink, fontVariant: ['tabular-nums'] },
  figHint: { fontFamily: font.semi, fontSize: textSize.xs, lineHeight: 17, color: GREY },
  figL: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: GREY },
  rest: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', minHeight: 44, marginVertical: -10 },
  restT: { fontFamily: font.semi, fontSize: textSize.sm, lineHeight: 18, color: GREY },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.red },
  seg: { flexDirection: 'row', backgroundColor: color.hair, borderRadius: radius.md, padding: 2 },
  segB: { flex: 1, minHeight: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }, segOn: { borderRadius: radius.sm, backgroundColor: color.white, boxShadow: lift.knob },
  segT: { fontFamily: font.semi, fontSize: textSize.sm, lineHeight: 18, color: GREY, textAlign: 'center' },
  title: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  sub: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: GREY },
  note: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: GREY },
  right: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 21, color: color.ink, fontVariant: ['tabular-nums'] },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  dots: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  quote: { backgroundColor: color.wash, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginTop: 10 },
  quoteT: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 20, color: color.nightLine },
  hero: { backgroundColor: color.stage, borderRadius: radius.lg, overflow: 'hidden', boxShadow: lift.stage },
  heroT: { fontFamily: font.display, fontSize: textSize.title, lineHeight: 25, letterSpacing: -0.2, color: color.white },
  heroS: { fontFamily: font.text, fontSize: textSize.sub, lineHeight: 20, color: color.onDark },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 60 },
  link: { fontFamily: font.semi, fontSize: textSize.sub, lineHeight: 20, color: color.red }
});
