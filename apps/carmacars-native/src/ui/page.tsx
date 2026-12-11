import { useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import type { PageBlock, PageDoc, PageLink } from '@/shared';
import { color, font, radius, shadow, space, type } from '@/theme';
import { Appear, Button, Card, Notice, Row, Wrap } from '@/ui/kit';
import { PagesB } from '@/ui/pagesb/blocks';

// A public page of the site, drawn natively from its blocks (REQ-844; the blocks come from the mobile API's content
// route, web/src/server/mobile/content.ts, with the website's own words). One renderer for every page: a new page is new
// blocks on the server, never a new screen here. Slots the screen fills itself (the date search, the car rail, the
// contact form) are passed in.
export interface Slots { search?: ReactNode; cars?: (b: Extract<PageBlock, { t: 'cars' }>) => ReactNode; form?: ReactNode }

export function PageHead({ doc }: { doc: PageDoc }) {
  const dark = !!doc.dark || !!doc.hero;
  return (
    <View style={[s.head, dark && { backgroundColor: color.black }]}>
      {doc.hero ? <Image source={{ uri: doc.hero.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
      {doc.hero ? <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} /> : null}
      <Appear>
        {doc.eyebrow ? <Text style={[type.eyebrow, !dark && { color: color.red }]}>{doc.eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={[type.d1, { marginTop: space.xs }, dark && { color: color.white }]}>{doc.h1}</Text>
        {doc.lead ? <Text style={[type.lead, { marginTop: space.md }, dark && { color: '#E6E6E6' }]}>{doc.lead}</Text> : null}
      </Appear>
    </View>
  );
}

export function PageBlocks({ doc, slots = {} }: { doc: PageDoc; slots?: Slots }) {
  return <View style={{ paddingBottom: space.xxl }}>{doc.blocks.map((b, i) => <Block key={i} b={b} slots={slots} />)}</View>;
}

const pad = { paddingHorizontal: space.lg } as const;

function useOpen() {
  const { open } = useApp();
  return (to: string) => (/^(tel|mailto|sms):|^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(to) ? void Linking.openURL(to).catch(() => undefined) : open(to));
}

function LinkRow({ l, onPress }: { l: PageLink; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={l.label} onPress={onPress} style={({ pressed }) => [s.linkRow, pressed && { backgroundColor: color.field }]}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{l.label}</Text>
        {l.note ? <Text style={type.small}>{l.note}</Text> : null}
      </View>
      <Text style={{ color: color.red, fontSize: 20 }} accessibilityElementsHidden>›</Text>
    </Pressable>
  );
}

function Faq({ items }: { items: Array<{ question: string; answer: string }> }) {
  const [openAt, setOpen] = useState<number | null>(null);
  return (
    <View style={s.faq}>
      {items.map((q, i) => (
        <View key={i} style={[s.faqItem, i === 0 && { borderTopWidth: 0 }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: openAt === i }} onPress={() => setOpen(openAt === i ? null : i)} style={s.faqQ}>
            <Text style={[type.h3, { flex: 1, fontSize: 16 }]}>{q.question}</Text>
            <Text style={{ fontSize: 22, color: color.red }} accessibilityElementsHidden>{openAt === i ? '−' : '+'}</Text>
          </Pressable>
          {openAt === i ? <Appear><Text style={[type.body, { paddingBottom: space.md }]}>{q.answer}</Text></Appear> : null}
        </View>
      ))}
    </View>
  );
}

function Facts({ rows, dark, title }: { rows: Array<[string, string]>; dark?: boolean; title?: string }) {
  return (
    <View style={[s.facts, dark && { backgroundColor: color.black }]}>
      {title ? <Text style={[type.h2, { marginBottom: space.sm }, dark && { color: color.white }]}>{title}</Text> : null}
      {rows.map(([k, v], i) => (
        <View key={i} style={[s.factRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dark ? '#333' : color.line }]}>
          <Text style={[type.label, { color: dark ? color.quiet : color.muted }]}>{k}</Text>
          <Text style={[type.body, { color: dark ? color.white : color.ink }]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

/** A table on a phone: each row a card, as the site's tables become cards at 375 px. */
function Table({ head, rows, caption }: { head: string[]; rows: string[][]; caption?: string }) {
  return (
    <View style={pad}>
      {caption ? <Text style={[type.label, { marginBottom: space.sm }]}>{caption}</Text> : null}
      {rows.map((r, i) => (
        <View key={i} style={s.tRow}>
          <Text style={[type.h3, { fontSize: 16, marginBottom: 2 }]}>{r[0]}</Text>
          {r.slice(1).map((c, j) => (c ? <Row key={j} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Text style={[type.small, { flexShrink: 1 }]}>{head[j + 1] ?? ''}</Text><Text style={[type.body, { color: color.ink, flexShrink: 1, textAlign: 'right' }]}>{c}</Text></Row> : null))}
        </View>
      ))}
    </View>
  );
}

function Stars({ n }: { n: number }) {
  const r = Math.round(n);
  return <Text accessibilityLabel={`${n} out of 5 stars`} style={{ color: color.red, fontSize: 16, letterSpacing: 2 }}>{'★'.repeat(r)}{'☆'.repeat(5 - r)}</Text>;
}

function Block({ b, slots }: { b: PageBlock; slots: Slots }) {
  const go = useOpen();
  switch (b.t) {
    case 'h': return <Text accessibilityRole="header" style={[b.level === 3 ? type.h3 : type.h2, pad, { marginTop: space.xl, marginBottom: space.sm }]}>{b.text}</Text>;
    case 'p': return <Text style={[b.tone === 'lead' ? type.lead : b.tone === 'small' || b.tone === 'muted' ? type.small : type.body, pad, { marginBottom: space.sm }]}>{b.text}</Text>;
    case 'list': return (
      <View style={[pad, { marginBottom: space.md }]}>
        {b.title ? <Text style={[type.label, { marginBottom: space.xs }]}>{b.title}</Text> : null}
        {b.items.map((x, i) => <Row key={i} style={{ alignItems: 'flex-start', marginBottom: space.xs }}><Text style={{ color: color.red, fontFamily: font.semi, width: 18 }}>{b.ordered ? `${i + 1}.` : '✓'}</Text><Text style={[type.body, { flex: 1 }]}>{x}</Text></Row>)}
      </View>);
    case 'facts': return <Facts rows={b.rows} dark={b.dark} title={b.title} />;
    case 'steps': return (
      <View style={[pad, { marginTop: space.sm }]}>
        {b.items.map((st, i) => (
          <Appear key={i} delay={Math.min(i, 5) * 50} style={s.step}>
            <View style={s.stepN}><Text style={{ color: color.white, fontFamily: font.displayHeavy, fontSize: 16 }}>{i + 1}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{st.title}</Text>
              <Text style={[type.body, { marginTop: 2 }]}>{st.body}</Text>
              {st.who ? <Text style={[type.small, { color: color.red, fontFamily: font.semi, marginTop: space.xs }]}>{st.who}</Text> : null}
              {st.detail ? <View style={s.stepDetail}><Text style={type.label}>{st.detail.title}</Text>{st.detail.items.map((x, j) => <Text key={j} style={[type.small, { color: color.body, marginTop: 4 }]}>✓ {x}</Text>)}</View> : null}
            </View>
          </Appear>
        ))}
      </View>);
    case 'faq': return <View style={{ marginTop: space.lg }}>{b.title ? <Text accessibilityRole="header" style={[type.h2, pad, { marginBottom: space.sm }]}>{b.title}</Text> : null}<Faq items={b.items} /></View>;
    case 'table': return <Table head={b.head} rows={b.rows} caption={b.caption} />;
    case 'options': return <View style={pad}>{b.items.map((o, i) => <Card key={i}><Text style={[type.eyebrow, { color: color.red }]}>{`Option ${i + 1}`}</Text><Text style={[type.h3, { marginTop: 2 }]}>{o.title}</Text><Text style={[type.small, { marginTop: space.xs }]}>{o.body}</Text></Card>)}</View>;
    case 'links': return (
      <View style={[pad, { marginTop: space.sm, marginBottom: space.sm }]}>
        {b.title ? <Text style={[type.h2, { marginBottom: space.sm, marginTop: space.md }]}>{b.title}</Text> : null}
        {b.chips ? <Wrap>{b.items.map((l, i) => <Pressable key={i} accessibilityRole="link" onPress={() => go(l.to)} style={s.chip}><Text style={type.label}>{l.label}</Text></Pressable>)}</Wrap>
          : b.items.map((l, i) => <LinkRow key={i} l={l} onPress={() => go(l.to)} />)}
      </View>);
    case 'cta': return (
      <View style={[s.cta, b.tone === 'dark' && { backgroundColor: color.black }, !b.title && { backgroundColor: 'transparent', paddingVertical: space.sm }]}>
        {b.title ? <Text style={[type.d1, { color: color.white, fontSize: 30, lineHeight: 34 }]}>{b.title}</Text> : null}
        {b.body ? <Text style={[type.lead, { color: color.white, marginVertical: space.sm }]}>{b.body}</Text> : null}
        <Button label={b.label} variant={b.title ? 'outline' : 'primary'} style={b.title ? { backgroundColor: color.white, borderColor: color.white } : undefined} onPress={() => go(b.to)} />
      </View>);
    case 'band': return (
      <View style={[s.band, { backgroundColor: b.tone === 'red' ? color.red : color.black }]}>
        {b.photo ? <Image source={{ uri: b.photo.url }} style={s.bandPhoto} contentFit="cover" transition={200} accessibilityLabel={b.photo.alt ?? ''} /> : null}
        <View style={{ padding: space.lg }}>
          <Text accessibilityRole="header" style={[type.d1, { color: color.white, fontSize: 30, lineHeight: 34 }]}>{b.title}</Text>
          <Text style={[type.lead, { color: '#EDEDED', marginTop: space.sm }]}>{b.body}</Text>
          {b.facts?.length ? <Row style={{ marginTop: space.md, gap: space.xl }}>{b.facts.map(([k, v], i) => <View key={i} style={{ flexShrink: 1 }}><Text style={[type.label, { color: color.quiet }]}>{k}</Text><Text style={[type.h3, { color: color.white }]}>{v}</Text></View>)}</Row> : null}
          {b.note ? <Text style={[type.small, { color: color.quiet, marginTop: space.md }]}>{b.note}</Text> : null}
          {b.link ? <Button label={b.link.label} variant="outline" style={{ backgroundColor: color.white, borderColor: color.white, marginTop: space.md }} onPress={() => go(b.link!.to)} /> : null}
        </View>
      </View>);
    case 'alert': return <View style={pad}><Notice tone={b.tone} title={b.title}>{b.body}</Notice></View>;
    case 'contact': return (
      <View style={[pad, { marginTop: space.md }]}>
        {b.items.map((c, i) => (
          <Card key={i} onPress={() => go(c.href)} label={`${c.label}: ${c.value}`}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}><Text style={type.label}>{c.label}</Text><Text style={[type.h3, { color: c.kind === 'roadside' ? color.red : color.ink }]}>{c.value}</Text></View>
              <Text style={{ fontSize: 22 }} accessibilityElementsHidden>{c.kind === 'call' || c.kind === 'roadside' ? '☎' : c.kind === 'whatsapp' ? '💬' : '✉'}</Text>
            </Row>
          </Card>
        ))}
      </View>);
    case 'reviews': return (
      <View style={pad}>
        {b.items.length ? b.items.map((r, i) => (
          <Card key={i}>
            <Stars n={r.rating} />
            {r.title ? <Text style={[type.h3, { marginTop: space.xs }]}>{r.title}</Text> : null}
            {r.body ? <Text style={[type.body, { marginTop: 2 }]}>{r.body}</Text> : null}
            <Text style={[type.small, { marginTop: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{r.by}</Text>{r.meta ? `  ${r.meta}` : ''}</Text>
            {r.reply ? <Text style={[type.small, { marginTop: space.xs }]}>Reply: {r.reply}</Text> : null}
          </Card>
        )) : <View style={s.empty}><Text style={[type.body, { textAlign: 'center', color: color.muted }]}>{b.empty}</Text></View>}
      </View>);
    case 'cars': return slots.cars ? <>{slots.cars(b)}</> : null;
    case 'search': return slots.search ? <View style={pad}>{slots.search}</View> : null;
    case 'form': return slots.form ? <View style={[pad, { marginTop: space.lg }]}>{slots.form}</View> : null;
    // ---- group A blocks
    // REQ-844 slice 1 (pages A): the search page kit and the data board, drawn by src/ui/pages/seo.tsx (loaded here so this
    // shared file keeps its imports)
    case 'seoCars': case 'trust': case 'prices': case 'board': case 'compare': {
      const { SeoBlock } = require('./pages/seo') as typeof import('./pages/seo');
      return <SeoBlock b={b} />;
    }
    // ---- end group A
    // ---- group B blocks
    case 'b-buttons':
    case 'b-head':
    case 'b-trust':
    case 'b-tiles':
    case 'b-prices':
    case 'b-stats':
    case 'b-box':
    case 'b-photo':
    case 'b-depth':
    case 'b-promo':
    case 'b-form':
    case 'b-cards':
    case 'b-gift':
      return <PagesB b={b} />;
    // ---- end group B
  }
}

const s = StyleSheet.create({
  head: { paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xl, backgroundColor: color.white, overflow: 'hidden' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  faq: { marginHorizontal: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, paddingHorizontal: space.md, ...shadow },
  faqItem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.md },
  facts: { marginHorizontal: space.lg, marginVertical: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.field },
  factRow: { paddingVertical: space.sm, gap: 2 },
  tRow: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginBottom: space.sm, gap: 4, backgroundColor: color.white },
  step: { flexDirection: 'row', gap: space.md, marginBottom: space.lg },
  stepN: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  stepDetail: { marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, justifyContent: 'center' },
  cta: { marginHorizontal: space.lg, marginTop: space.xl, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.red },
  band: { marginTop: space.xl, overflow: 'hidden' },
  bandPhoto: { width: '100%', aspectRatio: 16 / 10 },
  empty: { borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.line, padding: space.lg }
});
