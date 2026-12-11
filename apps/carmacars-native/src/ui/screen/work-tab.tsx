import { useEffect, useState } from 'react';
import { useNavigation } from 'expo-router';
import { useApp } from '@/app-state';
import { staffTabs } from '@/logic/roles';
import { Busy } from '@/ui/kit';
import { PortalScreen } from './portal-screen';

// REQ-844 slice 3: a staff tab: the i-th button of the website's staff top bar (To do, Requests, Money, Jobs...), its page
// drawn natively. A filter or tab inside it changes the page in place; tapping the tab again shows its first page.
export function WorkTab({ i }: { i: number }) {
  const { me } = useApp();
  const link = staffTabs(me?.roles ?? null)[i];
  const [path, setPath] = useState(link?.href ?? '/staff');
  const nav = useNavigation();
  useEffect(() => { if (link) setPath(link.href); }, [link?.href]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => nav.addListener('tabPress' as never, () => { if (link) setPath(link.href); }), [nav, link]);
  useEffect(() => { if (link) nav.setOptions({ title: link.label }); }, [nav, link]);
  if (!link) return <Busy label="Loading" />;
  return <PortalScreen path={path} onPath={setPath} title={false} />;
}
