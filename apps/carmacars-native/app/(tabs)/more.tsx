import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { ADMIN_GROUPS, ADMIN_HUBS, ADMIN_SECTIONS, sectionItems } from '@/shared';
import { color, font, space, type } from '@/theme';
import { Screen } from '@/ui/kit';
import { PortalMenu } from '@/ui/screen/menu';
import { ChatButton, SiteFooter } from '@/ui/site';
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

export default function More() {
  const { open, me } = useApp();
  const router = useRouter();
  const admin = !!me?.roles.admin;
  // REQ-844 slice 3: staff get the staff portal's own menu (the website's rail), above the public pages
  const staff = !admin && !!(me?.roles.va || me?.roles.field);
  return (
    <>
    <Screen padded={false} testID="more">
      <View style={{ padding: space.lg }}>
      {staff ? <PortalMenu home={me?.roles.va ? '/staff' : '/staff/field'} /> : null}
      {admin ? adminGroups().map(([title, items]) => (
        <View key={title} style={{ marginBottom: space.lg }}>
          <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{title}</Text>
          {items.map(([label, path]) => (
            <Pressable key={path} accessibilityRole="link" onPress={() => open(path)} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]} testID={`more-${path.slice(1).replace(/[/?=&]/g, '-')}`}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>{label}</Text>
              <Icon name="next" size={20} tint={color.red} />
            </Pressable>
          ))}
        </View>
      )) : null}
      {/* the portal's tools (the website's header buttons): the assistant, Guide me, Report a bug, Alerts */}
      {admin || staff ? <FrameTools title={(nodes) => <View style={{ marginBottom: space.lg }}><Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>Help</Text>{nodes}</View>} /> : null}
      {GROUPS.filter(([title]) => title === 'Policies' || (!admin && !staff)).map(([title, items]) => (
        <View key={title} style={{ marginBottom: space.lg }}>
          <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{title}</Text>
          {items.map(([label, path]) => (
            <Pressable key={path} accessibilityRole="link" onPress={() => open(path)} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]} testID={`more-${path.slice(1)}`}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>{label}</Text>
              <Icon name="next" size={20} tint={color.red} />
            </Pressable>
          ))}
        </View>
      ))}
      <Pressable accessibilityRole="link" onPress={() => router.push('/profile' as never)} style={s.row}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>Account and settings</Text><Icon name="next" size={20} tint={color.red} /></Pressable>
      </View>
      <SiteFooter />
    </Screen>
    {admin || staff ? null : <ChatButton />}
    </>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line } });
