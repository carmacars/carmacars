import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/app-state';
import { staffTabs, TAB_LABEL, tabsFor, WORK_TABS, type Tab } from '@/logic/roles';
import type { TopLink } from '@/shared';
import { color, font } from '@/theme';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { SiteHeader } from '@/ui/site';
import { Icon, type IconName } from '@/ui/icons';
import { InTabs } from '@/ui/layout';

// REQ-844: the public tabs wear the website's header (logo, search, Find a car, menu); the work tabs keep a titled bar.
const PUBLIC: Tab[] = ['home', 'explore', 'more'];
// the work tabs: the app's black bar (app/_layout.tsx), the page's title in the display face, its tools as white icons
const WORK_HEAD = { headerStyle: { backgroundColor: color.black }, headerTintColor: color.white, headerShadowVisible: false, headerTitleAlign: 'left' as const, headerTitleStyle: { fontFamily: font.displayHeavy, fontSize: 22, color: color.white } };

// One app for every role: the tabs are the parts this account holds (src/logic/roles.ts). A tab the account does not
// hold has no button, but its screen stays reachable: Profile from More, Messages from Account. Never a null href:
// Expo Router 58 treats it as a guarded screen and sends a push to it back home (Abbas Dec 13: "Account and settings"
// went to the home page). The database refuses data the account does not hold anyway.
const NO_BUTTON = { tabBarItemStyle: { display: 'none' as const }, tabBarButton: () => null };
const GLYPH: Record<Tab, IconName> = { home: 'home', explore: 'car', trips: 'calendar', rewards: 'gift', money: 'wallet', ocars: 'car', field: 'check', inbox: 'mail', leads: 'phone', owner: 'wallet', investor: 'home', imodel: 'chart', idocs: 'list', iupdates: 'bell', more: 'menu', profile: 'user', todo: 'check', bookings: 'calendar', fleet: 'car', w1: 'check', w2: 'users', w3: 'list', w4: 'grid' };
/** The website top bar icons (web/src/features/top-bar/links.ts TopIcon) as the app's line icons. */
const TOP_GLYPH: Record<TopLink['icon'], IconName> = { todo: 'check', bookings: 'calendar', insurance: 'shield', visitors: 'eye', requests: 'mail', jobs: 'briefcase', map: 'map', checks: 'tick', money: 'money', owners: 'users', sales: 'chart', shifts: 'clock', pay: 'money' };
const FILE: Record<Tab, string> = { home: 'index', explore: 'cars', trips: 'trips', rewards: 'rewards', money: 'money', ocars: 'ocars', field: 'field', inbox: 'inbox', leads: 'leads', owner: 'owner', investor: 'investor', imodel: 'imodel', idocs: 'idocs', iupdates: 'iupdates', more: 'more', profile: 'profile', todo: 'todo', bookings: 'bookings', fleet: 'fleet', w1: 'w1', w2: 'w2', w3: 'w3', w4: 'w4' };
const ALL: Tab[] = ['w1', 'w2', 'w3', 'w4', 'todo', 'bookings', 'fleet', 'home', 'field', 'owner', 'ocars', 'money', 'investor', 'imodel', 'idocs', 'iupdates', 'inbox', 'leads', 'explore', 'trips', 'rewards', 'more', 'profile'];

export default function TabsLayout() {
  const { me } = useApp();
  // REQ-1039: room for the 24 pt icon and a whole 14 pt label line (the default 49 pt bar clipped the labels' last pixels)
  const bottom = useSafeAreaInsets().bottom;
  const mine = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  // the staff tabs carry the names of the website's top bar buttons
  const work = staffTabs(me?.roles ?? null);
  // REQ-1131: a work tab wears its website top bar icon (Map a map, Money money), not a stand-in by position
  const glyph = (t: Tab): IconName => { const i = (WORK_TABS as readonly string[]).indexOf(t); const w = i >= 0 ? work[i] : undefined; return w ? (/\/camera$/.test(w.href) ? 'camera' : TOP_GLYPH[w.icon]) : GLYPH[t]; };
  const label = (t: Tab) => { const i = (WORK_TABS as readonly string[]).indexOf(t); return i >= 0 ? work[i]?.label ?? TAB_LABEL[t] : TAB_LABEL[t]; };
  return (
    <InTabs.Provider value>
    <Tabs screenOptions={{ tabBarAllowFontScaling: false, headerTitleAllowFontScaling: false, headerStyle: { backgroundColor: color.black }, headerTintColor: color.white, headerTitleStyle: { fontFamily: font.display },
      tabBarActiveTintColor: color.red, tabBarInactiveTintColor: color.muted, tabBarStyle: { backgroundColor: color.white, borderTopColor: color.line, height: 66 + bottom, paddingTop: 6, paddingBottom: Math.max(bottom, 6) }, // the whole width of its tab: at the width of its own words a 402 pt iPhone cut More to "M..." (Simulator, Dec 23)
      tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontFamily: font.semi, alignSelf: 'stretch', textAlign: 'center' } }}>
      {ALL.map((t) => (
        <Tabs.Screen key={t} name={FILE[t]} options={{ title: t === 'home' ? 'CarmaCars' : label(t), tabBarLabel: label(t), ...(mine.includes(t) ? null : NO_BUTTON), ...(PUBLIC.includes(t) ? { header: () => <SiteHeader /> } : WORK_HEAD),
          tabBarAccessibilityLabel: label(t), tabBarIcon: ({ color: c }) => <Icon name={glyph(t)} tint={String(c)} size={24} /> }} />
      ))}
    </Tabs>
    </InTabs.Provider>
  );
}
