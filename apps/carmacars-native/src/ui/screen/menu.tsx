import { useMemo } from 'react';
import { useApp, useLoad } from '@/app-state';
import { Busy, Failed } from '@/ui/kit';
import { ScreenNodes } from './render';
import type { ScreenCtx } from './registry';
import './c';

// REQ-844: a portal's menu in the app's More tab: the website frame's side rail (its role pages with counts, the most used
// pages, the portal switch, the townhall link, report a problem), as the screen route sends it with the portal's home.
export function PortalMenu({ home }: { home: string }) {
  const { api, open } = useApp();
  const doc = useLoad(`screen:${home}`, () => api.call('screen', { query: { path: home } }));
  const ctx = useMemo<ScreenCtx>(() => ({ path: home, reload: doc.reload, open }), [home, doc.reload, open]);
  if (doc.loading && !doc.data) return <Busy label="Loading the menu" />;
  if (!doc.data) return <Failed message={doc.error ?? 'The menu could not be loaded.'} onRetry={doc.reload} />;
  return <ScreenNodes nodes={doc.data.menu ?? []} ctx={ctx} />;
}
