import { useMemo } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { PORTAL, screenHref, sitePath } from '@/logic/links';
import { Busy, Empty, Failed, Screen } from '@/ui/kit';
import { ScreenNodes, setSite } from '@/ui/screen/render';
import type { ScreenCtx } from '@/ui/screen/registry';
import '@/ui/screen/c';

// REQ-842: any portal page of the website (staff, Admin, owner, investor, account), drawn natively from the page itself
// (the mobile API's screen route runs the web page as this person and sends its tree). Filters, tabs and searches open
// the same screen with the new query in place; other pages open as new screens; pull down to load again.
export default function PortalScreen() {
  const { path: raw } = useLocalSearchParams<{ path: string }>();
  const path = typeof raw === 'string' && raw.startsWith('/') ? raw : '/staff';
  const { api, open, config } = useApp();
  const router = useRouter();
  setSite(config?.site_url);
  const doc = useLoad(`screen:${path}`, () => api.call('screen', { query: { path } }));
  const ctx = useMemo<ScreenCtx>(() => ({
    path,
    reload: doc.reload,
    open(href: string) {
      if (href.startsWith('web:')) { void openSite(href.slice(4), config?.site_url); return; }
      const full = sitePath(href.startsWith('?') ? `${path.split('?')[0]}${href}` : href);
      if (!full) return;
      // the same page with another query (a filter, a tab, a search): in place, as the site does
      if (PORTAL.test(full) && full.split('?')[0] === path.split('?')[0]) router.setParams({ path: full.split('#')[0] });
      else open(full);
    }
  }), [path, doc.reload, open, router, config?.site_url]);
  const d = doc.data;
  if (d?.status === 307 && d.redirect) {
    const to = sitePath(d.redirect);
    if (to && PORTAL.test(to)) router.replace(screenHref(to) as never); else if (to) open(to);
  }
  if (doc.loading && !d) return <Busy label="Loading" />;
  if (!d) return <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <Screen onRefresh={doc.reload} refreshing={doc.refreshing} testID={`screen-${path.split('?')[0]}`}>
      <Stack.Screen options={{ title: d.title }} />
      {d.status === 404 ? <Empty title="This page is not available" body="It may have moved, or your account does not open it." /> : <ScreenNodes nodes={d.nodes} ctx={ctx} />}
    </Screen>
  );
}
