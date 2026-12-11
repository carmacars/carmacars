import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// The role's most used pages (web/src/features/top-bar/TopLinks.tsx, REQ-143), with their counts: a row of large buttons
// at the top of the More screen.
type TopLink = { href: string; label: string; count?: string };
registerClient('features/top-bar/TopLinks.tsx#TopLinks', ({ p }) => {
  const ctx = useScreen();
  const links = (p.links ?? []) as TopLink[]; const counts = (p.counts ?? {}) as Record<string, number>;
  return (
    <View style={s.grid}>
      {links.map((l) => {
        const n = l.count ? counts[l.count] ?? 0 : 0;
        return (
          <Pressable key={l.href} accessibilityRole="link" accessibilityLabel={n > 0 ? `${l.label}, ${n}` : l.label} onPress={() => ctx.open(l.href)} style={({ pressed }) => [s.cell, pressed && { backgroundColor: color.field }]}>
            <Text style={[type.label, { textAlign: 'center' }]} numberOfLines={2}>{l.label}</Text>
            {n > 0 ? <View style={s.n}><Text style={s.nt}>{n > 99 ? '99+' : n}</Text></View> : null}
          </Pressable>
        );
      })}
    </View>
  );
});
const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg },
  cell: { flexBasis: '30%', flexGrow: 1, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: color.line, alignItems: 'center', justifyContent: 'center', padding: space.sm },
  n: { position: 'absolute', top: 4, right: 6, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  nt: { color: color.white, fontFamily: font.semi, fontSize: 11 }
});
