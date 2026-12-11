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

/** The portal this account picked on this phone, or null (every portal's tabs). */
export function useChosenPortal(user: string | null | undefined): string | null {
  const [portal, set] = useState<string | null>(current && current.user === user ? current.portal : null);
  useEffect(() => {
    if (!user) { set(null); return; }
    let live = true;
    if (!current || current.user !== user) void getFlag(key(user)).then((v) => { if (live) { current = { user, portal: v }; set(v); } });
    else set(current.portal);
    const l: Listener = (p) => { if (current?.user === user) set(p); };
    listeners.add(l);
    return () => { live = false; listeners.delete(l); };
  }, [user]);
  return portal;
}
