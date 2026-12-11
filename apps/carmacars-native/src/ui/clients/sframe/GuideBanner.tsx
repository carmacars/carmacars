import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useFn } from './parts';

// The first-visit banner (web/src/features/guides/GuideClient.tsx GuideBannerClient): open the guide, or dismiss it
// (recorded for the person). Hidden on the guide itself.
export const GuideBanner: ClientComp<{ portal: string; href: string; name: string }> = ({ p: { portal, href, name }, ctx }) => {
  const fn = useFn();
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (gone || ctx.path.split('?')[0] === href) return null;
  return (
    <View style={s.banner} accessibilityRole="summary" accessibilityLabel="Guide" testID="guide-banner">
      <Text style={s.text}>New here? Read the {name} guide.</Text>
      <View style={s.row}>
        <Button label="Open the guide" onPress={() => ctx.open(href)} />
        <Button label="Not now" variant="ghost" busy={busy} testID="guide-banner-dismiss"
          onPress={() => { setBusy(true); setGone(true); void fn('guideDismiss', { portal }).catch(() => undefined); }} />
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  banner: { gap: space.sm, padding: space.md, marginBottom: space.md, borderRadius: radius.md, backgroundColor: color.field, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  text: { ...type.body, color: color.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }
});
