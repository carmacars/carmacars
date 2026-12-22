import { useMemo, useRef, useState } from 'react';
import { PullActions } from '@/ui/screen/pull-actions';
import { Linking, Pressable, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccGuide } from '@/logic/account/shared';
import { parseHtml, textOf, type HtmlNode } from '@/logic/account/html';
import { day } from '@/logic/account/words';
import { openSite } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Field, Small } from '@/ui/kit';
import { GuideBlocks } from '@/ui/account/guide-html';

// The renter guide (/account/guide, web GuideView): the cover, the stored PDF, search within the guide, the contents
// (a tap jumps to the chapter), each chapter with its tasks and screenshots, and the quick reference with the contact.
type El = Exclude<HtmlNode, string>;
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const isTask = (n: HtmlNode): n is El => typeof n !== 'string' && n.tag === 'section' && n.cls.split(/\s+/).includes('gd-task');
const two = (n: number) => String(n).padStart(2, '0');

export default function Guide() {
  const { api, config } = useApp();
  const r = useLoad<AccGuide>('account:guide', () => api.call('account.guide'));
  const [q, setQ] = useState('');
  const [toc, setToc] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const at = useRef<Record<string, number>>({});
  const g = r.data;

  const secs = useMemo(() => {
    let n = 0;
    return (g?.sections ?? []).map((x) => {
      const nodes = parseHtml(x.html);
      return { ...x, num: x.kind === 'chapter' ? ++n : null, nodes, tasks: nodes.filter(isTask).map((t) => ({ id: t.attrs.id ?? '', title: textOf(t.kids.find((k): k is El => typeof k !== 'string' && k.tag === 'h2') ?? '') })) };
    });
  }, [g]);

  // search: like the site, a task shows when every word is in it or in its chapter title; a chapter without tasks shows on its own text
  const words = norm(q).split(/\s+/).filter((w) => w.length > 1);
  const shown = secs.map((x) => {
    if (!words.length) return { ...x, view: x.nodes, hit: 1 };
    const title = norm(x.title);
    const tasks = x.nodes.filter(isTask);
    if (tasks.length) {
      const keep = x.nodes.filter((n) => !isTask(n) || words.every((w) => norm(textOf(n)).includes(w) || title.includes(w)));
      const hits = keep.filter(isTask).length;
      return { ...x, view: keep, hit: hits };
    }
    const own = words.every((w) => norm(x.nodes.map(textOf).join(' ')).includes(w));
    return { ...x, view: x.nodes, hit: own ? 1 : 0 };
  });
  const hits = shown.reduce((a, x) => a + x.hit, 0);
  const note = !words.length ? '' : hits ? `${hits} ${hits === 1 ? 'part matches' : 'parts match'} "${q.trim()}".` : `Nothing in this guide matches "${q.trim()}".`;

  const pdf = async () => {
    setPdfBusy(true); setPdfErr(null);
    const x = await api.call('account.guidePdf');
    setPdfBusy(false);
    if (x.ok) await openSite(x.data.url, config?.site_url); else setPdfErr(x.message);
  };
  const jump = (slug: string) => { setToc(false); const y = at.current[slug]; if (y != null) scroll.current?.scrollTo({ y: Math.max(0, y - space.md), animated: true }); };
  const edition = g?.published_at ? day(g.published_at) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.white }} edges={['left', 'right', 'bottom']} testID="account-guide">
      <Stack.Screen options={{ title: 'Renter guide' }} />
      <PullActions onRefresh={r.reload} refreshing={r.refreshing} testID="guide-pull" padded={false} list={(pl) => (
      <ScrollView ref={scroll} {...pl} contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {r.loading ? <Busy label="Loading the guide" /> : !g ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
          <Appear>
            <View style={{ backgroundColor: color.black, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg }}>
              <Text style={[type.eyebrow, { marginBottom: space.xs }]}>User guide</Text>
              <Text accessibilityRole="header" style={[type.h1, { color: color.white }]}>{g.title}</Text>
              <View style={{ width: 48, height: 3, backgroundColor: color.red, marginVertical: space.sm }} />
              {g.promise ? <Text style={[type.body, { color: color.white }]}>{g.promise}</Text> : null}
              <Text style={[type.small, { color: color.quiet, marginTop: space.md }]}>{g.site.replace(/^https?:\/\//, '')}{edition ? ` · Edition of ${edition}` : ''}</Text>
            </View>
          </Appear>
          {g.version > 0 ? (<>
            {g.pdf ? <Button label="Download PDF" onPress={() => void pdf()} busy={pdfBusy} testID="guide-pdf" /> : null}
            {pdfErr ? <Small style={{ color: color.red }}>{pdfErr}</Small> : null}
            <Text style={[type.small, { marginBottom: space.md }]} testID="guide-pdf-note">
              {g.pdf ? <>PDF updated <Text style={{ fontFamily: font.semi }}>{day(g.pdf.generated_at)}</Text>{g.pdf.stale ? <>; the web guide has newer edits (updated {day(g.published_at)}).</> : '.'}</>
                : 'No PDF is stored yet.'}
              {edition && !g.pdf?.stale ? ` Web guide updated ${edition}.` : ''}
            </Text>
            <Field label="Search this guide" placeholder="Search this guide" value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" testID="guide-search" />
            {note ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginBottom: space.md }]} testID="guide-search-note">{note}</Text> : null}

            <View style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, marginBottom: space.lg }} testID="guide-toc">
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: toc }} onPress={() => setToc(!toc)} style={{ padding: space.md, minHeight: 48, flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={type.label}>Contents</Text><Text style={type.label}>{toc ? '−' : '+'}</Text>
              </Pressable>
              {toc ? <View style={{ paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm }} accessibilityLabel="Guide contents">
                {secs.map((x) => (
                  <View key={x.id}>
                    <Pressable accessibilityRole="link" onPress={() => jump(x.slug)} style={{ flexDirection: 'row', gap: space.sm, minHeight: 32, alignItems: 'center' }}>
                      <Text style={[type.label, { color: color.red, width: 24 }]}>{x.num ? two(x.num) : '→'}</Text>
                      <Text style={[type.body, { fontFamily: font.semi, color: color.ink, flex: 1 }]}>{x.title}</Text>
                    </Pressable>
                    {x.kind === 'chapter' ? x.tasks.map((t) => (
                      <Pressable key={t.id} accessibilityRole="link" onPress={() => jump(x.slug)} style={{ paddingLeft: 32, minHeight: 28, justifyContent: 'center' }}>
                        <Text style={type.small}>{t.title}</Text>
                      </Pressable>)) : null}
                  </View>))}
              </View> : null}
            </View>

            {shown.map((x) => (words.length && !x.hit) ? null : (
              <View key={x.id} onLayout={(e) => { at.current[x.slug] = e.nativeEvent.layout.y; }} style={{ marginBottom: space.xl }} testID={`guide-section-${x.slug}`}>
                <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-end', borderBottomWidth: 2, borderBottomColor: color.ink, paddingBottom: space.sm, marginBottom: space.md }}>
                  {x.num ? <Text style={[type.d1, { color: color.red }]} accessibilityElementsHidden importantForAccessibility="no">{two(x.num)}</Text> : null}
                  <View style={{ flex: 1 }}>
                    <Text style={[type.eyebrow, { color: color.red }]}>{x.num ? `Chapter ${x.num}` : x.kind === 'start' ? 'Before you begin' : 'Keep this page handy'}</Text>
                    <Text accessibilityRole="header" style={type.h2}>{x.title}</Text>
                  </View>
                </View>
                {x.kind === 'start' ? (
                  <View style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
                    <Text style={type.small}>Sign in at</Text>
                    <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]} selectable>{g.signin_url}</Text>
                    {g.lands_on ? <Text style={type.small}>You land on {g.lands_on}.</Text> : null}
                  </View>) : null}
                <GuideBlocks nodes={x.view} site={g.site} />
                {x.kind === 'reference' ? (
                  <View style={{ backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginTop: space.md }} testID="guide-contact">
                    <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Talk to us</Text>
                    {g.public_email ? <View style={{ marginBottom: space.sm }}><Text style={type.small}>Email</Text>
                      <Text accessibilityRole="link" style={[type.body, { color: color.red }]} onPress={() => void Linking.openURL(`mailto:${g.public_email}`)}>{g.public_email}</Text></View> : null}
                    {g.phone_display ? <View style={{ marginBottom: space.sm }}><Text style={type.small}>Phone</Text>
                      <Text accessibilityRole="link" style={[type.body, { color: color.red }]} onPress={() => void Linking.openURL(`tel:${g.phone ?? g.phone_display}`)}>{g.phone_display}</Text></View> : null}
                    <Text style={type.body}>Tell us your name, the booking or car, and what you see on the screen.</Text>
                  </View>) : null}
              </View>))}
          </>) : (
            <View style={{ paddingVertical: space.xl }} testID="guide-empty">
              <Text style={[type.h3, { marginBottom: space.sm }]}>This guide is being written.</Text>
              <Text style={type.small}>Questions in the meantime: {g.public_email ?? ''}{g.phone_display ? ` or ${g.phone_display}` : ''}.</Text>
            </View>)}
        </>)}
      </ScrollView>)}>{null}</PullActions>
    </SafeAreaView>
  );
}
