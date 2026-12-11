import { ScrollView, Text, View } from 'react-native';
import { placeOf, type Hub, type Section } from '../../../../../shared.ts';
import { Chip } from '@/ui/kit';
import { color, space, type } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// The rows on top of a portal page (web/src/features/admin/HubBar.tsx, r27): the section's pages, then the page group's
// tabs, each a row of chips that scrolls sideways with the current one chosen. Nothing on a page outside them.
function Row({ label, items, show }: { label: string; items: Array<{ key: string; label: string; href: string; on: boolean; n?: number }>; show: boolean }) {
  const ctx = useScreen();
  return (
    <View style={{ marginBottom: space.sm }} accessibilityLabel={label}>
      {show ? <Text style={[type.eyebrow, { color: color.muted, marginBottom: space.xs }]}>{label}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {items.map((i) => <Chip key={i.key} label={i.n ? `${i.label} ${i.n}` : i.label} on={i.on} onPress={() => ctx.open(i.href)} />)}
      </ScrollView>
    </View>
  );
}
registerClient('features/admin/HubBar.tsx#HubBar', ({ p }) => {
  const ctx = useScreen();
  const hubs = (p.hubs ?? []) as Hub[]; const sections = (p.sections ?? []) as Section[]; const counts = (p.counts ?? {}) as Record<string, number>;
  const [path = '', query = ''] = ctx.path.split('?');
  const { section, hub } = placeOf(sections, hubs, path, query);
  const tabs = hub && hub.hub.tabs.length > 1 && (!section || section.current.key === hub.hub.key) ? hub : null;
  if (!section && !tabs) return null;
  return (
    <View style={{ marginBottom: space.md }} testID="hub-rows">
      {section ? <Row label={section.label} show items={section.items.map((i) => ({ key: i.key, label: i.label, href: i.href, on: i === section.current, n: counts[i.href] }))} /> : null}
      {tabs ? <Row label={tabs.hub.label} show={!section} items={tabs.hub.tabs.map((t) => ({ key: t.href, label: t.label, href: t.href, on: t === tabs.tab, n: counts[t.href] }))} /> : null}
    </View>
  );
});
