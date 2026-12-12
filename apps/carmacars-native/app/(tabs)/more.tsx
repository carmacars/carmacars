import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { useState } from 'react';
import { ADMIN_GROUPS, ADMIN_HUBS, ADMIN_SECTIONS, DEMOS, sectionItems } from '@/shared';
import { color, font, space, type } from '@/theme';
import { Screen } from '@/ui/kit';
import { useStaffMenu } from '@/ui/screen/menu';
import { SiteFooter } from '@/ui/site';
import { Icon } from '@/ui/icons';
import { FrameTools } from '@/ui/screen/frame-strip';

// More: the app's menu. Renters and visitors get the public pages; Admin and staff get their portal's menu and the
// policies only (Abbas, Dec 11: no website pages inside a work app).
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

/** REQ-1039 (Dec 12): staff More is a grouped list like the Admin's (the website's rail drew as floating buttons): the
 *  role's hubs are the tabs, Help holds the tools, so this group holds the pages the tabs do not: profile, training and
 *  the townhall (its day and time from the rail's townhall line). */
function StaffGroup({ va, open }: { va: boolean; open: (p: string) => void }) {
  const townhall = useStaffMenu(va ? '/staff' : '/staff/field');
  const items: Array<[string, string]> = [['Profile', '/staff/profile'], [va ? 'Academy' : 'Training', va ? '/staff/academy' : '/staff/field/training'], [townhall ? `Townhall, ${townhall}` : 'Townhall', '/staff/townhall']];
  return <Group title="Your work" items={items} open={open} testPrefix="more-" />;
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
  const admin = !!me?.roles.admin;
  // REQ-844 slice 3: staff get the staff portal's own menu (the website's rail), above the public pages
  const staff = !admin && !!(me?.roles.va || me?.roles.field);
  const work = admin || staff;
  return (
    <>
    <Screen padded={false} testID="more">
      <View style={[{ padding: space.lg }, work && { backgroundColor: GROUPED }]}>
      {staff ? <StaffGroup va={!!me?.roles.va} open={open} /> : null}
      {admin && !preview ? <PreviewGroup /> : null}
      {admin ? adminGroups().map(([title, items]) => <Group key={title} title={title} items={items} open={open} testPrefix="more-" />) : null}
      {/* the portal's tools (the website's header buttons): the assistant, Guide me, Report a bug, Alerts */}
      {work ? <FrameTools title={(nodes) => <View style={s.group}><Text accessibilityRole="header" style={s.groupH}>Help</Text><View style={[s.box, s.boxPad]}>{nodes}</View></View>} /> : null}
      {GROUPS.filter(([title]) => title === 'Policies' || !work).map(([title, items]) => <Group key={title} title={title} items={items} open={open} testPrefix="more-" />)}
      <View style={s.box}>
        <Pressable accessibilityRole="link" onPress={() => router.push('/profile' as never)} style={s.row}><Text style={s.rowT}>Account and settings</Text><Icon name="next" size={18} tint={QUIET} /></Pressable>
      </View>
      </View>
      {/* the website's footer (accident help, talk to us, legal) is for renters and visitors, not a work app */}
      {work ? null : <SiteFooter />}
    </Screen>
    
    </>
  );
}
const GROUPED = '#F2F2F7', QUIET = '#C4C4C7';
const s = StyleSheet.create({
  group: { marginBottom: space.lg },
  groupH: { fontFamily: font.medium, fontSize: 13, color: '#6E6E73', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6, marginLeft: space.md },
  box: { backgroundColor: color.white, borderRadius: 12, overflow: 'hidden' },
  boxPad: { paddingHorizontal: space.md },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.md, gap: space.sm },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#C6C6C8' },
  rowT: { fontFamily: font.text, fontSize: 17, color: color.ink, flex: 1 },
  rowH: { fontFamily: font.text, fontSize: 13, color: '#6E6E73', marginTop: 1 },
  err: { fontFamily: font.text, fontSize: 13, color: color.red, marginTop: 6, marginLeft: space.md }
});
