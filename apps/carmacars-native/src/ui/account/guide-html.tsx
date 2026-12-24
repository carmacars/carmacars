import type { ReactNode } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import { textOf, type HtmlNode } from '@/logic/account/html';
import { color, font, radius, space, type } from '@/theme';

// The guide's published HTML drawn natively (the web's gd-* blocks, web/src/styles/guide.css): tasks, headings, numbered
// steps with their red numbers, bullets, screenshots in a phone or browser frame with the caption, tip boxes, tables,
// flows and phone rows. Links open their screen in the app.
type El = Exclude<HtmlNode, string>;
const els = (xs: HtmlNode[]) => xs.filter((x): x is El => typeof x !== 'string');
const has = (n: El, c: string) => n.cls.split(/\s+/).includes(c);

function Inline({ nodes }: { nodes: HtmlNode[] }) {
  const { open } = useApp();
  return <>{nodes.map((n, i) => {
    if (typeof n === 'string') return n;
    const kids = <Inline nodes={n.kids} />;
    if (n.tag === 'b' || n.tag === 'strong') return <Text key={i} style={{ fontFamily: font.semi, color: color.ink }}>{kids}</Text>;
    if (n.tag === 'em') return <Text key={i} style={{ fontStyle: 'italic' }}>{kids}</Text>;
    if (n.tag === 'a') return <Text key={i} accessibilityRole="link" style={{ color: color.red, textDecorationLine: 'underline' }} onPress={() => open(n.attrs.href ?? '/')}>{kids}</Text>;
    if (n.tag === 'span' && has(n, 'gd-url')) return <Text key={i} style={{ fontFamily: font.medium, color: color.ink, backgroundColor: color.field }}>{kids}</Text>;
    if (n.tag === 'br') return '\n';
    return <Text key={i}>{kids}</Text>;
  })}</>;
}

function Figure({ n, site }: { n: El; site: string }) {
  const img = (function find(xs: HtmlNode[]): El | null { for (const x of els(xs)) { if (x.tag === 'img') return x; const f = find(x.kids); if (f) return f; } return null; })(n.kids);
  const cap = els(n.kids).find((x) => x.tag === 'figcaption');
  const phone = has(n, 'gd-fig--phone');
  if (!img) return null;
  const src = /^https:\/\//.test(img.attrs.src ?? '') ? img.attrs.src! : `${site}${img.attrs.src ?? ''}`;
  const w = Number(img.attrs.width) || 0; const h = Number(img.attrs.height) || 0;
  return (
    <View style={{ marginVertical: space.md, alignItems: 'center' }}>
      <View style={[{ borderRadius: phone ? 28 : radius.md, borderWidth: phone ? 6 : 1, borderColor: phone ? color.black : color.line, overflow: 'hidden', backgroundColor: color.field },
        phone ? { width: '70%' } : { width: '100%' }]}>
        {!phone ? <View style={{ flexDirection: 'row', gap: 4, padding: 6, backgroundColor: color.track }}>{[0, 1, 2].map((k) => <View key={k} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.quiet }} />)}</View> : null}
        <Image source={{ uri: src }} accessibilityLabel={img.attrs.alt ?? ''} style={{ width: '100%', aspectRatio: w && h ? w / h : phone ? 9 / 19 : 16 / 10 }} contentFit="cover" />
      </View>
      {cap ? <Text style={[type.small, { textAlign: 'center', marginTop: space.xs }]}><Inline nodes={cap.kids} /></Text> : null}
    </View>
  );
}

export function GuideBlocks({ nodes, site }: { nodes: HtmlNode[]; site: string }): ReactNode {
  // REQ-1323: the number circle follows the first line when the phone's text is larger
  const grow = (Math.min(useWindowDimensions().fontScale, 1.5) - 1) * type.body.lineHeight / 2;
  return <>{nodes.map((n, i) => {
    if (typeof n === 'string') return n.trim() ? <Text key={i} style={type.body}>{n}</Text> : null;
    const k = n.kids;
    switch (n.tag) {
      case 'section': return <View key={i} style={{ marginTop: space.lg }}><GuideBlocks nodes={k} site={site} /></View>;
      case 'h2': return <Text key={i} accessibilityRole="header" style={[type.h3, { fontSize: 20, marginBottom: space.sm }]}>{textOf(n)}</Text>;
      case 'h3': return <Text key={i} accessibilityRole="header" style={[type.label, { fontSize: 15, marginTop: space.md, marginBottom: space.xs }]}>{textOf(n)}</Text>;
      case 'p': return <Text key={i} style={[type.body, { marginBottom: space.sm }]}><Inline nodes={k} /></Text>;
      case 'ul': return <View key={i} style={{ marginBottom: space.sm, gap: 4 }}>{els(k).map((li, j) => (
        <View key={j} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Text style={type.body}>{'•'}</Text>
          <Text style={[type.body, { flex: 1 }]}><Inline nodes={li.kids} /></Text>
        </View>))}</View>;
      case 'ol':
        if (has(n, 'gd-flow')) return (
          <View key={i} style={{ gap: space.sm, marginBottom: space.md }}>{els(k).map((li, j) => {
            const [num, title, body] = els(li.kids);
            return (
              <View key={j} style={{ flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: color.field }}>
                <Text style={[type.h3, { color: color.red }]}>{num ? textOf(num) : j + 1}</Text>
                <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{title ? <Inline nodes={title.kids} /> : null}</Text>{body ? <Text style={type.small}><Inline nodes={body.kids} /></Text> : null}</View>
              </View>);
          })}</View>);
        return <View key={i} style={{ marginBottom: space.sm, gap: space.sm }}>{els(k).map((li, j) => {
          const nEl = els(li.kids).find((x) => has(x, 'gd-n')); const t = els(li.kids).find((x) => has(x, 'gd-t'));
          return (
            <View key={j} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', marginTop: grow }}><Text style={{ color: color.white, fontFamily: font.semi, fontSize: 13 }}>{nEl ? textOf(nEl) : j + 1}</Text></View>
              <Text style={[type.body, { flex: 1 }]}><Inline nodes={t ? t.kids : li.kids} /></Text>
            </View>);
        })}</View>;
      case 'figure': return <Figure key={i} n={n} site={site} />;
      case 'aside': {
        const warn = has(n, 'gd-box--warn');
        const lbl = els(k).find((x) => has(x, 'gd-lbl'));
        const body = els(k).find((x) => x.tag === 'div');
        return (
          <View key={i} style={{ padding: space.md, borderRadius: radius.md, backgroundColor: warn ? color.redSoft : color.field, borderLeftWidth: 4, borderLeftColor: warn ? color.red : color.quiet, marginVertical: space.sm }}>
            {lbl ? <Text style={[type.eyebrow, { color: warn ? color.red : color.ink }]}>{textOf(lbl)}</Text> : null}
            <Text style={type.body}><Inline nodes={body ? body.kids : k} /></Text>
          </View>);
      }
      case 'table': {
        const rows = (function all(xs: HtmlNode[]): El[] { return els(xs).flatMap((x) => (x.tag === 'tr' ? [x] : all(x.kids))); })(k);
        const head = rows[0] ? els(rows[0].kids).map(textOf) : [];
        return <View key={i} style={{ marginVertical: space.sm, gap: space.sm }}>{rows.slice(1).map((r, j) => (
          <View key={j} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md }}>
            {els(r.kids).map((c, q) => <Text key={q} style={type.small}>{head[q] ? <Text style={{ fontFamily: font.semi, color: color.ink }}>{head[q]}: </Text> : null}<Inline nodes={c.kids} /></Text>)}
          </View>))}</View>;
      }
      case 'img': return <Figure key={i} n={{ tag: 'figure', cls: 'gd-fig--desk', attrs: {}, kids: [n] }} site={site} />;
      default: return <View key={i}><GuideBlocks nodes={k} site={site} /></View>;
    }
  })}</>;
}
