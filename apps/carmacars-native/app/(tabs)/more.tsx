import { useRouter } from 'expo-router';
import { portalsFor } from '@/logic/auth/shared-auth';
import { onlyPortal } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { useState } from 'react';
import { ADMIN_GROUPS, ADMIN_HUBS, ADMIN_SECTIONS, DEMOS, sectionItems } from '@/shared';
import { color, font, space, type } from '@/theme';
import { Screen } from '@/ui/kit';
import { SiteFooter } from '@/ui/site';
import { Icon } from '@/ui/icons';
import { FrameTools } from '@/ui/screen/frame-strip';

// More: the app's menu. Renters and visitors get the public pages; Admin and staff get their portal's menu and the
// policies only (owner, Dec 11: no website pages inside a work app).
const GROUPS: Array<[string, Array<[string, string]>]> = [
  ['Renting', [['How it works', '/how-it-works'], ['Requirements and coverage', '/requirements'], ['Delivery', '/delivery'], ['Airports', '/airport-car-rental'], ['Deals', '/deals'], ['FAQ', '/faq']]],
  ['CarmaCars', [['Contact us', '/contact'], ['About', '/about'], ['List your car', '/list-your-car'], ['Careers', '/careers'], ['Guides', '/guides']]],
  ['Policies', [['Terms of use', '/terms'], ['Privacy policy', '/privacy'], ['Cancellation policy', '/cancellation-policy']]]
];

/** REQ-842 slice 2: an Admin's More is the website's Admin menu (web/src/features/admin/nav-groups.ts, hubs.ts), the same
 *  groups and names; a section link lists its pages, each opening its screen. */
function adminGroups(): Array<[string, Array<[string, string]>]> {
  return ADMIN_GROUPS.map((g) => [g.label, g.links.flatMap((l): Array<[string, string]> => {
    const sec = ADMIN_SECTIONS.find((x) => x.label === l.label || x.key === g.key);
    return sec && g.links.length === 1 ? sectionItems(sec, ADMIN_HUBS).map((i) => [i.label, i.href] as [string, string]) : [[l.label, l.href]];
  })]);
}

/** One grouped list (iOS Settings style): a small grey heading, then white rows in a rounded group. */
function Group({ title, items, open, testPrefix }: { title: string; items: Array<[string, string]>; open: (p: string) => void; testPrefix: string }) {
  return (
    <View style={s.group}>
      <Text accessibilityRole="header" style={s.groupH}>{title}</Text>
      <View style={s.box}>
        {items.map(([label, path], i) => (
          <Pressable key={path} accessibilityRole="link" onPress={() => open(path)} style={({ pressed }) => [s.row, i > 0 && s.sep, pressed && { backgroundColor: color.field }]} testID={`${testPrefix}${path.slice(1).replace(/[/?=&]/g, '-')}`}>
            <Text style={s.rowT} numberOfLines={1}>{label}</Text>
            <Icon name="next" size={18} tint={QUIET} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** REQ-1003: the Admin's quick switcher: a demo account of each portal, read only, or the app signed out. */
function PreviewGroup() {
  const { startPreview } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <View style={s.group}>
      <Text accessibilityRole="header" style={s.groupH}>Preview as</Text>
      <View style={s.box}>
        {DEMOS.map((d, i) => (
          <Pressable key={d.key} accessibilityRole="button" accessibilityHint={d.hint} disabled={!!busy}
            onPress={async () => { setErr(null); setBusy(d.key); const e = await startPreview(d.key); setBusy(null); if (e) setErr(e); }}
            style={({ pressed }) => [s.row, i > 0 && s.sep, pressed && { backgroundColor: color.field }]} testID={`preview-${d.key}`}>
            <View style={{ flex: 1, paddingVertical: 8 }}>
              <Text style={s.rowT} numberOfLines={1}>{d.label}</Text>
              <Text style={s.rowH} numberOfLines={1}>{busy === d.key ? 'Opening...' : d.hint}</Text>
            </View>
            <Icon name="next" size={18} tint={QUIET} />
          </Pressable>
        ))}
      </View>
      {err ? <Text style={s.err} accessibilityRole="alert">{err}</Text> : null}
    </View>
  );
}

export default function More() {
  const { open, me, preview } = useApp();
  const router = useRouter();
  // REQ-1253: the roles of the portal this account picked (an Admin who picked Owner sees the owner's More, not the Admin menu)
  const picked = useChosenPortal(me?.user.id);
  const roles = me ? (picked ? onlyPortal(me.roles, picked) : me.roles) : null;
  const several = !!me && !preview && portalsFor(me.roles).length > 1;
  const admin = !!roles?.admin;
  // REQ-1039: staff More = the Help rows (Alerts, Profile, Academy, Assistant, Guide me, Report a bug, Townhall); their
  // hubs are the tabs (the website's rail drew here as floating buttons and repeated them)
  const staff = !admin && !!(roles?.va || roles?.field);
  const work = admin || staff;
  return (
    <>
    <Screen padded={false} testID="more">
      <View style={[{ padding: space.lg }, work && { backgroundColor: GROUPED }]}>
      {admin && !preview ? <PreviewGroup /> : null}
      {/* REQ-1253 (owner, Dec 16: "I don't see the map anywhere"): the maps are one tap from More */}
      {admin ? <Group title="Maps" items={[['Live map', '/admin/live-map'], ['Car tracking', '/admin/vehicles/tracking'], ['Visitors', '/admin/visitors']]} open={open} testPrefix="more-" /> : null}
      {admin ? adminGroups().map(([title, items]) => <Group key={title} title={title} items={items} open={open} testPrefix="more-" />) : null}
      {/* the portal's tools (the website's header buttons): the assistant, Guide me, Report a bug, Alerts */}
      {work ? <FrameTools title={(nodes) => <View style={s.group}><Text accessibilityRole="header" style={s.groupH}>Help</Text><View style={[s.box, s.boxPad]}>{nodes}</View></View>} /> : null}
      {GROUPS.filter(([title]) => title === 'Policies' || !work).map(([title, items]) => <Group key={title} title={title} items={items} open={open} testPrefix="more-" />)}
      <View style={s.box}>
        {several ? <Pressable accessibilityRole="link" onPress={() => router.push('/auth/choose-portal' as never)} style={[s.row, s.sepB]} testID="more-switch-portal"><Text style={s.rowT}>Switch portal</Text><Icon name="next" size={18} tint={QUIET} /></Pressable> : null}
        <Pressable accessibilityRole="link" onPress={() => router.push('/profile' as never)} style={s.row}><Text style={s.rowT}>Account and settings</Text><Icon name="next" size={18} tint={QUIET} /></Pressable>
      </View>
      </View>
      {/* the website's footer (accident help, talk to us, legal) is for renters and visitors, not a work app */}
      {work ? null : <SiteFooter />}
    </Screen>
    
    </>
  );
}
const GROUPED = color.grouped, QUIET = color.groupedMark;
const s = StyleSheet.create({
  group: { marginBottom: space.lg },
  groupH: { fontFamily: font.medium, fontSize: 13, color: color.groupedText, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6, marginLeft: space.md },
  box: { backgroundColor: color.white, borderRadius: 12, overflow: 'hidden' },
  boxPad: { paddingHorizontal: space.md },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.md, gap: space.sm },
  sepB: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.groupedLine },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.groupedLine },
  rowT: { fontFamily: font.text, fontSize: 17, color: color.ink, flex: 1 },
  rowH: { fontFamily: font.text, fontSize: 13, color: color.groupedText, marginTop: 1 },
  err: { fontFamily: font.text, fontSize: 13, color: color.red, marginTop: 6, marginLeft: space.md }
});
