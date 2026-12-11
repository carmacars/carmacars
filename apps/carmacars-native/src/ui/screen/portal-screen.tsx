import { useEffect, useMemo } from 'react';
import { Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { PORTAL, screenHref, sitePath } from '@/logic/links';
import { Busy, Empty, Failed, Screen } from '@/ui/kit';
import { ScreenNodes, setSite } from './render';
import type { ScreenCtx } from './registry';
import './c';

// REQ-844: a portal page of the website (staff, Admin, owner, investor, account), drawn natively from the page itself
// (the mobile API's screen route runs the web page as this person, inside its portal frame, and sends its tree).
// Filters, tabs and searches open the same page with the new query in place (onPath); other pages open as new screens;
// pull down to load again. Used by app/s.tsx and by the staff tabs.
export function PortalScreen({ path, onPath, title = true }: { path: string; onPath: (full: string) => void; title?: boolean }) {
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
      if (PORTAL.test(full) && full.split('?')[0] === path.split('?')[0]) onPath(full.split('#')[0]!);
      else open(full);
    }
  }), [path, doc.reload, open, onPath, config?.site_url]);
  const d = doc.data;
  // the page sent the person elsewhere (a merged page's tab, a held staff member's next step): that page, in place
  useEffect(() => {
    if (d?.status !== 307 || !d.redirect) return;
    const to = sitePath(d.redirect);
    if (to && PORTAL.test(to)) onPath(to); else if (to) { router.back(); open(to); }
  }, [d?.status, d?.redirect, onPath, open, router]);
  if (doc.loading && !d) return <Busy label="Loading" />;
  if (!d) return <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  return (
    <Screen onRefresh={doc.reload} refreshing={doc.refreshing} testID={`screen-${path.split('?')[0]}`}>
      {title ? <Stack.Screen options={{ title: d.title }} /> : null}
      {d.status === 404 ? <Empty title="This page is not available" body="It may have moved, or your account does not open it." /> : <ScreenNodes nodes={d.nodes} ctx={ctx} />}
    </Screen>
  );
}
export { screenHref };
