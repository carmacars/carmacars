import { useEffect, type ReactNode } from 'react';
import { Small, Button } from '@/ui/kit';
import { useApp } from '@/app-state';
import { openSite } from '@/native';
import type { ClientComp } from '../types';

// features/admin/ViewAs.tsx: the website opens a real person's portal by posting a form that sets a cookie in the browser.
// The app has no such cookie (its own preview, More > Preview as, opens the demo accounts), so these buttons open the
// website's Portals page in the browser, where the same button works. Drawn as the site's form they did nothing.
const usePortals = () => {
  const { config } = useApp();
  return () => void openSite('/admin/portals', config?.site_url);
};
const NAME: Record<string, string> = { account: 'renter portal', owner: 'owner portal', va: 'staff portal', field: 'staff portal (field work)', investor: 'investor portal' };

export const ViewAsButton: ClientComp<{ portal: string; label?: ReactNode; testId?: string }> = ({ p }) => {
  const open = usePortals();
  return <Button label={typeof p.label === 'string' ? p.label : `View as (${NAME[p.portal] ?? p.portal})`} variant="outline" size="sm" hint="Opens on carmacars.ca" onPress={open} testID={p.testId} />;
};

export const ViewAsPicker: ClientComp<{ people: Array<{ id: string }>; testId?: string }> = ({ p }) => {
  const open = usePortals();
  if (!p.people.length) return <Small>No one has this portal yet.</Small>;
  return <Button label="Open as a person on carmacars.ca" variant="outline" size="sm" onPress={open} testID={p.testId} />;
};

/** features/live/realtime/LiveRefresh.tsx RefreshIn (REQ-716): a page shown from a kept copy loads again once, after `ms`. */
export const RefreshIn: ClientComp<{ ms: number }> = ({ p, ctx }) => {
  useEffect(() => { const t = setTimeout(ctx.reload, p.ms); return () => clearTimeout(t); }, [p.ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};
