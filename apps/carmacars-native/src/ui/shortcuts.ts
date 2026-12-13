import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as QuickActions from 'expo-quick-actions';
import { useApp } from '@/app-state';
import type { Roles } from '@/shared';

// REQ-1122: press and hold the app icon (iPhone and Android) for the account's most used places, as the site's own paths
// (the app opens its screen for each). Set again whenever the account changes; signed out, the public two.
type Short = { id: string; title: string; path: string; icon: string };

/** The shortcuts for an account, most used first (at most four, the phones' limit). Pure, for the tests. */
export function shortcutsFor(r: Roles | null): Short[] {
  const out: Short[] = [];
  if (r?.admin) out.push({ id: 'todo', title: 'To do', path: '/admin', icon: 'symbol:checklist' }, { id: 'bookings', title: 'Bookings', path: '/admin/bookings', icon: 'symbol:calendar' });
  else if (r?.staff || r?.field || r?.va) out.push({ id: 'today', title: 'Today', path: '/staff/today', icon: 'symbol:calendar' }, { id: 'staff', title: 'My work', path: '/staff', icon: 'symbol:briefcase' });
  if (r?.owner) out.push({ id: 'owner', title: 'Earnings', path: '/owner', icon: 'symbol:dollarsign.circle' }, { id: 'ocars', title: 'My cars', path: '/owner/vehicles', icon: 'symbol:car.2' });
  if (r?.investor) out.push({ id: 'investor', title: 'Investments', path: '/investor', icon: 'symbol:chart.line.uptrend.xyaxis' });
  if (r?.renter) out.push({ id: 'trips', title: 'My trips', path: '/account/bookings', icon: 'symbol:key' });
  out.push({ id: 'cars', title: 'Find a car', path: '/cars', icon: 'symbol:magnifyingglass' });
  return out.slice(0, 4);
}

export function useShortcuts() {
  const { me, ready, open, preview } = useApp();
  const roles = preview ? null : me?.roles ?? null;
  const key = JSON.stringify(shortcutsFor(roles).map((s) => s.id));
  useEffect(() => {
    if (!ready || Platform.OS === 'web') return;
    const items = shortcutsFor(roles).map((s) => ({ id: s.id, title: s.title, icon: Platform.OS === 'ios' ? s.icon : null, params: { path: s.path } }));
    void QuickActions.setItems(items).catch(() => undefined);
  }, [ready, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const go = (a: QuickActions.Action | undefined) => { const p = a?.params?.path; if (typeof p === 'string') open(p); };
    // after the launch's own move to the home tab (app/_layout.tsx)
    const t = ready ? setTimeout(() => go(QuickActions.initial), 400) : undefined;
    const sub = QuickActions.addListener(go);
    return () => { if (t) clearTimeout(t); sub.remove(); };
  }, [ready, open]);
}
