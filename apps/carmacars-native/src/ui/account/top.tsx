import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useApp, useLoad } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { color, font, space } from '@/theme';
import { Appear, Button } from '@/ui/kit';

// The renter portal's frame above each account page (web app/account/layout.tsx): the guide's first-visit banner (GuideBannerClient): Open the guide, or Not now. As on the site, opening the
// guide ends the banner on this device; Not now ends it for the person (the database) and on this device.
const SEEN = 'guide-seen-renter';

export function RenterTop() {
  const { api, open } = useApp();
  const shell = useLoad<{ email: string; guide: { href: string; name: string } | null }>('account:shell', () => api.call('account.shell'));
  const [seen, setSeen] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getFlag(SEEN).then((v) => setSeen(v === '1')); }, []);
  const s = shell.data;
  if (!s) return null;
  const mark = () => { setSeen(true); void setFlag(SEEN, '1'); };
  if (!s.guide || seen !== false) return null;
  const guide = s.guide;
  // who is signed in shows in Account (the app's own tab), not over every page. REQ-998: a light card, never a black
  // banner across a tab: the guide's name, Open and Not now
  return (
    <Appear><View style={st.card} testID="account-top">
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.title}>New here?</Text>
        <Text style={st.sub} numberOfLines={2}>{`Read the ${guide.name} guide: what happens at each step.`}</Text>
      </View>
      <Button label="Open" variant="text" size="sm" onPress={() => { mark(); open(guide.href); }} testID="guide-open" />
      <Button label="Not now" variant="text" size="sm" busy={busy} onPress={() => { setBusy(true); mark(); void api.call('account.guideDismiss').catch(() => undefined); }} testID="guide-dismiss" style={{ opacity: 0.7 }} />
    </View></Appear>
  );
}
const st = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.lg, backgroundColor: color.white, borderRadius: 16, paddingVertical: space.sm, paddingLeft: space.md, paddingRight: space.lg, marginBottom: space.md },
  title: { fontFamily: font.semi, fontSize: 15, color: color.ink },
  sub: { fontFamily: font.text, fontSize: 13, color: color.groupedText }
});
