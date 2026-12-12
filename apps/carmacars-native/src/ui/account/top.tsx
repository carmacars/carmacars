import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApp, useLoad } from '@/app-state';
import { getFlag, setFlag } from '@/native';
import { space } from '@/theme';
import { Appear } from '@/ui/kit';
import { GuideBannerView } from '@/ui/clients/sframe/GuideBanner';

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
  // who is signed in shows in Account (the app's own tab), not over every page
  return (
    <View style={{ marginBottom: space.md }} testID="account-top">
      <Appear><GuideBannerView name={guide.name} busy={busy} onOpen={() => { mark(); open(guide.href); }}
        onDismiss={() => { setBusy(true); mark(); void api.call('account.guideDismiss').catch(() => undefined); }} /></Appear>
    </View>
  );
}
