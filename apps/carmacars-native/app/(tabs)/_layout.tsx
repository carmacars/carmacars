import { Text } from 'react-native';
import { Tabs } from 'expo-router';
import { useApp } from '@/app-state';
import { staffTabs, TAB_LABEL, tabsFor, WORK_TABS, type Tab } from '@/logic/roles';
import { color, font } from '@/theme';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { SiteHeader } from '@/ui/site';

// REQ-844: the public tabs wear the website's header (logo, search, Find a car, menu); the work tabs keep a titled bar.
const PUBLIC: Tab[] = ['home', 'explore', 'more'];

// One app for every role: the tabs are the parts this account holds (src/logic/roles.ts). A tab the account does not
// hold is not there at all (href: null), and the database refuses its data anyway.
const GLYPH: Record<Tab, string> = { home: '⌂', explore: '⌕', trips: '◷', field: '✓', inbox: '✉', leads: '☎', owner: '▣', investor: '◆', more: '≡', profile: '☺', todo: '☑', bookings: '▤', fleet: '⛟', w1: '☑', w2: '◆', w3: '◆', w4: '◆' };
const FILE: Record<Tab, string> = { home: 'index', explore: 'cars', trips: 'trips', field: 'field', inbox: 'inbox', leads: 'leads', owner: 'owner', investor: 'investor', more: 'more', profile: 'profile', todo: 'todo', bookings: 'bookings', fleet: 'fleet', w1: 'w1', w2: 'w2', w3: 'w3', w4: 'w4' };
const ALL: Tab[] = ['w1', 'w2', 'w3', 'w4', 'todo', 'bookings', 'fleet', 'home', 'field', 'inbox', 'leads', 'owner', 'investor', 'explore', 'trips', 'more', 'profile'];

export default function TabsLayout() {
  const { me } = useApp();
  const mine = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  // the staff tabs carry the names of the website's top bar buttons
  const work = staffTabs(me?.roles ?? null);
  const label = (t: Tab) => { const i = (WORK_TABS as readonly string[]).indexOf(t); return i >= 0 ? work[i]?.label ?? TAB_LABEL[t] : TAB_LABEL[t]; };
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: color.black }, headerTintColor: color.white, headerTitleStyle: { fontFamily: font.display },
      tabBarActiveTintColor: color.red, tabBarInactiveTintColor: color.muted, tabBarStyle: { backgroundColor: color.white, borderTopColor: color.line }, tabBarLabelStyle: { fontSize: 12, fontFamily: font.semi } }}>
      {ALL.map((t) => (
        <Tabs.Screen key={t} name={FILE[t]} options={{ title: t === 'home' ? 'CarmaCars' : label(t), tabBarLabel: label(t), href: mine.includes(t) ? undefined : null, ...(PUBLIC.includes(t) ? { header: () => <SiteHeader /> } : {}),
          tabBarAccessibilityLabel: label(t), tabBarIcon: ({ color: c }) => <Text style={{ color: c, fontSize: 20, lineHeight: 24 }} accessibilityElementsHidden importantForAccessibility="no">{GLYPH[t]}</Text> }} />
      ))}
    </Tabs>
  );
}
