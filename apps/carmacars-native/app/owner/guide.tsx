import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { PullActions } from '@/ui/screen/pull-actions';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { guideBlocks, guideSearch, type GBlock } from '@/logic/owner-account';
import { openSite } from '@/native';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Busy, Button, Card, Failed, Field, Notice, Small, Screen } from '@/ui/kit';
import { GuideBlock, Rich } from '@/ui/owner-account';
import { GuideTools } from '@/ui/clients/people/GuideClient';
import { GUIDE as W } from '../../../../web/src/features/app-words/owner-account.ts';

// The owner guide (web app/owner/guide/page.tsx, GuideView): the cover, Download PDF, search within the guide, the
// contents (tap a task to go to it), each chapter with its tasks, numbered steps and screenshots, and the quick reference
// with CarmaCars' contact details. Drawn natively from the HTML the site publishes (src/logic/owner-account.ts).
interface Guide { title: string; promise: string | null; signin_url: string; lands_on: string | null; version: number; published_at: string | null;
  sections: Array<{ id: string; slug: string; kind: 'start' | 'chapter' | 'reference'; title: string; html: string }>;
  pdf: { generated_at: string; stale: boolean } | null }
interface Data { guide: Guide; contact: { site_url: string; email: string | null; phone: string | null; phone_display: string | null } }
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));

export default function OwnerGuide() {
  const { api, config, open } = useApp();
  const { busy, error, act } = useAct();
  const g = useLoad<Data>('owner.guide', () => api.call('owner.guide') as Promise<{ ok: true; data: Data } | { ok: false; code: string; message: string }>);
  const [q, setQ] = useState('');
  const [toc, setToc] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const ys = useRef<Record<string, number>>({});
  const sections = useMemo(() => {
    let n = 0;
    return (g.data?.guide.sections ?? []).map((x) => {
      const blocks = guideBlocks(x.html);
      return { ...x, num: x.kind === 'chapter' ? ++n : null, blocks, text: blocks.map(textOfBlock).join(' ') };
    });
  }, [g.data]);
  const found = useMemo(() => guideSearch(sections, q), [sections, q]);
  const title = <Stack.Screen options={{ title: W.title }} />;
  if (g.loading) return <>{title}<Screen grouped><Busy label={W.title} /></Screen></>;
  if (!g.data) return <>{title}<Failed message={g.error ?? 'The guide could not be loaded.'} onRetry={g.reload} /></>;
  const { guide, contact } = g.data;
  const site = contact.site_url || config?.site_url || '';
  const edition = guide.published_at ? day(guide.published_at) : null;
  const go = (key: string) => { const y = ys.current[key]; if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - space.md), animated: true }); };
  const pdf = () => void act('pdf', () => api.call('owner.guidePdf')).then((r) => { if (r.ok) void openSite((r.data as { url: string }).url, site); });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.white }} edges={['left', 'right', 'bottom']} testID="guide">
      {title}
      <PullActions onRefresh={g.reload} refreshing={g.refreshing} testID="guide-pull" padded={false} list={(pl) => (
      <ScrollView ref={scroll} {...pl} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
        <Appear style={{ marginBottom: space.md }}>
          <Text style={[type.eyebrow, { color: color.red }]}>{W.kicker}</Text>
          <Text accessibilityRole="header" style={TITLE}>{guide.title}</Text>
          {guide.promise ? <Text style={type.lead}>{guide.promise}</Text> : null}
        </Appear>
        {guide.version === 0 ? (
          <Card testID="guide-empty">
            <Text style={type.h3}>{W.emptyTitle}</Text>
            <Small>{W.emptyAsk(contact.email ?? '', contact.phone_display)}</Small>
          </Card>
        ) : (<>
          {guide.pdf ? <Button label={W.pdf} onPress={pdf} busy={busy === 'pdf'} testID="guide-pdf" /> : null}
          {/* build once (REQ-791): the site's "Print or save as PDF", the shared guide tool (phone print sheet) */}
          <GuideTools p={{ mode: 'print' }} ctx={{ open, reload: () => undefined, path: '/owner/guide' }} />
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <View testID="guide-pdf-note" style={{ marginBottom: space.md }}><Small>
            {guide.pdf ? <>{W.pdfUpdated} <Text style={{ fontFamily: font.semi }}>{day(guide.pdf.generated_at)}</Text>{guide.pdf.stale ? W.pdfStale(day(guide.published_at!)) : '.'}</> : W.noPdf}
            {edition && !guide.pdf?.stale ? W.webUpdated(edition) : null}
          </Small></View>
          <Field label={W.search} value={q} onChangeText={setQ} placeholder={W.search} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" testID="guide-search" />
          {q ? <Button label={W.clear} variant="ghost" onPress={() => setQ('')} /> : null}
          {found.words.length ? <View testID="guide-search-note" style={{ marginBottom: space.md }}><Small>{W.hits(found.hits, q.trim())}</Small></View> : null}

          <Card testID="guide-toc">
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: toc }} onPress={() => setToc(!toc)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
              <Text style={type.h3}>{W.contents}</Text><Text style={type.h3}>{toc ? '−' : '+'}</Text>
            </Pressable>
            {toc ? <Appear style={{ marginTop: space.sm }}>
              {sections.map((x) => (
                <View key={x.id} style={{ marginBottom: space.sm }}>
                  <Pressable accessibilityRole="link" onPress={() => go(x.id)} style={{ flexDirection: 'row', gap: space.sm, paddingVertical: 4 }}>
                    <Text style={[type.label, { color: color.red, width: 24 }]}>{x.num ? String(x.num).padStart(2, '0') : '→'}</Text>
                    <Text style={[type.body, { fontFamily: font.semi, color: color.ink, flex: 1 }]}>{x.title}</Text>
                  </Pressable>
                  {x.kind === 'chapter' ? x.blocks.filter((b): b is Extract<GBlock, { t: 'task' }> => b.t === 'task').map((t) => (
                    <Pressable key={t.id} accessibilityRole="link" onPress={() => go(`${x.id}:${t.id}`)} style={{ paddingVertical: 4, paddingLeft: 32 }}>
                      <Text style={type.body}>{t.title.map((r) => r.text).join('')}</Text>
                    </Pressable>)) : null}
                </View>
              ))}
            </Appear> : null}
          </Card>

          {sections.map((x) => found.hidden.has(x.id) ? null : (
            <View key={x.id} onLayout={(e) => { ys.current[x.id] = e.nativeEvent.layout.y; }} style={{ marginTop: space.xl }} testID={`guide-section-${x.slug}`}>
              <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginBottom: space.md }}>
                {x.num ? <Text style={s.secNum}>{String(x.num).padStart(2, '0')}</Text> : null}
                <View style={{ flex: 1 }}>
                  <Text style={[type.eyebrow, { color: color.red }]}>{x.num ? W.chapter(x.num) : x.kind === 'start' ? W.start : W.reference}</Text>
                  <Text accessibilityRole="header" style={type.h2}>{x.title}</Text>
                </View>
              </View>
              {x.kind === 'start' ? (
                <View style={s.signin}>
                  <Small>{W.signInAt}</Small>
                  <Text style={[type.h3, { marginVertical: 2 }]}>{guide.signin_url}</Text>
                  {guide.lands_on ? <Small>{W.landsOn(guide.lands_on)}</Small> : null}
                </View>
              ) : null}
              {x.blocks.map((b, i) => (
                <GuideBlock key={i} b={b} site={site} hidden={found.hidden} prefix={x.id} onLayoutTask={(id, y) => { ys.current[`${x.id}:${id}`] = (ys.current[x.id] ?? 0) + y; }} />
              ))}
              {x.kind === 'reference' ? (
                <Card testID="guide-contact" style={{ marginTop: space.md }}>
                  <Text style={type.h3}>{W.talk}</Text>
                  {contact.email ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${contact.email}`)}><Rich inl={[{ text: `${W.email}: ` }, { text: contact.email, href: undefined, b: true }]} /></Pressable> : null}
                  {contact.phone_display ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${contact.phone ?? contact.phone_display}`)}><Rich inl={[{ text: `${W.phone}: ` }, { text: contact.phone_display, b: true }]} /></Pressable> : null}
                  <Small style={{ marginTop: space.sm }}>{W.tell}</Small>
                </Card>
              ) : null}
            </View>
          ))}
        </>)}
      </ScrollView>)}>{null}</PullActions>
    </SafeAreaView>
  );
}

const textOfBlock = (b: GBlock): string => {
  switch (b.t) {
    case 'task': return b.text;
    case 'h3': case 'p': return b.inl.map((r) => r.text).join('');
    case 'ul': return b.items.map((i) => i.map((r) => r.text).join('')).join(' ');
    case 'ol': return b.items.map((i) => i.inl.map((r) => r.text).join('')).join(' ');
    case 'box': return b.inl.map((r) => r.text).join('');
    case 'table': return [b.head, ...b.rows].flat().map((c) => c.map((r) => r.text).join('')).join(' ');
    case 'flow': return b.items.map((i) => [...i.a, ...i.d].map((r) => r.text).join(' ')).join(' ');
    case 'phones': return b.items.map((i) => i.cap.map((r) => r.text).join('')).join(' ');
    case 'fig': return b.fig.caption.map((r) => r.text).join('');
  }
};

const s = StyleSheet.create({
  secNum: { fontFamily: font.displayHeavy, fontSize: 40, color: color.red },
  signin: { backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.md }
});
