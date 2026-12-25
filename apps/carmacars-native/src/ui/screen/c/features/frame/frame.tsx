import { useContext, useMemo } from 'react';
import { revamped } from '../../../../../../../../web/src/features/admin/revamp/scope.ts';
import { View } from 'react-native';
import { HeadButton, HeadCompact } from '@/ui/clients/sframe/parts';
import { registerClient } from '../../../registry';
import type { SNode } from '../../../../../shared';
import { ScopeCtx } from '../../../css';
import { Nodes } from '../../../render';

// Parts of the portal frame (the website's layout.tsx) the app draws differently:
// - providers that only hold their children on the web: the children are drawn;
// - parts the app does with the phone itself: alerts (src/push: the phone's own notifications, their sounds and the
//   push prompt), location (src/location: the background location task), the alert
//   pulse and sounds. These draw nothing here. Live updates are clients/sframe/Live.tsx.
registerClient('features/admin/door.tsx#DoorProvider', ({ kids }) => <Nodes nodes={kids} />);
// The revamped look (web RevampScope: a display-contents div.rv round the page): the class joins the CSS scope chain
// without a box, so `.rv .adm-tile` and the other revamp.css rules reach the page as they do on the site.
registerClient('features/admin/revamp/RevampScope.tsx#RevampScope', ({ p, kids, ctx }) => <RevampKids list={Array.isArray(p.list) ? (p.list as string[]) : []} path={ctx.path.split('?')[0] ?? ''} kids={kids} />);
function RevampKids({ list, path, kids }: { list: string[]; path: string; kids?: SNode[] }) {
  const parent = useContext(ScopeCtx);
  const on = revamped(list, path);
  const scope = useMemo(() => ({ ...parent, chain: [...parent.chain, { tag: 'div', cls: [on ? 'rv' : 'rv-off'] }] }), [parent, on]);
  return <ScopeCtx.Provider value={scope}><Nodes nodes={kids} /></ScopeCtx.Provider>;
}
for (const id of ['features/push/PushPrompt.tsx#PushPrompt', 'features/push/PushAlerts.tsx#PushInvite', 'features/location/LocationSharer.tsx#LocationSharer',
  'features/motion/AlertPulse.tsx#AlertPulse', 'features/sounds/SoundAlerts.tsx#SoundAlerts']) registerClient(id, () => null);
// the bell's number as the web keeps it fresh (BellLive): the app draws what the server sent
registerClient('features/alerts/BellLive.tsx#BellLive', ({ kids }) => <Nodes nodes={kids} />);
// the header's Menu: its items (Profile, Academy, the assistant, Guide me, Report a bug) in one wrapping row
registerClient('components/AccountMenu.tsx#AccountMenu', ({ kids }) => <View><Nodes nodes={kids} /></View>);
// a header link of the frame (the Alerts bell, the plain Guide link) as a row of More (frame-strip.tsx makes these)
registerClient('app/frame-strip#ToolLink', ({ p, ctx }) => {
  const mode = useContext(HeadCompact);
  const href = String(p.href ?? '');
  if (!mode || !href) return null;
  const alerts = /alerts/.test(href);
  // the link's own words are not sent with the header (icons only there): named from its page
  const last = href.split('?')[0]!.split('/').filter(Boolean).pop() ?? '';
  const label = alerts ? 'Alerts' : String(p.label || (last ? last[0]!.toUpperCase() + last.slice(1).replace(/-/g, ' ') : 'Guide'));
  const g = alerts ? 'bell' : ({ profile: 'person', academy: 'cap', townhall: 'people', live: 'live' } as const)[last as 'live'] ?? 'book';
  return <HeadButton g={g} label={label} onPress={() => ctx.open(href)} count={Number(/\d+/.exec(String(p.label ?? ''))?.[0] ?? 0) || undefined} testID={alerts ? 'frame-alerts' : 'frame-link'} />;
});
// What's new of the other portals: the app's own store notes carry it (staff have clients/sframe/WhatsNew.tsx, REQ-1303)
for (const id of ['features/whats-new/WhatsNewClient.tsx#WhatsNewClient']) registerClient(id, () => null);
