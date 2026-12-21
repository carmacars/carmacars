import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp, useLoad } from '@/app-state';
import { ALL_AREAS, BROWSE, COMPANY, FIND_A_CAR, FOOTER_BLURB, FOOTER_LEGAL_LINES, GROUP_LABEL, HUB_HEADINGS, INVESTOR_LINK, LEGAL_LINKS, MENU_CONTACT, NAV, RENT_HEAD, RENT_TAIL,
  TALK_TO_US, navFill, rankItems, type FootLink, type SearchItem, type SiteShell } from '@/shared';
import { color, font, radius, shadow, space, TOUCH, type } from '@/theme';

// REQ-844: the website's header (logo, search, Find a car, menu), its menu panel, its footer and its chat button, drawn
// natively. The link lists are the site's own (web/src/features/site-pages/nav.ts); the facts come from /site.
const LOGO = require('../../../../web/public/brand/carma-logo-white-1000w.png');

export function useSite() {
  const { api } = useApp();
  return useLoad('site', () => api.call('site'));
}

/** The black site header of every public screen. back: show a back arrow (a screen pushed on top of a tab). */
export function SiteHeader({ back = false }: { back?: boolean }) {
  const insets = useSafeAreaInsets();
  const { open, me } = useApp();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  return (
    <View style={[s.header, { paddingTop: insets.top }]} testID="site-header">
      <View style={s.headerRow}>
        {back && router.canGoBack() ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8} style={s.icon} testID="site-back">
            <Text style={s.iconText}>‹</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="link" accessibilityLabel="CarmaCars home" onPress={() => router.navigate('/')} style={{ flex: 1 }} testID="site-logo">
          <Image source={LOGO} style={s.logo} resizeMode="contain" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Search" onPress={() => setSearch(true)} hitSlop={8} style={s.icon} testID="site-search">
          <Text style={s.iconText}>⌕</Text>
        </Pressable>
        {!me ? (
          <Pressable accessibilityRole="link" onPress={() => open(FIND_A_CAR.href)} style={s.find} testID="site-find">
            <Text style={s.findText}>{FIND_A_CAR.label}</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Menu" accessibilityState={{ expanded: menu }} onPress={() => setMenu(true)} hitSlop={8} style={s.icon} testID="site-menu">
          <Text style={s.iconText}>≡</Text>
        </Pressable>
      </View>
      <SiteMenu visible={menu} onClose={() => setMenu(false)} />
      <SiteSearch visible={search} onClose={() => setSearch(false)} />
    </View>
  );
}

/** The menu panel: the site's NAV with the line under each, Contact, then the account and Find a car buttons. */
export function SiteMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { open, me } = useApp();
  const go = (href: string) => { onClose(); open(href); };
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} transparent={false}>
      <View style={[s.menu, { paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]} testID="site-menu-panel">
        <View style={s.headerRow}>
          <Image source={LOGO} style={[s.logo, { flex: 1 }]} resizeMode="contain" />
          <Pressable accessibilityRole="button" accessibilityLabel="Close the menu" onPress={onClose} hitSlop={8} style={s.icon} testID="site-menu-close">
            <Text style={s.iconText}>✕</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.lg }}>
          {[...NAV, MENU_CONTACT].map(([h, l, sub]) => (
            <Pressable key={h} accessibilityRole="link" onPress={() => go(h)} style={s.menuLink} testID={`menu-${h.slice(1)}`}>
              <Text style={s.menuLabel}>{l}</Text>
              <Text style={s.menuSub}>{sub}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg }}>
          <Pressable accessibilityRole="link" onPress={() => { onClose(); if (me) router.navigate('/profile'); else router.push('/sign-in'); }} style={[s.btn, s.btnLight]} testID="menu-account">
            <Text style={[s.btnText, { color: color.black }]}>{me ? 'Account' : 'Sign in'}</Text>
          </Pressable>
          <Pressable accessibilityRole="link" onPress={() => go(FIND_A_CAR.href)} style={[s.btn, s.btnRed]} testID="menu-find">
            <Text style={s.btnText}>{FIND_A_CAR.label}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** The site's one search: the same public list (/api/search/index) and the same ranking (features/search/index-items.ts). */
let indexLoad: Promise<SearchItem[]> | null = null;
function SiteSearch({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { config, open } = useApp();
  const [items, setItems] = useState<SearchItem[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!visible || !config) return;
    indexLoad ??= fetch(`${config.site_url}/api/search/index`).then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j: { items?: SearchItem[] }) => (Array.isArray(j.items) ? j.items : [])).catch(() => { indexLoad = null; return []; });
    void indexLoad.then(setItems);
  }, [visible, config]);
  const hits = useMemo(() => (q.trim() ? rankItems(items, q, 30) : []), [items, q]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[s.searchBox, { paddingTop: insets.top + space.sm }]} testID="site-search-panel">
        <View style={[s.headerRow, { backgroundColor: color.white }]}>
          <TextInput value={q} onChangeText={setQ} autoFocus placeholder="Search cars, places, pages" placeholderTextColor={color.muted} returnKeyType="search"
            accessibilityLabel="Search" style={s.searchInput} testID="site-search-input" />
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={{ padding: space.sm }} testID="site-search-close">
            <Text style={{ fontFamily: font.semi, color: color.black }}>Close</Text>
          </Pressable>
        </View>
        <FlatList data={hits} keyExtractor={(i) => i.h + i.t} keyboardShouldPersistTaps="handled"
          ListEmptyComponent={q.trim() ? <Text style={[type.small, { padding: space.lg }]}>Nothing matches “{q.trim()}”.</Text> : undefined}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="link" onPress={() => { onClose(); open(item.h); }} style={s.hit}>
              <Text style={{ fontFamily: font.semi, fontSize: 16, color: color.black }}>{item.t}</Text>
              <Text style={type.small}>{[GROUP_LABEL[item.g], item.s].filter(Boolean).join(' · ')}</Text>
            </Pressable>
          )} />
      </View>
    </Modal>
  );
}

/** The breadcrumbs under the header of a page: [label, path?] pairs, the last one the page itself. */
export function Crumbs({ trail }: { trail: ReadonlyArray<readonly [string, string?]> }) {
  const { open } = useApp();
  if (trail.length < 2) return null;
  return (
    <View style={s.crumbs} accessibilityRole="none" accessibilityLabel="Breadcrumb" testID="crumbs">
      {trail.map(([label, href], i) => (
        <Text key={`${label}${i}`} style={s.crumb}>
          {i > 0 ? ' / ' : ''}
          {href && i < trail.length - 1 ? <Text style={{ textDecorationLine: 'underline' }} onPress={() => open(href)}>{label}</Text> : label}
        </Text>
      ))}
    </View>
  );
}

const FootList = ({ h, links, v, more = [] }: { h: string; links: readonly FootLink[]; v: { city: string }; more?: Array<{ name: string; path: string }> }) => {
  const { open } = useApp();
  return (
    <View style={s.footCol} accessibilityLabel={h}>
      <Text style={s.footH} accessibilityRole="header">{h}</Text>
      {[...links.map((l) => ({ name: navFill(l.label, v), path: l.href, id: l.testid })), ...more.map((m) => ({ ...m, id: undefined }))].map((l) => (
        <Text key={l.path + l.name} accessibilityRole="link" onPress={() => open(l.path)} style={s.footLink} testID={l.id}>{l.name}</Text>
      ))}
    </View>
  );
};

/** The site's footer, at the end of every public screen. */
export function SiteFooter() {
  const site = useSite();
  const { open } = useApp();
  const f = site.data;
  if (!f) return null;
  const v = { city: f.city, brand: f.brand, area: f.area };
  const on = (l: FootLink) => !l.when || (l.when === 'careers' ? f.careers : f.tracker);
  const ext = (url: string) => void Linking.openURL(url);
  return (
    <View style={s.footer} testID="site-footer">
      <View style={s.band} testID="accident-band">
        <Text style={s.bandText}><Text style={{ fontFamily: font.semi }}>{f.accident.title}</Text> {f.accident.sub}</Text>
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          {f.phone ? <Pressable accessibilityRole="link" onPress={() => ext(`tel:${f.phone}`)} style={[s.btn, s.btnRed]}><Text style={s.btnText}>Call {f.phone_display || 'us'}</Text></Pressable> : null}
          <Pressable accessibilityRole="link" onPress={() => open(f.accident.href)} style={[s.btn, s.btnGhost]}><Text style={s.btnText}>{f.accident.link}</Text></Pressable>
        </View>
      </View>
      {f.tagline ? <Text style={[type.h3, { color: color.white, fontFamily: font.display }]}>{f.tagline}</Text> : null}
      <Text style={[s.footMuted, { marginTop: space.sm }]}>{navFill(FOOTER_BLURB, v)}</Text>
      <Pressable accessibilityRole="link" onPress={() => open(FIND_A_CAR.href)} style={[s.btn, s.btnRed, { alignSelf: 'flex-start', marginTop: space.md }]}>
        <Text style={s.btnText}>{FIND_A_CAR.label}</Text>
      </Pressable>
      <FootList h="Rent" links={RENT_HEAD} v={v} more={[...f.uses, ...RENT_TAIL.map((l) => ({ name: l.label, path: l.href }))]} />
      {f.places.length ? <FootList h="Locations" links={[]} v={v} more={[...f.places, { name: ALL_AREAS.label, path: ALL_AREAS.href }]} /> : null}
      <View style={s.footCol}>
        <Text style={s.footH} accessibilityRole="header">{TALK_TO_US.heading}</Text>
        {f.phone ? <><Text accessibilityRole="link" onPress={() => ext(`tel:${f.phone}`)} style={s.footLink}>{f.phone_display}</Text><Text style={s.footMuted}>{TALK_TO_US.phoneNote}</Text></> : null}
        {f.whatsapp ? <Text accessibilityRole="link" onPress={() => ext(f.whatsapp!)} style={s.footLink}>WhatsApp</Text> : null}
        {f.email ? <Text accessibilityRole="link" onPress={() => ext(`mailto:${f.email}`)} style={s.footLink}>{f.email}</Text> : null}
        <Text style={s.footMuted}>{f.hours}</Text>
        {f.address ? <Text style={s.footMuted} testID="footer-address">{f.address}</Text> : null}
      </View>
      <FootList h={f.brand} links={COMPANY.filter(on)} v={v} more={f.socials.map((x) => ({ name: x.label, path: x.url }))} />
      <FootList h="Legal" links={LEGAL_LINKS} v={v} />
      <FootList h="Browse" links={BROWSE} v={v} />
      {HUB_HEADINGS.map(([h, k]) => (f.hubs[k].length ? <FootList key={h} h={h} links={[]} v={v} more={f.hubs[k]} /> : null))}
      <View style={[s.footCol, { gap: 4 }]}>
        {FOOTER_LEGAL_LINES.map((t) => <Text key={t} style={s.footMuted}>{navFill(t, v)}</Text>)}
        <Text accessibilityRole="link" onPress={() => open(INVESTOR_LINK.href)} style={s.footLink}>{INVESTOR_LINK.label}</Text>
      </View>
      <Image source={LOGO} style={{ width: '100%', height: 64, marginTop: space.xl, opacity: 0.9 }} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no" />
    </View>
  );
}

/** The chat button in the corner of the public screens: opens the live chat (app/chat.tsx). */
export function ChatButton() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Chat with us" onPress={() => router.push('/chat')} style={[s.chat, { bottom: space.lg }]} testID="chat-button">
      <Text style={{ color: color.white, fontSize: 22, lineHeight: 26 }} accessibilityElementsHidden importantForAccessibility="no">✉</Text>
    </Pressable>
  );
}

export type { SiteShell };
const s = StyleSheet.create({
  header: { backgroundColor: color.black },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 56 },
  logo: { height: 22, width: 124 },
  icon: { width: TOUCH - 8, height: TOUCH - 8, alignItems: 'center', justifyContent: 'center' },
  iconText: { color: color.white, fontSize: 24, lineHeight: 28 },
  find: { backgroundColor: color.red, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 8 },
  findText: { color: color.white, fontFamily: font.semi, fontSize: 14 },
  menu: { flex: 1, backgroundColor: color.black },
  menuLink: { paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#333' },
  menuLabel: { color: color.white, fontFamily: font.display, fontSize: 24 },
  menuSub: { color: '#BBBBBB', fontFamily: font.text, fontSize: 14, marginTop: 2 },
  btn: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  btnRed: { backgroundColor: color.red },
  btnLight: { backgroundColor: color.white },
  btnGhost: { borderWidth: 1, borderColor: '#555' },
  btnText: { color: color.white, fontFamily: font.semi, fontSize: 16 },
  searchBox: { flex: 1, backgroundColor: color.white },
  searchInput: { flex: 1, minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, fontFamily: font.text, fontSize: 16, color: color.black },
  hit: { paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  crumbs: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space.lg, paddingTop: space.md },
  crumb: { fontFamily: font.text, fontSize: 13, color: color.muted },
  footer: { backgroundColor: color.black, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, marginTop: space.xl },
  band: { borderWidth: 1, borderColor: '#333', borderRadius: radius.lg, padding: space.lg, marginBottom: space.xl },
  bandText: { color: color.white, fontFamily: font.text, fontSize: 15, lineHeight: 22 },
  footCol: { marginTop: space.xl, gap: space.sm },
  footH: { color: color.white, fontFamily: font.display, fontSize: 18 },
  footLink: { color: '#DDDDDD', fontFamily: font.text, fontSize: 15, paddingVertical: 4 },
  footMuted: { color: '#AAAAAA', fontFamily: font.text, fontSize: 14, lineHeight: 20 },
  chat: { position: 'absolute', right: space.lg, width: 56, height: 56, borderRadius: 28, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', ...shadow }
});
