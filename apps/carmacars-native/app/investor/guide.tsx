import { useMemo, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import { FILE_PATHS, GUIDE, type GuideBlock } from '@/logic/investor';
import { color, font, radius, space, type } from '@/theme';
import { Button, Empty, Field, Notice, Screen, Small } from '@/ui/kit';
import { guideSearch } from '@/logic/owner-account';
import { GUIDE as GW } from '../../../../web/src/features/app-words/owner-account.ts';
import { GuideTools } from '@/ui/clients/people/GuideClient';
import { Gate, Panel, RowCards, useFile, useInvestor } from '@/ui/investor';

// The investor guide (app/investor/guide/page.tsx, features/guides/GuideView.tsx): the published guide, each section
// drawn from blocks (features/app-words/investor-guide.ts), the PDF through a five-minute link.
interface Guide { title: string; promise: string | null; signin_url: string; lands_on: string | null; version: number; published_at: string | null; pdf: boolean;
  sections: Array<{ id: string; kind: 'start' | 'chapter' | 'reference'; title: string; blocks: GuideBlock[] }>; contact: { email: string | null; phone: string | null; tel: string | null } }

export default function InvestorGuide() {
  const { open } = useApp();
  const file = useFile();
  const l = useInvestor<Guide>('investor.guide', 'investor.guide');
  const [q, setQ] = useState('');
  // the search of the site's guide (GuideView): a section stays when its title or text holds every word
  const found = useMemo(() => guideSearch((l.data?.sections ?? []).map((x) => ({ id: x.id, title: x.title, blocks: [], text: x.blocks.map(blockText).join(' ') })), q), [l.data, q]);
  if (!l.data) return <><Stack.Screen options={{ title: GUIDE.title }} /><Gate l={l} label="Loading the guide" failed={GUIDE.loadFailed} /></>;
  const g = l.data;
  let n = 0;
  const sections = g.sections.map((x) => ({ ...x, num: x.kind === 'chapter' ? ++n : null }));
  return (
    <Screen grouped testID="guide" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: GUIDE.title }} />
      <Text style={[type.eyebrow, { color: color.red }]}>{GUIDE.kicker}</Text>
      <Text accessibilityRole="header" style={[type.h1, { marginVertical: space.xs }]}>{g.title}</Text>
      {g.promise ? <Text style={type.lead}>{g.promise}</Text> : null}
      {g.version > 0 && g.pdf ? <Button label={GUIDE.pdf} onPress={() => void file.open(FILE_PATHS.guide)} busy={!!file.busy} testID="guide-pdf" style={{ marginTop: space.md }} /> : null}
      {g.version > 0 ? <GuideTools p={{ mode: 'print' }} ctx={{ open, reload: () => undefined, path: '/investor/guide' }} /> : null}
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      {g.version > 0 ? <Small style={{ marginVertical: space.sm }}>{g.pdf ? '' : GW.noPdf}{g.published_at ? GW.webUpdated(day(g.published_at)) : null}</Small> : null}
      {g.version > 0 ? <>
        <Field label={GW.search} value={q} onChangeText={setQ} placeholder={GW.search} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" testID="guide-search" />
        {q ? <Button label={GW.clear} variant="ghost" onPress={() => setQ('')} /> : null}
        {found.words.length ? <Small testID="guide-search-note">{GW.hits(found.hits, q.trim())}</Small> : null}
      </> : null}
      {g.version === 0 ? <View testID="guide-empty"><Empty title={GUIDE.empty} body={GUIDE.emptyAsk(g.contact.email ?? '', g.contact.phone)} /></View> : <>
        <Panel title={GUIDE.contents} testID="guide-toc">
          {sections.map((x) => <Text key={x.id} style={[type.body, { color: color.ink, paddingVertical: 2 }]}><Text style={{ color: color.red, fontFamily: font.semi }}>{x.num ? String(x.num).padStart(2, '0') : '›'}</Text>  {x.title}</Text>)}
        </Panel>
        {sections.map((x) => found.hidden.has(x.id) ? null : (
          <Panel key={x.id} testID={`guide-${x.id}`}>
            <Text style={[type.eyebrow, { color: color.red }]}>{x.num ? GUIDE.chapter(x.num) : x.kind === 'start' ? GUIDE.start : GUIDE.reference}</Text>
            <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{x.title}</Text>
            {x.kind === 'start' ? <View style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.sm }}>
              <Small>{GUIDE.signInAt}</Small><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{g.signin_url}</Text>{g.lands_on ? <Small>{GUIDE.landsOn(g.lands_on)}</Small> : null}
            </View> : null}
            <Blocks blocks={x.blocks} />
            {x.kind === 'reference' ? <View testID="guide-contact" style={{ marginTop: space.md }}>
              <Text style={type.h3}>{GUIDE.talk}</Text>
              {g.contact.email ? <Button variant="outline" label={g.contact.email} onPress={() => void Linking.openURL(`mailto:${g.contact.email}`)} /> : null}
              {g.contact.phone ? <Button variant="outline" label={g.contact.phone} onPress={() => void Linking.openURL(`tel:${g.contact.tel ?? g.contact.phone}`)} /> : null}
              <Small>{GUIDE.talkNote}</Small>
            </View> : null}
          </Panel>
        ))}
      </>}
    </Screen>
  );
}

const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
function blockText(b: GuideBlock): string {
  if (b.t === 'h2' || b.t === 'h3' || b.t === 'p' || b.t === 'box') return b.text;
  if (b.t === 'ul' || b.t === 'ol') return b.items.join(' ');
  if (b.t === 'table') return [...b.head, ...b.rows.flat()].join(' ');
  return '';
}

function Blocks({ blocks }: { blocks: GuideBlock[] }) {
  const { config } = useApp();
  return <>{blocks.map((b, i) => {
    if (b.t === 'h2') return <Text key={i} accessibilityRole="header" style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>{b.text}</Text>;
    if (b.t === 'h3') return <Text key={i} style={[type.body, { color: color.ink, fontFamily: font.semi, marginTop: space.sm }]}>{b.text}</Text>;
    if (b.t === 'p') return <Text key={i} style={[type.body, { marginBottom: space.sm }]}>{b.text}</Text>;
    if (b.t === 'ul' || b.t === 'ol') return <View key={i} style={{ marginBottom: space.sm }}>{b.items.map((it, j) => <Text key={j} style={type.body}>{b.t === 'ol' ? `${b.start + j}. ` : '• '}{it}</Text>)}</View>;
    if (b.t === 'img') {
      const uri = b.src.startsWith('/') ? `${config?.site_url ?? ''}${b.src}` : b.src;
      return <View key={i} style={{ marginBottom: space.sm, alignItems: 'center' }}>
        <Image source={{ uri }} style={{ width: b.phone ? '60%' : '100%', aspectRatio: b.phone ? 9 / 19 : 16 / 10, borderRadius: radius.md, backgroundColor: color.field }} contentFit="contain" accessibilityLabel={b.alt} />
        {b.caption ? <Small>{b.caption}</Small> : null}
      </View>;
    }
    if (b.t === 'box') return <Notice key={i} tone={b.warn ? 'warn' : 'info'} title={b.label ?? undefined}>{b.text}</Notice>;
    if (b.t === 'table') return <RowCards key={i} head={b.head} rows={b.rows} />;
    return null;
  })}</>;
}
