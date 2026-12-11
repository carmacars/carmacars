import { Text } from 'react-native';
import { Tabs } from 'expo-router';
import { useApp } from '@/app-state';
import { TAB_LABEL, tabsFor, type Tab } from '@/logic/roles';
import { color, font } from '@/theme';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { SiteHeader } from '@/ui/site';

// REQ-844: the public tabs wear the website's header (logo, search, Find a car, menu); the work tabs keep a titled bar.
const PUBLIC: Tab[] = ['home', 'explore', 'more'];

// One app for every role: the tabs are the parts this account holds (src/logic/roles.ts). A tab the account does not
// hold is not there at all (href: null), and the database refuses its data anyway.
const GLYPH: Record<Tab, string> = { home: '⌂', explore: '⌕', trips: '◷', field: '✓', inbox: '✉', leads: '☎', owner: '▣', more: '≡', profile: '☺' };
const FILE: Record<Tab, string> = { home: 'index', explore: 'cars', trips: 'trips', field: 'field', inbox: 'inbox', leads: 'leads', owner: 'owner', more: 'more', profile: 'profile' };
const ALL: Tab[] = ['home', 'field', 'inbox', 'leads', 'owner', 'explore', 'trips', 'more', 'profile'];

export default function TabsLayout() {
  const { me } = useApp();
  const mine = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: color.black }, headerTintColor: color.white, headerTitleStyle: { fontFamily: font.display },
      tabBarActiveTintColor: color.red, tabBarInactiveTintColor: color.muted, tabBarStyle: { backgroundColor: color.white, borderTopColor: color.line }, tabBarLabelStyle: { fontSize: 12, fontFamily: font.semi } }}>
      {ALL.map((t) => (
        <Tabs.Screen key={t} name={FILE[t]} options={{ title: t === 'home' ? 'CarmaCars' : TAB_LABEL[t], tabBarLabel: TAB_LABEL[t], href: mine.includes(t) ? undefined : null, ...(PUBLIC.includes(t) ? { header: () => <SiteHeader /> } : {}),
          tabBarAccessibilityLabel: TAB_LABEL[t], tabBarIcon: ({ color: c }) => <Text style={{ color: c, fontSize: 20, lineHeight: 24 }} accessibilityElementsHidden importantForAccessibility="no">{GLYPH[t]}</Text> }} />
      ))}
    </Tabs>
  );
}
