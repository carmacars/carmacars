import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '@/app-state';
import { onlyPortal, type Tab } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { color, font } from '@/theme';
import { SiteTools } from '@/ui/site';
import { AppBar } from '@/ui/bar';
import { BigTitleCtx } from '@/ui/head';
import { Icon } from '@/ui/icons';
import { InTabs, useRail } from '@/ui/layout';
import { useTabItems } from '@/ui/tab-items';

// the public tabs have the site's search, chat and sign in at the right of their bar; Home has the logo in place of a title
const PUBLIC: Tab[] = ['home', 'explore', 'more'];

// One app for every role: the tabs are the parts this account holds (src/logic/roles.ts). A tab the account does not
// hold has no button, but its screen stays reachable: Profile from More, Messages from Account. Never a null href:
// Expo Router 58 treats it as a guarded screen and sends a push to it back home (Abbas Dec 13: "Account and settings"
// went to the home page). The database refuses data the account does not hold anyway.
const NO_BUTTON = { tabBarItemStyle: { display: 'none' as const }, tabBarButton: () => null };

export default function TabsLayout() {
  // REQ-1039: room for the 24 pt icon and a whole 14 pt label line (the default 49 pt bar clipped the labels' last pixels)
  const bottom = useSafeAreaInsets().bottom;
  const items = useTabItems();
  // the iPhone Duo has the tabs in its side bar (ui/rail.tsx)
  const rail = useRail();
  // an Admin's or staff member's More is their work menu: the app's titled bar, not the public site's header
  const { me } = useApp();
  const picked = useChosenPortal(me?.user.id);
  const roles = me ? (picked ? onlyPortal(me.roles, picked) : me.roles) : null;
  const work = !!(roles?.admin || roles?.va || roles?.field);
  return (
    <InTabs.Provider value={!rail}>
    <Tabs screenLayout={({ children, options }) => <BigTitleCtx.Provider value={options.title === 'CarmaCars' ? null : options.title ?? null}>{children}</BigTitleCtx.Provider>} screenOptions={{ tabBarAllowFontScaling: false, 
      tabBarActiveTintColor: color.red, tabBarInactiveTintColor: color.muted, tabBarStyle: rail ? { display: 'none' } : { backgroundColor: color.white, borderTopColor: color.line, height: 66 + bottom, paddingTop: 6, paddingBottom: Math.max(bottom, 6) }, // the whole width of its tab: at the width of its own words a 402 pt iPhone cut More to "M..." (Simulator, Dec 23)
      tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontFamily: font.semi, alignSelf: 'stretch', textAlign: 'center' } }}>
      {items.map(({ tab: t, file, label, icon, mine }) => (
        <Tabs.Screen key={t} name={file} options={{ title: t === 'home' ? 'CarmaCars' : label, tabBarLabel: label, ...(mine ? null : NO_BUTTON), header: (p) => <AppBar {...p} tab logo={t === 'home'} tools={PUBLIC.includes(t) && !(t === 'more' && work) ? <SiteTools /> : undefined} />,
          tabBarAccessibilityLabel: label, tabBarIcon: ({ color: c, focused }) => <Icon name={icon} tint={String(c)} size={24} stroke={focused ? 2.2 : 1.7} /> }} />
      ))}
    </Tabs>
    </InTabs.Provider>
  );
}
