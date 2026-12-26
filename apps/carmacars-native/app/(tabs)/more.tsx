import { useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { portalsFor } from '@/logic/auth/shared-auth';
import { onlyPortal } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { useApp } from '@/app-state';
import { ADMIN_GROUPS, ADMIN_HUBS, ADMIN_SECTIONS, DEMOS, sectionItems, type DemoKey } from '@/shared';
import { color, font, radius, space, textSize } from '@/theme';
import { Screen } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { SiteFooter } from '@/ui/site';
import { Icon, type IconName } from '@/ui/icons';
import { useLayout, useWindow } from '@/ui/layout';
import { GAP, IconTile, Nothing, RAISED } from '@/ui/look';
import { FrameTools } from '@/ui/screen/frame-strip';

// More: the app's menu. Renters and visitors get the public pages; Admin and staff get their portal's menu and the
// policies only (the owner, Dec 11: no website pages inside a work app). REQ-1323: the places used most are tiles, the rest
// is one row for each part of the business that opens in place, and the search finds every page by its name.
interface Item { label: string; path: string; icon: IconName; /** the word on its tile, where the name is too long */ short?: string; /** where it is, in the search */ in?: string }

const RENTING: Item[] = [{ label: 'How it works', path: '/how-it-works', icon: 'info' }, { label: 'Requirements and coverage', short: 'Requirements', path: '/requirements', icon: 'shield' }, { label: 'Delivery', path: '/delivery', icon: 'truck' },
  { label: 'Areas', path: '/car-rental', icon: 'map' }, { label: 'Airports', path: '/airport-car-rental', icon: 'plane' }, { label: 'Deals', path: '/deals', icon: 'tag' }];
const COMPANY: Item[] = [{ label: 'Contact us', path: '/contact', icon: 'phone' }, { label: 'FAQ', path: '/faq', icon: 'help' }, { label: 'About', path: '/about', icon: 'home' }, { label: 'List your car', path: '/list-your-car', icon: 'car' }, { label: 'Careers', path: '/careers', icon: 'briefcase' }, { label: 'Guides', path: '/guides', icon: 'book' }];
const POLICIES: Item[] = [{ label: 'Terms of use', path: '/terms', icon: 'file' }, { label: 'Privacy policy', path: '/privacy', icon: 'lock' }, { label: 'Cancellation policy', path: '/cancellation-policy', icon: 'calendar' }];

/** An Admin's tiles: the maps are one tap from More (REQ-1253, the owner, Dec 16: "I don't see the map anywhere"). */
const TILES: Item[] = [{ label: 'Live map', path: '/admin/live-map', icon: 'map' }, { label: 'Car tracking', path: '/admin/vehicles/tracking', icon: 'pin' }, { label: 'Visitors', path: '/admin/visitors', icon: 'eye' },
  { label: 'Overview', path: '/admin/overview', icon: 'chart' }, { label: 'Requests', path: '/admin/requests', icon: 'mail' }, { label: 'Calendar', path: '/admin/calendar', icon: 'calendar' }];
const GROUP_ICON: Record<string, IconName> = { today: 'check', bookings: 'calendar', cars: 'car', people: 'users', marketing: 'megaphone', money: 'wallet', settings: 'gear' };

const linkId = (path: string) => `more-${path.slice(1).replace(/[/?=&]/g, '-')}`;

/** REQ-842 slice 2: an Admin's More is the website's Admin menu (web/src/features/admin/nav-groups.ts, hubs.ts), the same
 *  groups and names; a section link lists its pages, each opening its screen. all: every page under them, for the search. */
interface Part { key: string; label: string; icon: IconName; items: Item[]; all: Item[] }
function adminParts(): Part[] {
  return ADMIN_GROUPS.map((g) => {
    const icon = GROUP_ICON[g.key] ?? 'grid';
    const items: Item[] = [], all: Item[] = [];
    const add = (label: string, path: string) => { items.push({ label, path, icon, in: g.label }); all.push({ label, path, icon, in: g.label }); };
    const tabs = (key: string) => { const h = ADMIN_HUBS.find((x) => x.key === key); for (const t of h ? [...h.tabs, ...(h.actions ?? [])] : []) all.push({ label: t.label, path: t.href, icon, in: h!.label }); };
    for (const l of g.links) {
      const sec = ADMIN_SECTIONS.find((x) => x.label === l.label || x.key === g.key);
      if (sec && g.links.length === 1) for (const i of sectionItems(sec, ADMIN_HUBS)) { add(i.label, i.href); if (i.hub) tabs(i.hub.key); }
      else { add(l.label, l.href); const h = ADMIN_HUBS.find((x) => x.tabs[0]?.href === l.href); if (h) tabs(h.key); }
    }
    return { key: g.key, label: g.label, icon, items, all };
  });
}

const slide = () => LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'));

/** Raised tiles, three to a row (two when the phone's text is large, up to six on an iPad). */
function Tiles({ items, open }: { items: Item[]; open: (p: string) => void }) {
  const big = useWindowDimensions().fontScale > 1;
  const n = useWindow().width >= 640 ? 6 : big ? 2 : 3;
  const rows = Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, i * n + n));
  return (
    <View style={{ gap: GAP, marginBottom: space.xl }}>
      {rows.map((r) => (
        <View key={r[0]!.path} style={{ flexDirection: 'row', gap: GAP }}>
          {r.map((t) => (
            <Pressable key={t.path} accessibilityRole="link" accessibilityLabel={t.label} onPress={() => open(t.path)} testID={linkId(t.path)} style={({ pressed }) => [RAISED, s.tile, pressed && { backgroundColor: color.field }]}>
              <IconTile icon={t.icon} size={40} />
              {/* one word gets smaller on a folded iPhone Duo, never broken in two */}
              <Text style={s.tileT} numberOfLines={/ /.test(t.short ?? t.label) ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.8}>{t.short ?? t.label}</Text>
            </Pressable>
          ))}
          {Array.from({ length: n - r.length }, (_, i) => <View key={i} style={{ flex: 1, paddingHorizontal: 10 }} />)}
        </View>
      ))}
    </View>
  );
}

const Links = ({ title, items, open }: { title?: string; items: Item[]; open: (p: string) => void }) => (
  <ListGroup title={title}>{items.map((i) => <ListRow key={i.path} icon={i.icon} label={i.label} role="link" onPress={() => open(i.path)} testID={linkId(i.path)} />)}</ListGroup>
);

/** One row that opens in place: a part of the business, or Preview as. */
function Fold({ icon, title, sub, on, onPress, children, testID }: { icon: IconName; title: string; sub: string; on: boolean; onPress: () => void; children: ReactNode; testID: string }) {
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityLabel={title} accessibilityHint={sub} onPress={() => { slide(); onPress(); }} testID={testID} style={({ pressed }) => [s.fold, pressed && { backgroundColor: color.field }]}>
        <IconTile icon={icon} size={40} tone={on ? 'ink' : 'light'} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.foldT}>{title}</Text>
          {on ? null : <Text style={s.foldS} numberOfLines={1}>{sub}</Text>}
        </View>
        <View style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }}><Icon name="down" size={18} tint={QUIET} /></View>
      </Pressable>
      {on ? <View style={s.inner}>{children}</View> : null}
    </View>
  );
}
function Inner({ label, hint, role, onPress, busy, disabled, testID }: { label: string; hint?: string; role: 'link' | 'button'; onPress: () => void; busy?: boolean; disabled?: boolean; testID: string }) {
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.fill }]} testID={testID}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowT}>{label}</Text>
        {hint ? <Text style={s.foldS} numberOfLines={1}>{busy ? 'Opening...' : hint}</Text> : null}
      </View>
      <Icon name="next" size={16} tint={QUIET} />
    </Pressable>
  );
}

/** REQ-1003: the Admin's quick switcher: a demo account of each portal, read only, or the app signed out. */
function Preview({ on, onPress }: { on: boolean; onPress: () => void }) {
  const { startPreview } = useApp();
  const [busy, setBusy] = useState<DemoKey | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const start = async (k: DemoKey) => { setErr(null); setBusy(k); const e = await startPreview(k); setBusy(null); if (e) setErr(e); };
  return (
    <View style={[s.box, { marginBottom: space.xl }]}>
      <Fold icon="swap" title="Preview as" sub="See the app as a renter, an owner or staff" on={on} onPress={onPress} testID="more-preview">
        {DEMOS.map((d) => <Inner key={d.key} label={d.label} hint={d.hint} role="button" busy={busy === d.key} disabled={!!busy} onPress={() => void start(d.key)} testID={`preview-${d.key}`} />)}
        {err ? <Text style={s.err} accessibilityRole="alert">{err}</Text> : null}
      </Fold>
    </View>
  );
}

export default function More() {
  const { open, me, preview } = useApp();
  const router = useRouter();
  const l = useLayout();
  // REQ-1253: the roles of the portal this account picked (an Admin who picked Owner sees the owner's More, not the Admin menu)
  const picked = useChosenPortal(me?.user.id);
  const roles = me ? (picked ? onlyPortal(me.roles, picked) : me.roles) : null;
  const several = !!me && !preview && portalsFor(me.roles).length > 1;
  const admin = !!roles?.admin;
  // REQ-1039: staff More = the Help rows (Alerts, Profile, Academy, Assistant, Guide me, Report a bug, Townhall); their
  // hubs are the tabs (the website's rail drew here as floating buttons and repeated them)
  const staff = !admin && !!(roles?.va || roles?.field);
  const work = admin || staff;
  const parts = useMemo(() => (admin ? adminParts() : []), [admin]);
  const [on, setOn] = useState<string | null>(null);
  const toggle = (k: string) => setOn((x) => (x === k ? null : k));
  const [q, setQ] = useState('');
  const find = useDeferredValue(q.trim().toLowerCase());
  const hits = useMemo(() => {
    if (!find) return [];
    const words = find.split(/\s+/);
    const seen = new Set<string>();
    return [...TILES, ...parts.flatMap((p) => p.all), ...POLICIES].filter((i) => { const t = `${i.label} ${i.in ?? ''}`.toLowerCase(); return words.every((w) => t.includes(w)) && !seen.has(i.path) && !!seen.add(i.path); })
      .sort((a, b) => Number(b.label.toLowerCase().startsWith(find)) - Number(a.label.toLowerCase().startsWith(find))).slice(0, 30);
  }, [find, parts]);
  return (
    <Screen grouped padded={work} testID="more">
      <View style={work ? undefined : l.tablet ? { width: '100%', maxWidth: l.frame, alignSelf: 'center', paddingHorizontal: l.gutter, paddingTop: space.lg } : { padding: space.lg, paddingBottom: 0 }}>
      {admin ? (
        <View style={s.search}>
          <Icon name="search" size={20} tint={color.groupedText} />
          <TextInput value={q} onChangeText={setQ} placeholder="Find a page" placeholderTextColor={color.groupedText} accessibilityLabel="Find a page" autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={s.searchT} testID="more-search" />
          {q ? <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={12} onPress={() => setQ('')}><Icon name="close" size={18} tint={color.groupedText} /></Pressable> : null}
        </View>
      ) : null}
      {find ? (hits.length
        ? <ListGroup>{hits.map((i) => <ListRow key={i.path} icon={i.icon} label={i.label} hint={i.in} role="link" onPress={() => open(i.path)} testID={`find-${i.path.slice(1).replace(/[/?=&]/g, '-')}`} />)}</ListGroup>
        : <Nothing icon="search" title="No page with that name" body="Try another word, such as payouts, tolls or staff." />
      ) : (<>
        {admin ? <Tiles items={TILES} open={open} /> : work ? null : <Tiles items={RENTING} open={open} />}
        {parts.length ? (
          <View style={[s.box, { marginBottom: space.lg }]}>
            {parts.map((p, i) => (
              <View key={p.key} style={i > 0 && s.sep}>
                <Fold icon={p.icon} title={p.label} sub={p.items.map((x) => x.label).join(', ')} on={on === p.key} onPress={() => toggle(p.key)} testID={`more-part-${p.key}`}>
                  {p.items.map((x) => <Inner key={x.path} label={x.label} role="link" onPress={() => open(x.path)} testID={linkId(x.path)} />)}
                </Fold>
              </View>
            ))}
          </View>
        ) : null}
        {admin && !preview ? <Preview on={on === 'preview'} onPress={() => toggle('preview')} /> : null}
        {/* the portal's tools (the website's header buttons): the assistant, Guide me, Report a bug, Alerts */}
        {work ? <FrameTools title={(nodes) => <View style={{ marginBottom: space.lg }}><Text accessibilityRole="header" style={s.groupH}>Help</Text><View style={s.tools}><View style={{ marginBottom: -1 }}>{nodes}</View></View></View>} /> : null}
        <ListGroup title="Your account">
          {several ? <ListRow icon="swap" label="Switch portal" role="link" onPress={() => router.push('/auth/choose-portal' as never)} testID="more-switch-portal" /> : null}
          <ListRow icon="gear" label="Account and settings" role="link" onPress={() => router.push('/profile' as never)} testID="more-account" />
        </ListGroup>
        {work ? null : <Links title="CarmaCars" items={COMPANY} open={open} />}
        {/* a renter's or a visitor's are in the footer below */}
        {work ? <Links title="Policies" items={POLICIES} open={open} /> : null}
      </>)}
      </View>
      {/* the website's footer (accident help, talk to us, legal) is for renters and visitors, not a work app */}
      {work ? null : <SiteFooter />}
    </Screen>
  );
}
const QUIET = color.onDark, HAIR = color.groupedLine;
const s = StyleSheet.create({
  search: { ...RAISED, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, marginBottom: space.lg },
  searchT: { flex: 1, minWidth: 0, minHeight: 48, fontFamily: font.text, fontSize: textSize.lead, color: color.ink, outlineWidth: 0 },
  tile: { flex: 1, minHeight: 100, paddingVertical: 12, paddingHorizontal: 10, gap: 10, justifyContent: 'space-between' },
  tileT: { fontFamily: font.semi, fontSize: 13, lineHeight: 18, color: color.ink },
  box: { ...RAISED, overflow: 'hidden' },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10 },
  foldT: { fontFamily: font.semi, fontSize: textSize.lead, lineHeight: 22, color: color.ink },
  foldS: { fontFamily: font.text, fontSize: 13, lineHeight: 18, color: color.groupedText },
  inner: { backgroundColor: color.wash, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingLeft: 66, paddingRight: 16, paddingVertical: 6 },
  rowT: { fontFamily: font.text, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  groupH: { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 23, color: color.ink, marginBottom: 8, marginLeft: 4 },
  tools: { backgroundColor: color.white, borderRadius: 16, overflow: 'hidden', paddingHorizontal: space.md },
  err: { fontFamily: font.text, fontSize: textSize.sm, color: color.red, paddingHorizontal: 16, paddingVertical: 8 }
});
