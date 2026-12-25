import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack, useRoute, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { onPage, PORTAL, screenHref, sitePath } from '@/logic/links';
import { Busy, Button, Empty, Failed, GROUPED_BG, Screen } from '@/ui/kit';
import { space } from '@/theme';
import { ScreenNodes, setSite } from '@/ui/screen/render';
import type { ScreenCtx } from '@/ui/screen/registry';
import { pullListFor } from '../../../../../web/src/features/pull-refresh/lists.ts';
import { PullActions, type PullAction } from '@/ui/screen/pull-actions';
import '@/ui/screen/c';
import { OverlayHost } from '@/ui/screen/overlay';
import { lookOf } from '@/logic/bar-look';
import { barTitle } from '@/logic/bar-map';
import { useLayout } from '@/ui/layout';
import { headOf, setHead, useBarAct, type BarItem } from '@/ui/head';
import { FrameStrip } from '@/ui/screen/frame-strip';

// REQ-844: one portal page of the website (Admin, staff, owner, investor, account) drawn natively from the page itself
// (the screen route runs the web page as this person and sends its tree), inside the shared pull-down (REQ-845): pull to
// refresh, and on lists the search and the list's actions. Used by /s (any portal path) and the Admin tabs.
export interface PullConfig { search?: { placeholder: string; param?: string }; actions?: Array<{ key: string; label: string; glyph: string; to: string }> }

export function PortalPage({ path, pull: given, tab = false, onPath }: { path: string; pull?: PullConfig; /** a tab: no title change, opens other pages as screens */ tab?: boolean; onPath?: (p: string) => void }) {
  const { api, open, config } = useApp();
  const { tablet } = useLayout();
  const router = useRouter();
  setSite(config?.site_url);
  // which page this is decides the buttons of the bar (logic/bar-map.ts)
  const head = headOf(useRoute().key);
  useLayoutEffect(() => { setHead(head, { path }); }, [head, path]);
  const doc = useLoad(`screen:${path}`, () => api.call('screen', { query: { path } }));
  const base = path.split('?')[0]!;
  // REQ-845: a list opened as a staff tab or from a link has the same search and shortcuts as the Admin tab
  const pull: PullConfig | undefined = given ?? pullListFor(base) ?? undefined;
  const jump = useRef<((id: string) => boolean) | null>(null);
  const wait = useRef<string | null>(null);
  const ctx = useMemo<ScreenCtx>(() => ({
    path,
    reload: doc.reload,
    open(href: string) {
      if (href.startsWith('web:')) { void openSite(href.slice(4), config?.site_url); return; }
      // the same page with another query (a filter, a tab, a search): in place, as the site does
      const here = onPage(href, path);
      if (!here) { const full = sitePath(href); if (full) open(full); return; }
      // REQ-864 (BR-478): a #id on the page shown ("Send the offer" on the review tab) scrolls to that part
      if (here.hash && (here.to === path || here.to === base) && jump.current?.(here.hash)) return;
      // Edit on a booking (?edit=1#booking-edit): the page is read again, then that part comes into view
      wait.current = here.hash;
      if (onPath) onPath(here.to); else router.setParams({ path: here.to });
    }
  }), [path, base, doc.reload, open, router, config?.site_url, onPath]);
  const [q, setQ] = useState(() => new URLSearchParams(path.split('?')[1] ?? '').get(pull?.search?.param ?? 'q') ?? '');
  const d = doc.data;
  useEffect(() => {
    if (!d || !wait.current) return;
    // a part that opens as it is drawn is measured once it has its height
    const t = setTimeout(() => { if (wait.current && jump.current?.(wait.current)) wait.current = null; }, 350);
    return () => clearTimeout(t);
  }, [d]);
  const drawn = useMemo<ScreenCtx>(() => ({ ...ctx, title: d?.title }), [ctx, d?.title]);
  // a page that sends the person elsewhere: followed once, after the draw (never during it: a render loop)
  const redirect = d?.status === 307 ? d.redirect ?? null : null;
  useEffect(() => {
    if (!redirect) return;
    const to = sitePath(redirect);
    if (to && PORTAL.test(to)) { if (onPath && to.split('?')[0] === base) onPath(to); else router.replace(screenHref(to) as never); } else if (to) open(to);
  }, [redirect]); // eslint-disable-line react-hooks/exhaustive-deps
  if (doc.loading && !d) return <Screen grouped><Busy label="Loading" /></Screen>;
  if (redirect) return <Screen grouped><Busy label="Opening" /></Screen>;
  if (!d) return <Failed message={doc.error ?? 'This page could not be loaded.'} onRetry={doc.reload} />;
  const search = pull?.search ? {
    value: q, onChange: setQ, placeholder: pull.search.placeholder,
    onSubmit: () => { const sp = new URLSearchParams(path.split('?')[1] ?? ''); const k = pull.search!.param ?? 'q'; if (q.trim()) sp.set(k, q.trim()); else sp.delete(k); ctx.open(`?${sp.toString()}`); }
  } : undefined;
  const actions: PullAction[] = (pull?.actions ?? []).map((a) => ({ key: a.key, label: a.label, glyph: a.glyph, onPress: () => ctx.open(a.to) }));
  return (
    <OverlayHost>
    <ListBar actions={pull?.actions ?? []} at={path} go={ctx.open} />
    <PullActions onRefresh={doc.reload} refreshing={doc.refreshing} search={search} actions={actions} testID={`screen-${base}`} padded={false} tint={GROUPED_BG} jump={jump}>
      {tab ? null : <Stack.Screen options={{ title: tablet ? d.title : barTitle(d.title) }} />}
      <FrameStrip menu={d.menu} ctx={ctx} />
      {/* REQ-1039: never a dead end; a page this account does not open (403) or that is gone (404) offers the way home */}
      {d.status === 404 || d.status === 403 ? <View style={{ padding: space.lg }}><Empty title={d.status === 403 ? 'Not part of your account' : 'This page has moved'} action={<Button label="Go to my home" onPress={() => router.replace('/' as never)} testID="screen-home" />} /></View> : <ScreenNodes nodes={d.nodes} ctx={drawn} page />}
    </PullActions>
    </OverlayHost>
  );
}

/** The list's own shortcuts (features/pull-refresh/lists.ts) in the screen's bar: a new one is a button, the views a menu. */
function ListBar({ actions, at, go }: { actions: Array<{ key: string; label: string; to: string }>; at: string; go: (to: string) => void }) {
  const views = actions.filter((a) => a.key !== 'new' || /status=/.test(a.to));
  const fresh = actions.find((a) => !views.includes(a));
  useBarAct('page', fresh ? { label: fresh.label, ...lookOf(fresh.label), onPress: () => go(fresh.to) } as BarItem : null);
  useBarAct('filter', views.length ? { label: 'Show', items: views.map((a) => ({ label: a.label, on: at === a.to, onPress: () => go(a.to) })) } : null);
  return null;
}

/** An Admin tab: its page, with a query of its own that filters and searches change in place. */
export function PortalTab({ path, pull }: { path: string; pull?: PullConfig }) {
  const [at, setAt] = useState(path);
  return <PortalPage path={at} pull={pull} tab onPath={setAt} />;
}
