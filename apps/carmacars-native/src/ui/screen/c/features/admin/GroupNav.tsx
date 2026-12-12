import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { currentLink, type NavGroup } from '../../../../../shared.ts';
import { color, font, space, type } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';
import { Icon } from '@/ui/icons';

// The portal's menu (web/src/features/admin/GroupNav.tsx): the role's groups with plain names, the current group and the
// role's own groups open, the page shown highlighted, counts beside the links. In the app it is the More screen.
const Count = ({ n }: { n?: number }) => (n ? <View style={s.count}><Text style={s.countText}>{n > 99 ? '99+' : n}</Text></View> : null);
function LinkRow({ label, href, on, n }: { label: string; href: string; on: boolean; n?: number }) {
  const ctx = useScreen();
  return (
    <Pressable accessibilityRole="link" accessibilityState={{ selected: on }} accessibilityLabel={n ? `${label}, ${n}` : label} onPress={() => ctx.open(href)}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]}>
      <Text style={[type.body, { flex: 1, color: on ? color.red : color.ink, fontFamily: on ? font.semi : font.medium }]}>{label}</Text>
      <Count n={n} />
      <Icon name="next" size={18} tint={color.ink} />
    </Pressable>
  );
}
registerClient('features/admin/GroupNav.tsx#GroupNav', ({ p }) => {
  const ctx = useScreen();
  const groups = (p.groups ?? []) as NavGroup[]; const counts = (p.counts ?? {}) as Record<string, number>; const always = (p.alwaysOpen ?? []) as string[];
  const [path = '', query = ''] = ctx.path.split('?');
  const { group: cur, link: here } = currentLink(groups, path, query);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <View accessibilityLabel={String(p.label ?? 'Menu')} testID={String(p.testId ?? 'nav')}>
      {groups.map((g) => {
        const total = g.links.reduce((n, l) => n + (counts[l.href] ?? 0), 0);
        if (g.links.length === 1) return <LinkRow key={g.key} label={g.label} href={g.links[0]!.href} on={here?.href === g.links[0]!.href} n={total} />;
        const expanded = open[g.key] ?? (cur?.key === g.key || always.includes(g.key) || true);
        return (
          <View key={g.key} style={{ marginBottom: space.md }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen({ ...open, [g.key]: !expanded })} style={s.head} testID={`nav-group-${g.key}`}>
              <Text accessibilityRole="header" style={[type.h2, { flex: 1 }]}>{g.label}</Text>
              {!expanded ? <Count n={total} /> : null}
              <Text style={s.chev}>{expanded ? '−' : '+'}</Text>
            </Pressable>
            {expanded ? g.links.map((l) => (
              <View key={l.href}>
                {l.section ? <Text style={[type.eyebrow, { color: color.muted, marginTop: space.sm }]}>{l.section}</Text> : null}
                <LinkRow label={l.label} href={l.href} on={here?.href === l.href} n={counts[l.href]} />
              </View>
            )) : null}
          </View>
        );
      })}
    </View>
  );
});
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: space.sm },
  chev: { color: color.red, fontSize: 20 },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  countText: { color: color.white, fontFamily: font.semi, fontSize: 12 }
});
