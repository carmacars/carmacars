import { useApp } from '@/app-state';
import { staffTabs, TAB_LABEL, tabsFor, WORK_TABS, type Tab } from '@/logic/roles';
import type { TopLink } from '@/shared';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import type { IconName } from '@/ui/icons';

const GLYPH: Record<Tab, IconName> = { home: 'home', explore: 'car', trips: 'calendar', rewards: 'gift', money: 'wallet', ocars: 'car', field: 'check', inbox: 'mail', leads: 'phone', owner: 'wallet', investor: 'home', imodel: 'chart', idocs: 'list', iupdates: 'bell', more: 'menu', profile: 'user', todo: 'check', bookings: 'calendar', fleet: 'car', w1: 'check', w2: 'users', w3: 'list', w4: 'grid' };
/** The website top bar icons (web/src/features/top-bar/links.ts TopIcon) as the app's line icons. */
const TOP_GLYPH: Record<TopLink['icon'], IconName> = { todo: 'check', camera: 'camera', bookings: 'calendar', insurance: 'shield', visitors: 'eye', requests: 'mail', jobs: 'briefcase', map: 'map', checks: 'tick', money: 'money', owners: 'users', sales: 'chart', shifts: 'clock', pay: 'money', checkin: 'key' };
const FILE: Record<Tab, string> = { home: 'index', explore: 'cars', trips: 'trips', rewards: 'rewards', money: 'money', ocars: 'ocars', field: 'field', inbox: 'inbox', leads: 'leads', owner: 'owner', investor: 'investor', imodel: 'imodel', idocs: 'idocs', iupdates: 'iupdates', more: 'more', profile: 'profile', todo: 'todo', bookings: 'bookings', fleet: 'fleet', w1: 'w1', w2: 'w2', w3: 'w3', w4: 'w4' };
const ALL: Tab[] = ['w1', 'w2', 'w3', 'w4', 'todo', 'bookings', 'fleet', 'home', 'field', 'owner', 'ocars', 'money', 'investor', 'imodel', 'idocs', 'iupdates', 'inbox', 'leads', 'explore', 'trips', 'rewards', 'more', 'profile'];

export interface TabItem { tab: Tab; file: string; label: string; icon: IconName; /** this account has it as a tab */ mine: boolean }

/** The tabs of this account, for the bar at the bottom (app/(tabs)/_layout.tsx) and the iPhone Duo's side bar (ui/rail.tsx). */
export function useTabItems(): TabItem[] {
  const { me } = useApp();
  const mine = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  // the staff tabs carry the names of the website's top bar buttons
  const work = staffTabs(me?.roles ?? null);
  return ALL.map((tab) => {
    const i = (WORK_TABS as readonly string[]).indexOf(tab); const w = i >= 0 ? work[i] : undefined;
    // REQ-1131: a work tab wears its website top bar icon (Map a map, Money money), not a stand-in by position
    return { tab, file: FILE[tab], label: w?.label ?? TAB_LABEL[tab], icon: w ? (/\/camera$/.test(w.href) ? 'camera' : TOP_GLYPH[w.icon]) : GLYPH[tab], mine: mine.includes(tab) };
  });
}
