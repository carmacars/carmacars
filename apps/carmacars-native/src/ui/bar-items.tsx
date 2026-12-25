import { useMemo, useState, useSyncExternalStore } from 'react';
import { Linking, Share } from 'react-native';
import { router, useRoute } from 'expo-router';
import { useApp } from '@/app-state';
import { isPortalScreen, layBar, portalPlan, screenPlan, type BarKey } from '@/logic/bar-map';
import { onlyPortal, tabsFor } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { headOf, useBarAct, useHead, type BarItem } from '@/ui/head';
import type { IconName } from '@/ui/icons';
import { useInTabs } from '@/ui/layout';
import { SiteSearch } from '@/ui/site';
import { StaffPhone } from '@/ui/clients/sphone/VoiceDock';
import { openDialer } from '@/ui/clients/sphone/voice';

// REQ-1323: the buttons of every bar. What each is called and looks like is here once; which screen shows which is
// logic/bar-map.ts; what a page does itself (share this car, call this renter) it tells the bar with useBarAct. The system's
// bar (ui/system-bar.ios.tsx) and Android's (ui/bar.tsx) draw the same list.
const LOOK: Record<Exclude<BarKey, 'primary' | 'page'>, [label: string, sf: string, icon: IconName]> = {
  call: ['Call', 'phone', 'phone'], callthem: ['Call', 'phone', 'phone'], message: ['Message', 'message', 'chat'], create: ['Create', 'plus', 'plus'], compose: ['New message', 'square.and.pencil', 'pencil'],
  search: ['Search', 'magnifyingglass', 'search'], filter: ['Filter', 'line.3.horizontal.decrease', 'filter'], sort: ['Sort', 'arrow.up.arrow.down', 'swap'], dates: ['Dates', 'calendar', 'calendar'],
  alerts: ['Alerts', 'bell', 'bell'], chat: ['Chat with us', 'bubble.left.and.bubble.right', 'chat'], account: ['Account', 'person.crop.circle', 'user'], share: ['Share', 'square.and.arrow.up', 'share'],
  save: ['Save', 'heart', 'heart'], saved: ['Saved cars', 'heart', 'heart'], add: ['Add', 'plus', 'plus'], directions: ['Directions', 'arrow.triangle.turn.up.right.diamond', 'map'], documents: ['Documents', 'doc.text', 'file'],
  incident: ['Incident card', 'exclamationmark.triangle', 'alert'], assistant: ['Assistant', 'sparkles', 'chat'], guide: ['Guide', 'book', 'book'], bug: ['Report a bug', 'ladybug', 'bug']
};
const dress = (k: BarKey, i: BarItem): BarItem => (k === 'primary' || k === 'page' ? i : { ...i, label: i.label || LOOK[k][0], sf: i.sf ?? LOOK[k][1], icon: i.icon ?? LOOK[k][2] });

export interface Bar { lead: BarItem[]; main: BarItem[]; more: BarItem[][] }
/** The bar of a screen: its buttons, laid out by its plan. `key` and `name` are the route's. */
export function useBar(key: string, name: string, tab: boolean): Bar {
  const h = useHead(key);
  return useMemo(() => {
    const plan = (isPortalScreen(name) && h.path ? portalPlan(h.path) : null) ?? screenPlan(name) ?? { main: [] };
    // the page's own button before the usual one of that name (it is told last)
    const own = [...h.acts.values()];
    const of = (k: BarKey) => own.filter((a) => a.key === k && !a.base).concat(own.filter((a) => a.key === k && a.base));
    const has = (k: BarKey) => (k === 'create' && of('primary').length && plan.main.includes('primary') && plan.main.indexOf('primary') < plan.main.indexOf('create') ? false : of(k).length > 0);
    const laid = layBar(plan, has, tab);
    const one = (k: BarKey): BarItem => dress(k, of(k)[0]!.item);
    // a page's own buttons are never lost, whatever its plan
    const page = of('page').map((a) => a.item);
    // a page's second main button is not lost either
    const rest = of('primary').slice(laid.main.includes('primary') ? 1 : 0).map((a) => a.item);
    const made = !laid.main.includes('create') && !laid.more.includes('create') && plan.main.includes('create') ? of('create').slice(0, 1).map((a) => dress('create', a.item)) : [];
    const seen = new Set<string>(); const fresh = (l: BarItem[]) => l.filter((i) => !seen.has(i.label) && seen.add(i.label));
    return { lead: laid.lead.map(one), main: laid.main.map(one), more: [fresh([...rest, ...page]), fresh([...made, ...laid.more.filter((k) => k !== 'page' && k !== 'primary').map(one)])].filter((l) => l.length) };
  }, [h, h.v, name, tab]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** What every screen has without asking: call, search, message, alerts and the ways to a person's own things. One is on
 *  each screen (app/_layout.tsx and the tabs); a plan that does not name a button leaves it out. */
export function BarDefaults({ name }: { name: string }) {
  const { me, open, config, session, preview } = useApp();
  const route = useRoute(); const params = (route.params ?? {}) as Record<string, string | undefined>;
  const inTabs = useInTabs();
  const picked = useChosenPortal(me?.user.id);
  const r = me ? (picked ? onlyPortal(me.roles, picked) : me.roles) : null;
  const work = !!(r?.admin || r?.va || r?.field);
  const portal = r?.admin ? '/admin' : '/staff';
  const tabs = tabsFor(me?.roles ?? null, picked);
  const [search, setSearch] = useState(false);
  const h = headOf(route.key);
  const shown = useSyncExternalStore((f) => { h.subs.add(f); return () => { h.subs.delete(f); }; }, () => h.path, () => h.path);
  const at = shown?.split('?')[0] ?? '';
  const go = (to: string) => () => { router.push(to as never); };
  const base = true;
  const us = work ? preview ? null : { label: 'Call a number', onPress: () => openDialer() } : config?.phone ? { label: `Call ${config.brand || 'CarmaCars'}`, onPress: () => void Linking.openURL(`tel:${config.phone}`).catch(() => undefined) }
    // the number has not come from the site yet: Call stays in the bar and opens the page that has it
    : { label: 'Call CarmaCars', onPress: go('/info/contact') };
  useBarAct('call', us, base);
  useBarAct('search', work && !r?.admin && !r?.va ? null : work ? at === `${portal}/search` ? null : { label: 'Search everything', onPress: () => open(`${portal}/search`) } : { label: '', onPress: () => setSearch(true) }, base);
  useBarAct('alerts', work && at !== `${portal}/alerts` ? { label: '', onPress: () => open(`${portal}/alerts`) } : null, base);
  const trip = name.startsWith('trip/') && params.number ? `/trip/${params.number}/chat` : null;
  const mine = trip ?? (session && !(inTabs && tabs.includes('inbox')) ? '/inbox' : null);
  useBarAct('message', name === 'chat' || name === 'trip/[number]/chat' || name === '(tabs)/inbox' ? null : mine ? { label: trip ? 'Message us' : 'Messages', onPress: go(mine) } : { label: 'Chat with us', onPress: go('/chat') }, base);
  useBarAct('chat', name === 'chat' || (mine === null && screenPlan(name)?.main.includes('message')) ? null : { label: '', onPress: go('/chat') }, base);
  useBarAct('account', me ? (tabs.includes('profile') ? null : { label: 'Account and settings', onPress: go('/profile') }) : { label: 'Sign in', onPress: go('/sign-in') }, base);
  useBarAct('saved', name === 'saved' ? null : { label: '', onPress: go('/saved') }, base);
  useBarAct('add', name === '(tabs)/trips' ? { label: 'Book a car', onPress: go('/cars') } : null, base);
  const own = r?.owner && (name.startsWith('owner/') || name.startsWith('(tabs)/')) ? 'owner' : r?.investor && !r.renter ? 'investor' : r?.renter ? 'account' : null;
  useBarAct('documents', own && !name.endsWith('documents') && !name.endsWith('documents/index') ? { label: '', onPress: go(`/${own}/documents`) } : null, base);
  useBarAct('guide', work ? { label: r?.admin ? 'Admin guide' : 'Staff guide', onPress: () => open(r?.admin ? '/admin/guide' : r?.va ? '/staff/guide' : '/staff/field/guide') } : own && !name.endsWith('/guide') ? { label: '', onPress: go(`/${own}/guide`) } : null, base);
  useBarAct('incident', session && !work ? { label: '', onPress: go('/account/incident') } : null, base);
  const page = name === 'info/[page]' ? `/${params.page}` : name === 'deal/[slug]' ? `/deals/${params.slug}` : null;
  useBarAct('share', page && config ? { label: '', onPress: () => { const url = `${config.site_url}${page}`; void Share.share({ message: url, url }); } } : null, base);
  return (
    <>
      {search ? <SiteSearch visible onClose={() => setSearch(false)} /> : null}
      {/* the phone of the staff screens the app draws itself; a portal page brings its own */}
      {work && (!isPortalScreen(name) || name === '(tabs)/inbox') ? <StaffPhone /> : null}
    </>
  );
}
