import { useContext, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter, useSegments } from 'expo-router';
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { railOf } from '@/logic/rail';
import { color, font, textSize } from '@/theme';
import { Icon } from '@/ui/icons';
import { RailCtx, useRail } from '@/ui/layout';
import { useTabItems } from '@/ui/tab-items';

/** The phone's clock and battery are in the iPhone Duo's strip. */
export function useStrip(): boolean {
  const insets = useContext(SafeAreaInsetsContext);
  return Platform.OS !== 'android' && !!insets && !!railOf(insets);
}

/** The app's frame: beside the iPhone Duo's strip everything in it is a narrower screen with nothing kept free at that
 *  side, so no page, header or sheet has to know about it. Everywhere else it adds nothing. The parts stay mounted when
 *  the phone is folded or opened, so what is open and typed stays. */
export function RailFrame({ tabs, children }: { tabs: boolean; children: ReactNode }) {
  const insets = useContext(SafeAreaInsetsContext);
  const frame = useContext(SafeAreaFrameContext);
  const rail = Platform.OS !== 'android' && insets ? railOf(insets) : null;
  const w = rail?.width ?? 0;
  return (
    <View style={{ flex: 1, backgroundColor: rail ? color.black : color.white }}>
      <View style={{ flex: 1, ...(rail ? { [rail.side === 'left' ? 'marginLeft' : 'marginRight']: w } : null) }}>
        <SafeAreaInsetsContext.Provider value={insets && rail ? { ...insets, [rail.side]: 0 } : insets}>
          <SafeAreaFrameContext.Provider value={frame && rail ? { ...frame, x: frame.x + (rail.side === 'left' ? w : 0), width: frame.width - w } : frame}>
            <RailCtx.Provider value={rail}>{children}</RailCtx.Provider>
          </SafeAreaFrameContext.Provider>
        </SafeAreaInsetsContext.Provider>
      </View>
      {rail && tabs ? <RailCtx.Provider value={rail}><RailTabs bottom={insets?.bottom ?? 0} /></RailCtx.Provider> : null}
    </View>
  );
}

/** The tabs in the strip, from its bottom edge up: the clock and the camera have its top. */
function RailTabs({ bottom }: { bottom: number }) {
  const rail = useRail();
  const items = useTabItems();
  const router = useRouter();
  const path = usePathname();
  const at = useSegments() as string[];
  if (!rail || path === '/sign-in' || path === '/two-step' || path.startsWith('/auth/')) return null;
  const on = at[0] === '(tabs)' ? at[1] ?? 'index' : null;
  return (
    <View style={[s.wrap, { width: rail.width, [rail.side]: 0, paddingBottom: Math.max(bottom, 12) }]} pointerEvents="box-none">
      <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false} accessibilityRole="tablist" testID="rail-tabs">
        {items.filter((t) => t.mine).map((t) => {
          const now = on === t.file;
          return (
            <Pressable key={t.tab} accessibilityRole="tab" accessibilityState={{ selected: now }} accessibilityLabel={t.label} testID={`rail-${t.tab}`}
              onPress={() => router.navigate((t.file === 'index' ? '/' : `/${t.file}`) as never)} style={({ pressed }) => [s.tab, pressed && { opacity: 0.6 }]}>
              <Icon name={t.icon} tint={now ? color.white : color.onDarkSoft} size={24} />
              <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.label, { color: now ? color.white : color.onDarkSoft }]}>{t.label}</Text>
              <View style={[s.mark, now && { backgroundColor: color.red }]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  // the clock and the camera have the top of the strip
  wrap: { position: 'absolute', bottom: 0, top: 200, justifyContent: 'flex-end' },
  tab: { minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4 },
  label: { fontSize: textSize.cap, lineHeight: 14, fontFamily: font.semi, textAlign: 'center' },
  mark: { width: 18, height: 2, borderRadius: 1, backgroundColor: 'transparent' }
});
