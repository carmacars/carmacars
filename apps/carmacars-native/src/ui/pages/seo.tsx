import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import type { PageBlock } from '@/shared';
import { familyOf } from '@/logic/search';
import { color, font, radius, shadow, space, type } from '@/theme';
import { Appear, Button, Card, Row, Small, Wrap } from '@/ui/kit';
import { CarRow } from '@/ui/cars';
import { ICON_SHAPES, isKitIcon } from '../../../../../web/src/features/design/seo-kit.ts';
import { bagsFit, BAG_PRESETS, LUGGAGE_WORDS as L, type Bag } from '../../../../../web/src/features/seo/luggage.ts';
import { CAPS, KEYS, parseList, pick } from '../../../../../web/src/features/car-lists/store.ts';
import { COMPARE, SEO_WORDS as W } from '../../../../../web/src/features/site-pages/seo-copy.ts';

// REQ-844 slice 1 (pages A): the search page kit and the data board (REQ-815) drawn natively: the cars of a page, the trust
// band, price cards, the board (at a glance, a card per section with stat tiles, a score dial, bar and column charts, paint
// swatches, dated rows, spec tiles, tables, Read more, link chips, the luggage fit tool, the sources) and compare. The
// blocks come from the mobile API's content.path route (web/src/server/mobile/content-seo-a.ts), the icons and words from the
// website's own files.

type B<T extends string> = Extract<PageBlock, { t: T }>;
type Board = B<'board'>;
type BoardCard = Board['cards'][number];
type Stat = NonNullable<BoardCard['stats']>[number];
const pad = { paddingHorizontal: space.lg } as const;

/** A line icon of the kit (features/design/seo-kit.ts), stroked like the website's (1.7 on a 24 box). */
export function Ico({ name, size = 20, tint = color.ink, weight = 1.7 }: { name: string; size?: number; tint?: string; weight?: number }) {
  const shapes = ICON_SHAPES[isKitIcon(name) ? name : 'sparkle'];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shapes.map((s, i) => (s[0] === 'p' ? <Path key={i} d={s[1]} /> : s[0] === 'c' ? <Circle key={i} cx={s[1]} cy={s[2]} r={s[3]} /> : <Rect key={i} x={s[1]} y={s[2]} width={s[3]} height={s[4]} rx={s[5]} />))}
    </Svg>
  );
}

export function SeoBlock({ b }: { b: B<'seoCars' | 'trust' | 'prices' | 'board' | 'compare'> }) {
  switch (b.t) {
    case 'seoCars': return <SeoCars b={b} />;
    case 'trust': return <Trust b={b} />;
    case 'prices': return <Prices b={b} />;
    case 'board': return <BoardView b={b} />;
    case 'compare': return <Compare b={b} />;
  }
}

function SeoCars({ b }: { b: B<'seoCars'> }) {
  const router = useRouter();
  const { open } = useApp();
  return (
    <View style={{ marginTop: space.xl }}>
      {b.title ? <Text accessibilityRole="header" style={[type.h2, pad]}>{b.title}</Text> : null}
      {b.lead ? <Small style={[pad, { marginTop: space.xs }]}>{b.lead}</Small> : null}
      {b.ready ? <Text style={[type.lead, pad, { marginTop: space.sm }]}>{b.ready}</Text> : null}
      <View style={{ marginTop: space.md }}>
        {b.cars.map((c, i) => <CarRow key={c.vehicle_id} index={i} hit={{ car: c, family: familyOf(c).model, quote: null }} onPress={() => router.push({ pathname: '/car/[slug]', params: { slug: c.slug } } as never)} />)}
      </View>
      {b.request ? (
        <View style={pad}><View style={s.request}>
          <Text style={type.h3}>{b.request.title}</Text>
          <Small style={{ marginTop: space.xs }}>{b.request.body}</Small>
          <Button label={b.request.label} onPress={() => open(b.request!.to)} style={{ marginTop: space.md }} />
        </View></View>
      ) : null}
      {b.more ? <Pressable accessibilityRole="link" onPress={() => open(b.more!.to)} style={[pad, { minHeight: 44, justifyContent: 'center' }]}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }]}>{b.more.label} ›</Text></Pressable> : null}
    </View>
  );
}

function Trust({ b }: { b: B<'trust'> }) {
  return (
    <View style={[pad, { marginTop: space.lg }]}>
      <View style={s.trust}>
        {b.items.map((x, i) => (
          <Appear key={x.text} delay={i * 40} style={s.trustItem}>
            <Ico name={x.icon} tint={color.red} />
            <Text style={[type.label, { flex: 1 }]}>{x.text}</Text>
          </Appear>
        ))}
      </View>
    </View>
  );
}

function Head({ kicker, title, lead }: { kicker?: string; title?: string; lead?: string }) {
  if (!kicker && !title && !lead) return null;
  return (
    <View style={[pad, { marginTop: space.xl, marginBottom: space.sm }]}>
      {kicker ? <Text style={[type.eyebrow, { color: color.red }]}>{kicker}</Text> : null}
      {title ? <Text accessibilityRole="header" style={[type.h2, { marginTop: 2 }]}>{title}</Text> : null}
      {lead ? <Small style={{ marginTop: space.xs }}>{lead}</Small> : null}
    </View>
  );
}

function Prices({ b }: { b: B<'prices'> }) {
  return (
    <View>
      <Head kicker={b.kicker} title={b.title} lead={b.lead} />
      <View style={pad}>
        {b.cards.map((c, i) => (
          <Appear key={c.forWhom} delay={i * 50}>
            <View style={[s.price, c.best && { borderColor: color.black, borderWidth: 2 }]}>
              {c.tag ? <View style={s.tag}><Text style={[type.label, { color: color.white }]}>{c.tag}</Text></View> : null}
              <Text style={[type.label, { color: color.muted }]}>{c.forWhom}</Text>
              <Text style={{ fontFamily: font.displayHeavy, fontSize: 34, lineHeight: 40, color: color.ink, fontVariant: ['tabular-nums'] }}>{c.amount}{c.per ? <Text style={[type.small, { fontFamily: font.semi }]}>{`  ${c.per}`}</Text> : null}</Text>
              {c.points.map((p) => <Row key={p} style={{ alignItems: 'flex-start', marginTop: space.xs }}><Ico name="check" size={18} tint={color.ok} weight={2.2} /><Text style={[type.small, { flex: 1, color: color.body }]}>{p}</Text></Row>)}
            </View>
          </Appear>
        ))}
        {b.fine ? <Small>{b.fine}</Small> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- the data board
const bandOf = (value: number, max: number) => (value / max >= 0.7 ? 'good' : value / max >= 0.4 ? 'mid' : 'low');
function Gauge({ value, max, label, dark }: { value: number; max: number; label: string; dark?: boolean }) {
  const r = 52, c = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value / max));
  const band = bandOf(value, max);
  const fill = band === 'good' ? color.ok : band === 'low' ? color.red : dark ? color.white : color.black;
  const ink = dark ? color.white : color.ink;
  return (
    <View style={{ alignItems: 'center', marginVertical: space.sm }} accessible accessibilityLabel={`${label}: ${Math.round(value * 10) / 10} of ${max}`}>
      <View style={{ width: 136, height: 136 }}>
        <Svg width={136} height={136} viewBox="0 0 128 128">
          <Circle cx={64} cy={64} r={r} fill="none" strokeWidth={11} stroke={dark ? 'rgba(255,255,255,0.14)' : color.track} />
          <Circle cx={64} cy={64} r={r} fill="none" strokeWidth={11} stroke={fill} strokeLinecap="round" strokeDasharray={`${(share * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 64 64)" />
        </Svg>
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={{ fontFamily: font.display, fontSize: 34, color: ink, fontVariant: ['tabular-nums'] }}>{Math.round(value * 10) / 10}</Text>
          <Text style={[type.label, { color: ink, opacity: 0.7 }]}>of {max}</Text>
        </View>
      </View>
      <Text style={[type.label, { color: dark ? color.quiet : color.muted, marginTop: space.xs, textAlign: 'center' }]}>{label}</Text>
    </View>
  );
}

function Stats({ items, dark }: { items: Stat[]; dark?: boolean }) {
  return (
    <View style={s.stats}>
      {items.map((x, i) => {
        const text = !/^[$US]*[\d.,]+$/.test(x.value);
        return (
          <Appear key={`${x.label}|${x.value}`} delay={Math.min(i, 8) * 40} style={[s.stat, dark ? s.statDark : null]}>
            <Row style={{ alignItems: 'center' }}>
              <View style={[s.statIco, dark && { backgroundColor: color.red }]}><Ico name={x.icon} size={18} tint={dark ? color.white : color.black} /></View>
              <Text style={{ flex: 1, fontFamily: font.display, fontSize: text ? 17 : 24, lineHeight: text ? 21 : 28, color: dark ? color.white : color.ink, fontVariant: ['tabular-nums'] }}>
                {x.value}{x.unit ? <Text style={[type.label, { color: dark ? color.quiet : color.muted }]}>{` ${x.unit}`}</Text> : null}
              </Text>
            </Row>
            <Text style={[type.label, { color: dark ? color.quiet : color.muted, fontFamily: font.text, marginTop: space.xs }]}>{x.label}</Text>
            {typeof x.meter === 'number' ? <View style={[s.meter, dark && { backgroundColor: 'rgba(255,255,255,0.14)' }]}><View style={[s.meterFill, { width: `${Math.round(Math.max(0.04, Math.min(1, x.meter)) * 100)}%` }]} /></View> : null}
          </Appear>
        );
      })}
    </View>
  );
}

function Chart({ c }: { c: NonNullable<BoardCard['chart']> }) {
  if (!c.bars.length || c.max <= 0) return null;
  const share = (v: number) => Math.max(3, Math.round((100 * v) / c.max));
  if (c.years) {
    const lo = Math.min(...c.bars.map((x) => x.value));
    return (
      <View style={{ marginTop: space.sm }}>
        <Text style={type.label}>{c.caption}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingTop: space.sm }} accessibilityLabel={c.caption}>
          {c.bars.map((x) => {
            const best = x.value === lo && /lower/i.test(c.caption);
            return (
              <View key={x.label} style={{ width: 44, alignItems: 'center' }}>
                <Text style={[type.label, { fontSize: 11, fontVariant: ['tabular-nums'] }]} numberOfLines={1} adjustsFontSizeToFit>{x.text}</Text>
                <View style={{ height: 120, width: 22, justifyContent: 'flex-end', marginVertical: 4 }}>
                  <View style={{ height: `${share(x.value)}%`, borderRadius: radius.pill, backgroundColor: best ? color.red : color.black }} />
                </View>
                <Text style={[type.label, { color: color.muted, fontVariant: ['tabular-nums'] }]}>{x.label}</Text>
              </View>
            );
          })}
        </ScrollView>
      </View>
    );
  }
  return (
    <View style={{ marginTop: space.sm, gap: space.sm }} accessibilityLabel={c.caption}>
      <Text style={type.label}>{c.caption}</Text>
      {c.bars.map((x) => (
        <View key={x.label}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.small, { color: color.body, flexShrink: 1 }]}>{x.label}</Text><Text style={[type.label, { fontVariant: ['tabular-nums'] }]}>{x.text}</Text></Row>
          <View style={s.track}><View style={[s.fill, { width: `${share(x.value)}%` }]} /></View>
        </View>
      ))}
    </View>
  );
}

function Table({ t }: { t: NonNullable<BoardCard['table']> }) {
  return (
    <View style={{ marginTop: space.sm }}>
      {t.rows.map((r, i) => (
        <View key={i} style={s.tRow}>
          <Text style={[type.label, { marginBottom: 2 }]}>{r[0]}</Text>
          {r.slice(1).map((v, j) => (v ? <Row key={j} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Text style={[type.small, { flexShrink: 1 }]}>{t.head[j + 1] ?? ''}</Text><Text style={[type.small, { color: color.ink, flexShrink: 1, textAlign: 'right' }]}>{v}</Text></Row> : null))}
        </View>
      ))}
    </View>
  );
}

function Luggage({ litres, name }: { litres: number; name: string }) {
  const [bags, setBags] = useState<Bag[]>([{ ...BAG_PRESETS[1]!, n: 2 }, { ...BAG_PRESETS[0]!, n: 1 }]);
  const [own, setOwn] = useState({ l: '', w: '', h: '' });
  const r = bagsFit(bags, litres);
  const set = (i: number, n: number) => setBags((xs) => xs.map((b, k) => (k === i ? { ...b, n: Math.max(0, Math.min(20, n)) } : b)));
  const addOwn = () => {
    const [l, w, h] = [Number(own.l), Number(own.w), Number(own.h)];
    if (![l, w, h].every((v) => Number.isFinite(v) && v > 0 && v <= 200)) return;
    setBags((xs) => [...xs, { label: L.ownLabel(l, w, h), l, w, h, n: 1, source: null }]);
    setOwn({ l: '', w: '', h: '' });
  };
  return (
    <View style={s.fit}>
      {bags.map((b, i) => (
        <Row key={`${b.label}-${i}`} style={{ justifyContent: 'space-between', marginBottom: space.xs }}>
          <Text style={[type.small, { color: color.ink, flex: 1 }]}>{b.label}<Text style={type.small}>{` (${b.l} x ${b.w} x ${b.h} cm)`}</Text></Text>
          <Row>
            <Pressable accessibilityRole="button" accessibilityLabel={L.less(b.label)} onPress={() => set(i, b.n - 1)} style={s.qty}><Text style={type.h3}>-</Text></Pressable>
            <Text style={[type.h3, { minWidth: 22, textAlign: 'center', fontVariant: ['tabular-nums'] }]} accessibilityLiveRegion="polite">{b.n}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={L.more(b.label)} onPress={() => set(i, b.n + 1)} style={s.qty}><Text style={type.h3}>+</Text></Pressable>
          </Row>
        </Row>
      ))}
      <Text style={[type.label, { marginTop: space.sm }]}>{L.own}</Text>
      <Row style={{ marginTop: space.xs }}>
        {(['l', 'w', 'h'] as const).map((k) => (
          <TextInput key={k} accessibilityLabel={L.dims[k]} placeholder={L.dims[k]} placeholderTextColor={color.quiet} keyboardType="numeric" value={own[k]}
            onChangeText={(v) => setOwn((o) => ({ ...o, [k]: v.replace(/[^\d.]/g, '') }))} style={s.input} />
        ))}
      </Row>
      <Button label={L.add} variant="outline" onPress={addOwn} style={{ marginTop: space.sm }} />
      <Text style={[type.small, { color: color.ink, marginTop: space.sm }]} accessibilityLiveRegion="polite">
        <Text style={{ fontFamily: font.semi, color: r.fits ? color.ok : color.red }}>{L.fits(r.fits)}</Text>{L.takes(r.litres, name, litres, r.share)}{L.tip(r.fits)}
      </Text>
      <Small style={{ marginTop: space.xs }}>{L.presets()}</Small>
    </View>
  );
}

function BoardCardView({ c, index }: { c: BoardCard; index: number }) {
  const { open } = useApp();
  const [more, setMore] = useState(false);
  const hasMore = !!c.more?.length || !!c.tableBelow;
  return (
    <Appear delay={Math.min(index, 6) * 50} style={pad}>
      <View style={s.card}>
        <Row style={{ alignItems: 'center', gap: space.md }}>
          <View style={s.cardIco}><Ico name={c.icon} tint={color.red} /></View>
          <View style={{ flex: 1 }}>
            {c.pre ? <Text style={[type.label, { color: color.muted }]}>{c.pre}</Text> : null}
            <Text accessibilityRole="header" style={type.h3}>{c.heading}</Text>
          </View>
        </Row>
        {c.gauge ? <Gauge {...c.gauge} /> : null}
        {c.stats?.length ? <Stats items={c.stats} /> : null}
        {c.specs?.length ? <View style={s.specs}>{c.specs.map(([k, v]) => <View key={k} style={s.spec}><Text style={[type.label, { color: color.muted, fontFamily: font.text }]}>{k}</Text><Text style={[type.small, { color: color.ink, fontFamily: font.semi }]}>{v}</Text></View>)}</View> : null}
        {c.chart ? <Chart c={c.chart} /> : null}
        {c.swatches?.length ? <Wrap style={{ marginTop: space.sm }}>{c.swatches.map((x) => (
          <Row key={`${x.name}|${x.code ?? ''}`} style={s.swatchRow}>
            <View style={[s.swatch, x.colour ? { backgroundColor: x.colour } : { borderStyle: 'dashed' }]} />
            <View><Text style={[type.label]}>{x.name}</Text>{x.code ? <Text style={type.small}>{x.code}</Text> : null}</View>
          </Row>))}</Wrap> : null}
        {c.timeline?.length ? <View style={{ marginTop: space.sm }}>{c.timeline.map((x, i) => (
          <Row key={`${x.title}|${i}`} style={{ alignItems: 'flex-start', paddingVertical: space.xs }}>
            {x.when ? <View style={s.when}><Text style={[type.label, { fontVariant: ['tabular-nums'] }]}>{x.when}</Text></View> : null}
            <View style={{ flex: 1 }}>
              <Text onPress={x.to ? () => open(x.to!) : undefined} style={[type.small, { color: x.to ? color.red : color.ink, fontFamily: font.semi }]}>{x.title}</Text>
              {x.sub ? <Text style={type.small}>{x.sub}</Text> : null}
            </View>
          </Row>))}</View> : null}
        {c.luggage ? <Luggage {...c.luggage} /> : null}
        {c.table && !c.tableBelow ? <Table t={c.table} /> : null}
        {c.lead ? <Text style={[type.body, { marginTop: space.sm }]}>{c.lead}</Text> : null}
        {hasMore ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={[type.label, { color: color.red }]}>{more ? '−' : '+'} {c.more?.length ? W.readMore : W.fullTable}</Text>
          </Pressable>
        ) : null}
        {more ? <Appear>{c.more?.map((p, k) => <Text key={k} style={[type.body, { marginBottom: space.sm }]}>{p}</Text>)}{c.tableBelow && c.table ? <Table t={c.table} /> : null}</Appear> : null}
        {c.links?.length ? <Links links={c.links} /> : null}
      </View>
    </Appear>
  );
}

function Links({ links }: { links: NonNullable<BoardCard['links']> }) {
  const { open } = useApp();
  const [all, setAll] = useState(false);
  // a long list shows 8 and keeps the rest one tap away, as on the website
  const shown = links.length > 10 && !all ? links.slice(0, 8) : links;
  return (
    <View style={{ marginTop: space.sm }}>
      <Wrap>{shown.map((l) => <Pressable key={l.to} hitSlop={4} accessibilityRole="link" onPress={() => open(l.to)} style={({ pressed }) => [s.chip, pressed && { backgroundColor: color.field }]}><Text style={type.label}>{l.label} ›</Text></Pressable>)}</Wrap>
      {links.length > 10 && !all ? <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[type.label, { color: color.red }]}>{W.allLinks(links.length)}</Text></Pressable> : null}
    </View>
  );
}

function BoardView({ b }: { b: Board }) {
  const glance = b.glance ?? [];
  return (
    <View>
      <Head kicker={b.kicker} title={b.title} lead={b.lead} />
      {glance.length ? (
        <View style={s.glance}>
          <Text accessibilityRole="header" style={[type.h2, { color: color.white, marginBottom: space.sm }]}>{W.glance}</Text>
          {b.gauge ? <Gauge {...b.gauge} dark /> : null}
          <Stats items={glance} dark />
        </View>
      ) : null}
      <View style={{ marginTop: space.md }}>{b.cards.map((c, i) => <BoardCardView key={c.id} c={c} index={i} />)}</View>
      {b.sources?.length ? (
        <View style={[pad, { marginTop: space.sm }]}>
          <Text style={type.label}>{W.sources}</Text>
          {b.sources.map(([k, v]) => <Text key={k} style={type.small}><Text style={{ fontFamily: font.semi }}>{k}:</Text> {v}</Text>)}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- compare (the device's list, as the website's browser list)
const FLAG = KEYS.compare;
/** The compare list kept on this phone (car slugs only), like the website's in the browser. */
const compareList = async (): Promise<string[]> => parseList(await getFlag(FLAG), CAPS.compare);

function Compare({ b }: { b: B<'compare'> }) {
  const { open } = useApp();
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => { void compareList().then(setList); }, []);
  if (list === null) return null;
  const cars = pick(b.cars, list);
  const save = (next: string[]) => { setList(next); void setFlag(FLAG, JSON.stringify(next)); };
  if (!cars.length) {
    return (
      <View style={[pad, { marginTop: space.lg }]} testID="compare-cars">
        <View style={s.empty}><Text style={[type.body, { color: color.muted }]}>{b.empty}</Text>
          <Pressable accessibilityRole="link" onPress={() => open('/cars')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }]}>{COMPARE.fleet} ›</Text></Pressable></View>
      </View>
    );
  }
  return (
    <View style={{ marginTop: space.lg }} testID="compare-cars">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm }}>
        <View style={{ width: 120, paddingTop: 96 }}>{b.rows.map((r) => <Text key={r} style={[type.label, s.cell]}>{r}</Text>)}</View>
        {cars.map((c) => (
          <Card key={c.slug} style={{ width: 170, padding: space.md }}>
            <View style={{ height: 84 }}>
              <Text onPress={() => open(`/cars/${c.slug}`)} style={[type.h3, { fontSize: 16 }]} numberOfLines={2}>{c.name}</Text>
              <Small>{c.sub}</Small>
              <Pressable accessibilityRole="button" accessibilityLabel={`${COMPARE.takeOut} ${c.name}`} onPress={() => save(list.filter((x) => x !== c.slug))}><Text style={[type.small, { color: color.red }]}>{COMPARE.takeOut}</Text></Pressable>
            </View>
            {c.values.map((v, i) => <Text key={i} style={[type.small, s.cell, { color: color.ink, fontVariant: ['tabular-nums'] }]}>{v}</Text>)}
          </Card>
        ))}
      </ScrollView>
      <View style={pad}><Button label={COMPARE.clear} variant="ghost" onPress={() => save([])} /></View>
    </View>
  );
}

const s = StyleSheet.create({
  request: { marginTop: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.field },
  trust: { borderRadius: radius.lg, backgroundColor: color.field, padding: space.md, gap: space.sm },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
  price: { padding: space.lg, marginBottom: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, ...shadow },
  tag: { alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.red, marginBottom: space.xs },
  glance: { marginHorizontal: space.lg, marginTop: space.lg, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.black },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  stat: { width: '47%', flexGrow: 1, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  statDark: { backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  statIco: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white, marginRight: space.sm },
  meter: { height: 5, marginTop: space.xs, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.08)', overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: radius.pill, backgroundColor: color.red },
  card: { marginBottom: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, ...shadow },
  cardIco: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.redSoft },
  specs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  spec: { width: '47%', flexGrow: 1, padding: space.sm, borderRadius: radius.md, backgroundColor: color.field },
  track: { height: 10, marginTop: 4, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: color.black },
  swatchRow: { minWidth: '45%', gap: space.sm },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: color.line },
  when: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.track },
  tRow: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.sm, marginBottom: space.xs, gap: 2 },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, justifyContent: 'center' },
  fit: { marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  qty: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white },
  input: { flex: 1, minHeight: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.sm, backgroundColor: color.white, fontFamily: font.text, fontSize: 16, color: color.ink },
  empty: { borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.line, padding: space.lg },
  cell: { height: 40, textAlignVertical: 'center' }
});
