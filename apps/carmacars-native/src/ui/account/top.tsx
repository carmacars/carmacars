import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp, useLoad } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Small } from '@/ui/kit';

// The renter portal's frame above each account page (web app/account/layout.tsx): "Signed in as" with the address,
// then the guide's first-visit banner (GuideBannerClient): Open the guide, or Not now. As on the site, opening the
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
  return (
    <View style={{ marginBottom: space.md }} testID="account-top">
      <Small>Signed in as <Text style={{ fontFamily: font.semi, color: color.ink }} testID="account-email">{s.email}</Text></Small>
      {s.guide && seen === false ? (
        <Appear><View accessibilityRole="summary" accessibilityLabel="Guide" testID="guide-banner"
          style={{ marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field, gap: space.sm }}>
          <Text style={[type.body, { color: color.ink }]}>New here? Read the {s.guide.name} guide.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button label="Open the guide" onPress={() => { mark(); open(s.guide!.href); }} style={{ marginBottom: 0 }} testID="guide-banner-open" />
            <Button label="Not now" variant="ghost" disabled={busy} style={{ marginBottom: 0 }} testID="guide-banner-dismiss"
              onPress={() => { setBusy(true); mark(); void api.call('account.guideDismiss').catch(() => undefined); }} />
          </View>
        </View></Appear>
      ) : null}
    </View>
  );
}
