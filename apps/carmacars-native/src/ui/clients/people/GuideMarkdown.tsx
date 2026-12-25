// The guide's Markdown drawn natively (the website's preview in GuideEditor and the published guide, styles/guide.css):
// the blocks come from the website's own renderer (features/guides/markdown.ts parse), each inline run from its inline(),
// whose few tags (bold, italic, address, link) become styled text. Nothing is rendered twice: the same module decides.
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, font, radius, space, type } from '@/theme';
import { siteUrl } from './bits';
import { inline, parse, type GuideImage } from '../../../../../../web/src/features/guides/markdown.ts';

type Block = ReturnType<typeof parse>[number];
const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m] ?? m);

/** One line of the guide's inline markup (inline() output) as styled text. */
export function Inline({ md, style }: { md: string; style?: object }) {
  const html = inline(md);
  const out: React.ReactNode[] = [];
  const re = /<b class="gd-ui">(.*?)<\/b>|<em>(.*?)<\/em>|<span class="gd-url">(.*?)<\/span>|<a class="gd-a" href="([^"]*)"[^>]*>(.*?)<\/a>/g;
  let last = 0; let m: RegExpExecArray | null; let k = 0;
  const strip = (s: string) => unesc(s.replace(/<[^>]+>/g, ''));
  while ((m = re.exec(html))) {
    if (m.index > last) out.push(strip(html.slice(last, m.index)));
    if (m[1] !== undefined) out.push(<Text key={k++} style={{ fontFamily: font.semi }}>{strip(m[1])}</Text>);
    else if (m[2] !== undefined) out.push(<Text key={k++} style={{ fontStyle: 'italic' }}>{strip(m[2])}</Text>);
    else if (m[3] !== undefined) out.push(<Text key={k++} style={{ fontFamily: font.semi, color: color.red }}>{strip(m[3])}</Text>);
    else { const href = unesc(m[4]!); out.push(<Text key={k++} accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(siteUrl(href))}>{strip(m[5]!)}</Text>); }
    last = re.lastIndex;
  }
  if (last < html.length) out.push(strip(html.slice(last)));
  return <Text style={[type.body, style]}>{out}</Text>;
}

/** A screenshot as the guide frames it: a phone or a browser window, with its pins and highlight boxes. */
export function GuideFigure({ img, caption }: { img: GuideImage; caption?: string }) {
  const ratio = img.width && img.height ? img.width / img.height : img.phone ? 0.5 : 1.6;
  const pic = (
    <View style={{ position: 'relative', width: '100%', aspectRatio: ratio }}>
      <Image source={{ uri: siteUrl(img.src) }} accessibilityLabel={img.alt} style={{ width: '100%', height: '100%' }} contentFit="contain" />
      {img.boxes.map((b, i) => <View key={`b${i}`} style={{ position: 'absolute', left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, borderWidth: 3, borderColor: color.red, borderRadius: radius.sm }} />)}
      {img.pins.map((p) => <View key={`p${p.n}`} style={{ position: 'absolute', left: `${p.x}%`, top: `${p.y}%`, width: 24, height: 24, marginLeft: -12, marginTop: -12, borderRadius: 12, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[type.small, { color: color.white, fontFamily: font.semi }]}>{p.n}</Text></View>)}
    </View>);
  const cap = caption ?? img.alt;
  return (
    <View style={{ marginBottom: space.md, alignSelf: img.phone ? 'center' : 'stretch', width: img.phone ? 264 : '100%' }}>
      {img.phone
        ? <View style={{ borderWidth: 8, borderTopWidth: 16, borderBottomWidth: 14, borderColor: color.black, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: color.black }}>{pic}</View>
        : <View style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: color.white }}>
            <View style={{ height: 26, backgroundColor: color.field, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 }}>
              {[color.red, color.quiet, color.quiet].map((c, i) => <View key={i} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c }} />)}
              {img.address ? <Text numberOfLines={1} style={[type.small, { marginLeft: 10, flex: 1, fontSize: 10 }]}>{img.address}</Text> : null}
            </View>{pic}</View>}
      {cap ? <Inline md={cap} style={[type.small, { marginTop: space.xs }]} /> : null}
    </View>);
}

const Steps = ({ start, items }: { start: number; items: string[] }) => (
  <View style={{ marginBottom: space.md }}>{items.map((it, k) => (
    <View key={k} style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}>
      <Text style={[type.h2, { color: color.red, marginTop: 0, minWidth: 28 }]} accessibilityElementsHidden>{start + k}</Text>
      <View style={{ flex: 1, paddingTop: 2 }}><Inline md={it} /></View>
    </View>))}</View>);

function BlockView({ b, next }: { b: Block; next?: Block }) {
  switch (b.t) {
    case 'h2': return <Text accessibilityRole="header" style={[type.h3, { marginTop: space.lg, marginBottom: space.sm }]}><Inline md={b.text} style={type.h3} /></Text>;
    case 'h3': return <Inline md={b.text} style={[type.label, { marginTop: space.md, marginBottom: space.xs }]} />;
    case 'p': return <View style={{ marginBottom: space.sm }}><Inline md={b.text} /></View>;
    case 'ul': return <View style={{ marginBottom: space.md }}>{b.items.map((it, k) => <View key={k} style={{ flexDirection: 'row', gap: space.xs }}><Text style={type.body}>•</Text><View style={{ flex: 1 }}><Inline md={it} /></View></View>)}</View>;
    case 'ol': return <View><Steps start={b.start} items={b.items} />{next?.t === 'img' ? <GuideFigure img={next.img} caption="" /> : null}</View>;
    case 'img': return <GuideFigure img={b.img} />;
    case 'box': {
      const warn = !!b.label && /watch out|important/i.test(b.label);
      return (
        <View style={{ padding: space.md, backgroundColor: warn ? color.redSoft : color.field, borderLeftWidth: 4, borderLeftColor: warn ? color.red : color.black, marginBottom: space.md }}>
          {b.label ? <Text style={[type.small, { fontFamily: font.semi, letterSpacing: 1.2, textTransform: 'uppercase', color: warn ? color.red : color.ink }]}>{b.label}</Text> : null}
          <Inline md={b.text} />
        </View>);
    }
    // three or more columns are a card per row: side by side they break words on a phone
    case 'table': return Math.max(b.head.length, ...b.rows.map((r) => r.length)) > 2 ? (
      <View style={{ marginBottom: space.md, gap: space.sm }}>{b.rows.map((r, i) => (
        <View key={i} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, gap: space.xs }}>
          {r.map((c, j) => (j === 0 || !b.head[j] ? <Inline key={j} md={c} style={j === 0 ? { fontFamily: font.semi } : undefined} /> : <View key={j}><Text style={type.small}>{b.head[j]}</Text><Inline md={c} /></View>))}
        </View>))}</View>) : (
      <View style={{ marginBottom: space.md, borderWidth: 1, borderColor: color.line }}>
        {b.head.some((h) => h) ? <View style={{ flexDirection: 'row', backgroundColor: color.field }}>{b.head.map((h, i) => <View key={i} style={{ flex: 1, padding: space.xs }}><Inline md={h} style={{ fontFamily: font.semi }} /></View>)}</View> : null}
        {b.rows.map((r, i) => <View key={i} style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: color.line }}>{r.map((c, j) => <View key={j} style={{ flex: 1, padding: space.xs }}><Inline md={c} /></View>)}</View>)}
      </View>);
    case 'flow': return (
      <View style={{ borderWidth: 2, borderColor: color.black, marginBottom: space.md }}>
        {b.items.map(([a, d], n) => <View key={n} style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderBottomWidth: n < b.items.length - 1 ? 1 : 0, borderBottomColor: color.line }}>
          <Text style={[type.h3, { color: color.red, width: 28 }]}>{n + 1}</Text>
          <View style={{ flex: 1 }}><Inline md={a} style={{ fontFamily: font.semi }} /><Inline md={d} style={type.small} /></View>
        </View>)}
      </View>);
    case 'phones': return (
      <View style={{ marginBottom: space.md }}>{b.items.map((x, k) => (
        <View key={k} style={{ marginBottom: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.xs }}><Text style={[type.h3, { color: color.red }]}>{x.n}</Text><View style={{ flex: 1 }}><Inline md={x.caption} /></View></View>
          {x.img ? <GuideFigure img={x.img} caption="" /> : null}
        </View>))}</View>);
  }
}

/** A section's Markdown as the readers will see it. */
export function GuideBlocks({ md }: { md: string }) {
  const blocks = parse(md);
  return <View>{blocks.map((b, k) => (b.t === 'img' && blocks[k - 1]?.t === 'ol' ? null : <BlockView key={k} b={b} next={blocks[k + 1]} />))}</View>;
}
