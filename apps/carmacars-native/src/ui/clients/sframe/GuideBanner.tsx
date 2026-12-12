import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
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
    <GuideBannerView name={name} busy={busy} onOpen={() => ctx.open(href)} onDismiss={() => { setBusy(true); setGone(true); void fn('guideDismiss', { portal }).catch(() => undefined); }} />
  );
};

/** The banner itself, one look for every portal (the renter's account frame uses it too). */
export function GuideBannerView({ name, busy, onOpen, onDismiss }: { name: string; busy?: boolean; onOpen: () => void; onDismiss: () => void }) {
  return (
    <View style={s.banner} accessibilityRole="summary" accessibilityLabel="Guide" testID="guide-banner">
      <Text style={s.text}>New here? Read the {name} guide.</Text>
      <View style={s.row}>
        <Button label="Open the guide" onPress={onOpen} style={s.btn} testID="guide-banner-open" />
        <Button label="Not now" variant="ghost" busy={busy} testID="guide-banner-dismiss" style={s.btn} textStyle={{ color: color.white }} onPress={onDismiss} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  // the website's .gd-banner (guides.css): black, a 5 px red bar on the left, white words, small pill buttons
  banner: { gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.md, marginBottom: space.md, backgroundColor: color.black, borderLeftWidth: 5, borderLeftColor: color.red },
  text: { ...type.body, fontFamily: font.semi, fontSize: 14, color: color.white },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  btn: { minHeight: 44, marginBottom: 0, paddingHorizontal: space.md }
});
