import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FadeRow, useFadeFocus } from '@/ui/fade-row';
import { placeOf, type Hub, type Section } from '../../../../../shared.ts';
import { color, font, radius, space } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// The rows on top of a portal page (web/src/features/admin/HubBar.tsx and admin.css .hub): the section row is a grey
// track with the section's name after a red bar and its pages as tabs, the current one a black tile; the page group's
// tabs under it are bordered pills, the current one outlined in red. Both scroll sideways.
type Item = { key: string; label: string; href: string; on: boolean; n?: number };
function Row({ label, items, sub }: { label: string; items: Item[]; sub: boolean }) {
  return (
    <View style={sub ? null : s.track} accessibilityLabel={label}>
      <FadeRow contentContainerStyle={{ gap: space.xs }}>
        {items.map((i) => (
          <Item key={i.key} i={i} sub={sub} />))}
      </FadeRow>
    </View>
  );
}
function Item({ i, sub }: { i: Item; sub: boolean }) {
  const ctx = useScreen();
  const focus = useFadeFocus();
  return (
          <Pressable onLayout={i.on && focus ? (e) => focus(e.nativeEvent.layout.x, e.nativeEvent.layout.width) : undefined} accessibilityRole="link" accessibilityState={{ selected: i.on }} accessibilityLabel={i.n ? `${i.label}, ${i.n}` : i.label} onPress={() => ctx.open(i.href)}
            style={({ pressed }) => [sub ? s.pill : s.tab, i.on && (sub ? s.pillOn : s.tabOn), pressed && !i.on && { backgroundColor: color.white }]}>
            <Text style={[s.tabText, sub && s.pillText, i.on && !sub && { color: color.white }]} numberOfLines={1}>{i.label}</Text>
            {i.n ? <View style={s.count}><Text style={s.countText}>{i.n > 99 ? '99+' : i.n}</Text></View> : null}
          </Pressable>
  );
}
const s = StyleSheet.create({
  // Dec 12 ("This looks rough"): no grey box and no red-tick name (the tab bar names the area): a bare row of pills
  track: {},
  tab: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.white },
  tabOn: { backgroundColor: color.black },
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
      {section ? <Row label={section.label} sub={false} items={section.items.map((i) => ({ key: i.key, label: i.label, href: i.href, on: i === section.current, n: counts[i.href] }))} /> : null}
      {tabs ? <Row label={tabs.hub.label} sub={!!section} items={tabs.hub.tabs.map((t) => ({ key: t.href, label: t.label, href: t.href, on: t === tabs.tab, n: counts[t.href] }))} /> : null}
    </View>
  );
});
