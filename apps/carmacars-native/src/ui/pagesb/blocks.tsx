import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import type { PageBlock } from '@/shared';
import { color, font, radius, shadow, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Row, Wrap } from '@/ui/kit';
import { PageForm } from '@/ui/pagesb/form';
import { CardTable } from '@/ui/pagesb/cards';
import { GiftBuy } from '@/ui/pagesb/gift';
import { Icon } from '@/ui/icons';

// REQ-844 slice 1, pages B: the page blocks of group B (web/src/features/mobile-api/contract.ts, 'b-' kinds), drawn as the
// site draws the same parts at 375 px: the hero's buttons, the kit's section heads, trust chips, icon tiles, price cards,
// stat tiles, the visual boards (REQ-815), the services carousel, forms, the card table and the gift card form.
type B = Extract<PageBlock, { t: `b-${string}` }>;
const pad = { paddingHorizontal: space.lg } as const;

export function useOpenLink() {
  const { open } = useApp();
  return (to: string) => (/^(tel|mailto|sms):|^https:\/\/(?!(www\.)?carmacars\.ca)/.test(to) ? void Linking.openURL(to).catch(() => undefined) : open(to));
}

export function PagesB({ b }: { b: B }) {
  const go = useOpenLink();
  switch (b.t) {
    case 'b-buttons': return <View style={[pad, { marginTop: space.md }]}>{b.items.map((l, i) => <Button key={i} label={l.label} variant={l.primary ? 'primary' : 'outline'} onPress={() => go(l.to)} />)}</View>;
    case 'b-head': return (
      <View style={[pad, { marginTop: space.xl, marginBottom: space.sm }]}>
        {b.kicker ? <Text style={[type.eyebrow, { color: color.red }]}>{b.kicker}</Text> : null}
        <Text accessibilityRole="header" style={[type.h2, { marginTop: 2 }]}>{b.title}</Text>
        {b.lead ? <Text style={[type.body, { marginTop: space.xs }]}>{b.lead}</Text> : null}
      </View>);
    case 'b-trust': return <Wrap style={[pad, { marginVertical: space.md }]}>{b.items.map((x, i) => <View key={i} style={s.trust}><Icon name="tick" size={16} tint={color.red} /><Text style={[type.label, { flexShrink: 1 }]}>{x}</Text></View>)}</Wrap>;
    case 'b-tiles': return (
      <View style={pad}>{b.items.map((x, i) => (
        <Appear key={i} delay={Math.min(i, 5) * 40}>
          <Card onPress={x.to ? () => go(x.to!) : undefined} label={x.title}>
            <Text style={[type.h3, x.to ? { color: color.ink } : null]}>{x.title}</Text>
            {x.text ? <Text style={[type.body, { marginTop: 2 }]}>{x.text}</Text> : null}
            {x.points?.map((p, j) => <Text key={j} style={[type.small, { color: color.body, marginTop: 4 }]}>• {p}</Text>)}
            {x.to ? <Icon name="next" size={18} tint={color.red} /> : null}
          </Card>
        </Appear>))}</View>);
    case 'b-prices': return (
      <View style={pad}>
        {b.cards.map((c, i) => (
          <Card key={i} style={c.best ? { borderColor: color.red, borderWidth: 2 } : undefined}>
            {c.tag ? <Badge label={c.tag} tone="red" /> : null}
            <Text style={[type.label, { marginTop: c.tag ? space.sm : 0 }]}>{c.forWhom}</Text>
            <Row style={{ alignItems: 'flex-end' }}><Text style={[type.d1, { fontSize: 34, lineHeight: 38 }]}>{c.amount}</Text>{c.per ? <Text style={[type.small, { marginBottom: 6 }]}>{c.per}</Text> : null}</Row>
            {c.points.map((p, j) => <Text key={j} style={[type.small, { color: color.body, marginTop: 4 }]}>✓ {p}</Text>)}
          </Card>))}
        {b.fine ? <Text style={type.small}>{b.fine}</Text> : null}
      </View>);
    case 'b-stats': return <Wrap style={[pad, { marginVertical: space.md }]}>{b.items.map((x, i) => <Stat key={i} x={x} />)}</Wrap>;
    case 'b-box': return (
      <View style={[pad, { marginTop: space.md }]}>
        <View style={s.box}>
          <Text style={type.h3}>{b.title}</Text>
          <Text style={[type.small, { marginVertical: space.xs }]}>{b.body}</Text>
          {b.link ? <Button label={b.link.label} onPress={() => go(b.link!.to)} /> : null}
        </View>
      </View>);
    case 'b-photo': return (
      <View style={[pad, { marginVertical: space.md }]}>
        <Image source={{ uri: b.photo.url }} style={s.photo} contentFit="cover" transition={200} accessibilityLabel={b.photo.alt ?? ''} />
        {b.caption ? <Text style={[type.small, { marginTop: space.xs }]}>{b.caption}</Text> : null}
      </View>);
    case 'b-depth': return <Depth b={b} />;
    case 'b-promo': return (
      <View style={{ marginTop: space.xl }}>
        <View style={pad}>
          <Text style={[type.eyebrow, { color: color.red }]}>Services</Text>
          <Text accessibilityRole="header" style={type.h2}>{b.title}</Text>
          <Text style={[type.body, { marginTop: space.xs }]}>{b.lead} <Text style={{ color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }} onPress={() => go(b.link.to)}>{b.link.label}</Text></Text>
        </View>
        {/* the site's snap carousel on a phone */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={272} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md, paddingVertical: space.md }}>
          {b.cards.map((c, i) => (
            <Card key={i} onPress={() => go(c.to)} label={c.title} style={[s.promo, c.feature && { backgroundColor: color.black, borderColor: color.black }]}>
              <Text style={[type.h3, c.feature && { color: color.white }]}>{c.title}</Text>
              <Text style={[type.small, { marginTop: space.xs, flexGrow: 1 }, c.feature && { color: color.quiet }]}>{c.line}</Text>
              {c.fact ? <Text style={[type.label, { marginTop: space.sm }, c.feature && { color: color.white }]}>{c.fact}</Text> : null}
              <Text style={[type.label, { color: c.feature ? color.redOnInk : color.red, marginTop: space.sm }]}>{c.go} ›</Text>
            </Card>))}
        </ScrollView>
      </View>);
    case 'b-form': return <View style={[pad, { marginTop: space.lg }]}><PageForm spec={b.form} /></View>;
    case 'b-cards': return <View style={pad}><CardTable rows={b.rows} /></View>;
    case 'b-gift': return <View style={[pad, { marginTop: space.lg }]}><GiftBuy facts={b.facts} today={b.today} signedIn={b.signedIn} /></View>;
  }
}

function Stat({ x }: { x: { value: string; unit?: string; label: string } }) {
  return (
    <View style={s.stat}>
      <Text style={[type.d1, { fontSize: 28, lineHeight: 32, fontVariant: ['tabular-nums'] }]}>{x.value}{x.unit ? <Text style={type.small}> {x.unit}</Text> : null}</Text>
      <Text style={[type.small, { flexShrink: 1 }]}>{x.label}</Text>
    </View>
  );
}

/** REQ-815: the board of data cards (features/seo/Depth.tsx): At a glance, then one card per section with its picture and
 *  first paragraph; the rest of the text under Read more. */
function Depth({ b }: { b: Extract<PageBlock, { t: 'b-depth' }> }) {
  const go = useOpenLink();
  return (
    <View style={[pad, { marginTop: space.lg }]}>
      {b.glance.length ? <><Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>At a glance</Text>
        {b.gauge ? <Gauge g={b.gauge} /> : null}<Wrap>{b.glance.map((x, i) => <Stat key={i} x={x} />)}</Wrap></> : null}
      {b.sections.map((x, i) => <Appear key={i} delay={Math.min(i, 5) * 40}><DepthCard x={x} go={go} /></Appear>)}
      {b.attributions.map((a, i) => <Text key={i} style={[type.small, { marginTop: space.xs }]}>{a}</Text>)}
    </View>
  );
}
type Sec = Extract<PageBlock, { t: 'b-depth' }>['sections'][number];
function DepthCard({ x, go }: { x: Sec; go: (to: string) => void }) {
  const [more, setMore] = useState(false);
  const [lead, ...rest] = x.paras;
  return (
    <Card style={{ marginTop: space.md }}>
      <Text accessibilityRole="header" style={type.h3}>{x.heading}</Text>
      {x.gauge ? <Gauge g={x.gauge} /> : null}
      {x.stats?.length ? <Wrap style={{ marginTop: space.sm }}>{x.stats.map((st, i) => <Stat key={i} x={st} />)}</Wrap> : null}
      {x.chart ? <Bars c={x.chart} /> : null}
      {x.swatches?.length ? <Wrap style={{ marginTop: space.sm }}>{x.swatches.map((w, i) => <View key={i} style={s.trust}><View style={[s.swatch, w.code ? { backgroundColor: w.code } : null]} /><Text style={type.label}>{w.name}</Text></View>)}</Wrap> : null}
      {x.timeline?.length ? <View style={{ marginTop: space.sm }}>{x.timeline.map((w, i) => (
        <Pressable key={i} disabled={!w.href} onPress={() => w.href && go(w.href)} style={s.when}><Text style={[type.label, { color: color.red, width: 72 }]}>{w.when}</Text>
          <View style={{ flex: 1 }}><Text style={type.body}>{w.title}</Text>{w.sub ? <Text style={type.small}>{w.sub}</Text> : null}</View></Pressable>))}</View> : null}
      {x.table && x.table.head.length === 2 && !more ? x.table.rows.slice(0, 10).map((r, i) => <Row key={i} style={{ justifyContent: 'space-between', marginTop: 4 }}><Text style={[type.small, { flexShrink: 1 }]}>{r[0]}</Text><Text style={[type.body, { color: color.ink, flexShrink: 1, textAlign: 'right' }]}>{r[1]}</Text></Row>) : null}
      {lead ? <Text style={[type.body, { marginTop: space.sm }]}>{lead}</Text> : null}
      {more ? <>
        {rest.map((p, i) => <Text key={i} style={[type.body, { marginTop: space.sm }]}>{p}</Text>)}
        {x.table ? x.table.rows.map((r, i) => <View key={i} style={s.tRow}><Text style={[type.label]}>{r[0]}</Text>{r.slice(1).map((c, j) => <Text key={j} style={type.small}>{x.table!.head[j + 1] ? `${x.table!.head[j + 1]}: ` : ''}{c}</Text>)}</View>) : null}
      </> : null}
      {rest.length || (x.table && x.table.head.length !== 2) ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red }]}>{more ? 'Show less' : rest.length ? 'Read more' : 'See the full table'}</Text></Pressable> : null}
      {x.links?.length ? <Wrap style={{ marginTop: space.sm }}>{x.links.map((l, i) => <Pressable key={i} hitSlop={4} accessibilityRole="link" onPress={() => go(l.href)} style={s.chip}><Text style={type.label}>{l.label}</Text></Pressable>)}</Wrap> : null}
    </Card>
  );
}
function Gauge({ g }: { g: { value: number; max: number; label: string } }) {
  const pct = Math.max(0, Math.min(1, g.value / (g.max || 1)));
  return (
    <View style={{ marginVertical: space.sm }} accessible accessibilityLabel={`${g.label}: ${g.value} out of ${g.max}`}>
      <Row style={{ justifyContent: 'space-between' }}><Text style={type.label}>{g.label}</Text><Text style={[type.h3, { color: color.red }]}>{g.value} / {g.max}</Text></Row>
      <View style={s.track}><View style={[s.fill, { width: `${pct * 100}%` }]} /></View>
    </View>
  );
}
function Bars({ c }: { c: NonNullable<Sec['chart']> }) {
  const max = c.max ?? Math.max(1, ...c.bars.map((x) => x.value));
  return (
    <View style={{ marginTop: space.sm }} accessible accessibilityLabel={c.caption}>
      <Text style={type.small}>{c.caption}</Text>
      {c.bars.map((x, i) => (
        <View key={i} style={{ marginTop: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.small, { flexShrink: 1 }]}>{x.label}</Text><Text style={type.label}>{x.text}</Text></Row>
          <View style={s.track}><View style={[s.fill, { width: `${Math.max(2, (x.value / max) * 100)}%` }]} /></View>
        </View>))}
    </View>
  );
}

const s = StyleSheet.create({
  trust: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.field, maxWidth: '100%' },
  stat: { width: '46%', flexGrow: 1, padding: space.md, borderRadius: radius.md, backgroundColor: color.field, gap: 2 },
  box: { padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.white, ...shadow },
  photo: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, backgroundColor: color.field },
  promo: { width: 260, minHeight: 200, marginBottom: 0 },
  swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: color.line },
  when: { flexDirection: 'row', gap: space.sm, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  tRow: { paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, gap: 2 },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, backgroundColor: color.track, overflow: 'hidden', marginTop: 4 },
  fill: { height: 8, borderRadius: 4, backgroundColor: color.red }
});
