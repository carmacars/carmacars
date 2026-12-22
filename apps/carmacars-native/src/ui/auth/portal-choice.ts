import { useEffect, useState } from 'react';
import { getFlag, setFlag } from '@/native';

// REQ-844: the portal a person with several picked on Choose a portal (app/auth/choose-portal.tsx). Kept on the phone per
// account, so the next launch opens on the same portal's tabs, as the site's "last used" cookie does.
type Listener = (p: string | null) => void;
const listeners = new Set<Listener>();
let current: { user: string; portal: string | null } | null = null;
const key = (user: string) => `portal.${user}`;

export async function choosePortal(user: string, portal: string | null): Promise<void> {
  current = { user, portal };
  await setFlag(key(user), portal);
  for (const l of listeners) l(portal);
}

/** The portal this account picked on this phone (null: none yet), and whether the phone has been asked. */
export function usePortalChoice(user: string | null | undefined): { portal: string | null; loaded: boolean } {
  const [state, set] = useState<{ portal: string | null; loaded: boolean }>(current && current.user === user ? { portal: current.portal, loaded: true } : { portal: null, loaded: false });
  useEffect(() => {
    if (!user) { set({ portal: null, loaded: true }); return; }
    let live = true;
    if (!current || current.user !== user) void getFlag(key(user)).then((v) => { if (live) { current = { user, portal: v }; set({ portal: v, loaded: true }); } });
    else set({ portal: current.portal, loaded: true });
    const l: Listener = (p) => { if (current?.user === user) set({ portal: p, loaded: true }); };
    listeners.add(l);
    return () => { live = false; listeners.delete(l); };
  }, [user]);
  return state;
}

/** The portal this account picked on this phone, or null (every portal's tabs). */
export function useChosenPortal(user: string | null | undefined): string | null {
  return usePortalChoice(user).portal;
}
