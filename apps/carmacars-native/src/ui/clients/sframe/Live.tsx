import { useEffect, useRef } from 'react';
import { AppState, Keyboard } from 'react-native';
import { useApp } from '@/app-state';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { createLiveHub, createSocket, liveTopicsFor, REFRESH_GAP_MS, socketUrl, TYPING_WAIT_MS, type LiveArea, type LiveHub, type WsLike } from './web';

// Live updates (the website's hub.ts, one per app): a change to a watched topic reads the page again (ctx.reload; the
// counterparts keep their state, so what is typed stays). The website's Realtime socket when the server gives its public
// address, else a read every 2 seconds; nothing while the app is in the background. While the keyboard is up the reload
// waits for it to close (at most 8 seconds); reloads close together run once.
let hub: LiveHub | null = null;
let poller: ((topics: string[]) => Promise<Record<string, string | null> | null>) | null = null;

function theHub(rt: { url: string; key: string } | null | undefined): LiveHub {
  if (hub) return hub;
  const url = rt ? socketUrl(rt.url, rt.key) : null;
  const h = createLiveHub({
    poll: async (topics) => (poller ? poller(topics) : null),
    visible: () => AppState.currentState === 'active',
    socket: url ? (onBump, onJoined) => createSocket({ url, ws: (u) => new WebSocket(u) as unknown as WsLike, onBump, onJoined }) : undefined
  });
  AppState.addEventListener('change', () => h.visibility());
  hub = h;
  return h;
}

/** Runs `reload` when one of the topics changes (a tab of the app that draws its own list calls it too). */
export function useLiveReload(topics: string[], reload: () => void) {
  const { config } = useApp();
  const act = usePortalAct();
  poller = async (t) => { const r = await act<Record<string, string | null>>('fn', 'sframe.livePoll', { topics: t }); return r.ok ? r.data : null; };
  const run = useRef(reload);
  run.current = reload;
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = topics.filter(Boolean).sort().join(',');
  useEffect(() => {
    if (!key) return;
    let typing: { remove(): void } | null = null;
    const go = () => { typing?.remove(); typing = null; if (timer.current) clearTimeout(timer.current); timer.current = null; last.current = Date.now(); run.current(); };
    const bump = () => {
      if (timer.current) return;
      const wait = Math.max(0, last.current + REFRESH_GAP_MS - Date.now());
      if (!Keyboard.isVisible()) { if (wait) timer.current = setTimeout(go, wait); else go(); return; }
      typing = Keyboard.addListener('keyboardDidHide', go);
      timer.current = setTimeout(go, Math.max(wait, TYPING_WAIT_MS));
    };
    const off = theHub(config?.realtime).subscribe(key.split(','), bump);
    return () => { off(); typing?.remove(); if (timer.current) clearTimeout(timer.current); timer.current = null; };
  }, [key, config?.realtime]);
}

/** A page part's topics (a booking's page): reload when one changes. */
export const LiveRefresh: ClientComp<{ topics: Array<string | null | undefined> }> = ({ p, ctx }) => {
  useLiveReload((p.topics ?? []).filter((t): t is string => !!t), ctx.reload);
  return null;
};

/** The portal frame's live updates: the areas of the page shown, from the tokens the server gave. */
export const LivePortal: ClientComp<{ tokens: Partial<Record<LiveArea, string>> }> = ({ p, ctx }) => {
  useLiveReload(liveTopicsFor(ctx.path.split('?')[0]!, p.tokens ?? {}), ctx.reload);
  return null;
};
