import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { placeOf, type Hub, type Section } from '../../../../../shared.ts';
import { color, font, radius, space } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// The rows on top of a portal page (web/src/features/admin/HubBar.tsx and admin.css .hub): the section row is a grey
// track with the section's name after a red bar and its pages as tabs, the current one a black tile; the page group's
// tabs under it are bordered pills, the current one outlined in red. Both scroll sideways.
type Item = { key: string; label: string; href: string; on: boolean; n?: number };
function Row({ label, items, show, sub }: { label: string; items: Item[]; show: boolean; sub: boolean }) {
  const ctx = useScreen();
  return (
    <View style={sub ? null : s.track} accessibilityLabel={label}>
      {show ? <View style={s.nameRow}><View style={s.bar} /><Text style={s.name}>{label}</Text></View> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: sub ? space.xs : 4 }}>
        {items.map((i) => (
          <Pressable key={i.key} accessibilityRole="link" accessibilityState={{ selected: i.on }} accessibilityLabel={i.n ? `${i.label}, ${i.n}` : i.label} onPress={() => ctx.open(i.href)}
            style={({ pressed }) => [sub ? s.pill : s.tab, i.on && (sub ? s.pillOn : s.tabOn), pressed && !i.on && { backgroundColor: color.white }]}>
            <Text style={[s.tabText, sub && s.pillText, i.on && !sub && { color: color.white }]} numberOfLines={1}>{i.label}</Text>
            {i.n ? <View style={s.count}><Text style={s.countText}>{i.n > 99 ? '99+' : i.n}</Text></View> : null}
          </Pressable>))}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  track: { gap: 4, paddingTop: space.sm, paddingBottom: 5, paddingHorizontal: 5, backgroundColor: color.track, borderWidth: 1, borderColor: color.line, borderRadius: radius.lg },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: space.sm },
  bar: { width: 4, height: 16, borderRadius: 4, backgroundColor: color.red },
  name: { fontFamily: font.display, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: color.ink },
  tab: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, borderRadius: 12 },
  tabOn: { backgroundColor: color.black, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 6 } },
  tabText: { fontFamily: font.semi, fontSize: 15, color: '#474747' },
  pill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: '#C9C9C9', backgroundColor: color.white },
  pillOn: { borderColor: color.red, borderWidth: 2 },
  pillText: { fontSize: 13, color: color.ink },
  count: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: font.semi, fontSize: 11, color: color.white }
});
registerClient('features/admin/HubBar.tsx#HubBar', ({ p }) => {
  const ctx = useScreen();
  const hubs = (p.hubs ?? []) as Hub[]; const sections = (p.sections ?? []) as Section[]; const counts = (p.counts ?? {}) as Record<string, number>;
  const [path = '', query = ''] = ctx.path.split('?');
  const { section, hub } = placeOf(sections, hubs, path, query);
  const tabs = hub && hub.hub.tabs.length > 1 && (!section || section.current.key === hub.hub.key) ? hub : null;
  if (!section && !tabs) return null;
  return (
    <View style={{ marginBottom: space.md, gap: space.sm }} testID="hub-rows">
      {section ? <Row label={section.label} show sub={false} items={section.items.map((i) => ({ key: i.key, label: i.label, href: i.href, on: i === section.current, n: counts[i.href] }))} /> : null}
      {tabs ? <Row label={tabs.hub.label} show={!section} sub={!!section} items={tabs.hub.tabs.map((t) => ({ key: t.href, label: t.label, href: t.href, on: t === tabs.tab, n: counts[t.href] }))} /> : null}
    </View>
  );
});
