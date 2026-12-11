import { Text } from 'react-native';
import { Tabs } from 'expo-router';
import { useApp } from '@/app-state';
import { TAB_LABEL, tabsFor, type Tab } from '@/logic/roles';
import { color, font } from '@/theme';

// One app for every role: the tabs are the parts this account holds (src/logic/roles.ts). A tab the account does not
// hold is not there at all (href: null), and the database refuses its data anyway.
const GLYPH: Record<Tab, string> = { home: '⌂', explore: '⌕', trips: '◷', field: '✓', inbox: '✉', leads: '☎', owner: '▣', investor: '◆', more: '≡', profile: '☺', todo: '☑', bookings: '▤', fleet: '⛟' };
const FILE: Record<Tab, string> = { home: 'index', explore: 'cars', trips: 'trips', field: 'field', inbox: 'inbox', leads: 'leads', owner: 'owner', investor: 'investor', more: 'more', profile: 'profile', todo: 'todo', bookings: 'bookings', fleet: 'fleet' };
const ALL: Tab[] = ['todo', 'bookings', 'fleet', 'home', 'field', 'inbox', 'leads', 'owner', 'investor', 'explore', 'trips', 'more', 'profile'];

export default function TabsLayout() {
  const { me } = useApp();
  const mine = tabsFor(me?.roles ?? null);
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: color.black }, headerTintColor: color.white, headerTitleStyle: { fontFamily: font.display },
      tabBarActiveTintColor: color.red, tabBarInactiveTintColor: color.muted, tabBarStyle: { backgroundColor: color.white, borderTopColor: color.line }, tabBarLabelStyle: { fontSize: 12, fontFamily: font.semi } }}>
      {ALL.map((t) => (
        <Tabs.Screen key={t} name={FILE[t]} options={{ title: t === 'home' ? 'CarmaCars' : TAB_LABEL[t], tabBarLabel: TAB_LABEL[t], href: mine.includes(t) ? undefined : null,
          tabBarAccessibilityLabel: TAB_LABEL[t], tabBarIcon: ({ color: c }) => <Text style={{ color: c, fontSize: 20, lineHeight: 24 }} accessibilityElementsHidden importantForAccessibility="no">{GLYPH[t]}</Text> }} />
      ))}
    </Tabs>
  );
}
