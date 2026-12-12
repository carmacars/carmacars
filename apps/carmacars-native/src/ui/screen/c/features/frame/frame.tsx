import { useContext } from 'react';
import { View } from 'react-native';
import { HeadButton, HeadCompact } from '@/ui/clients/sframe/parts';
import { registerClient } from '../../../registry';
import { Nodes } from '../../../render';

// Parts of the portal frame (the website's layout.tsx) the app draws differently:
// - providers that only hold their children on the web: the children are drawn;
// - parts the app does with the phone itself: alerts (src/push: the phone's own notifications, their sounds and the
//   push prompt), location (src/location: the background location task), the alert
//   pulse and sounds. These draw nothing here. Live updates are clients/sframe/Live.tsx.
for (const id of ['features/admin/door.tsx#DoorProvider', 'features/admin/revamp/RevampScope.tsx#RevampScope']) registerClient(id, ({ kids }) => <Nodes nodes={kids} />);
for (const id of ['features/push/PushPrompt.tsx#PushPrompt', 'features/push/PushAlerts.tsx#PushInvite', 'features/location/LocationSharer.tsx#LocationSharer',
  'features/motion/AlertPulse.tsx#AlertPulse', 'features/sounds/SoundAlerts.tsx#SoundAlerts']) registerClient(id, () => null);
// the header's Menu: its items (Profile, Academy, the assistant, Guide me, Report a bug) in one wrapping row
registerClient('components/AccountMenu.tsx#AccountMenu', ({ kids }) => <View><Nodes nodes={kids} /></View>);
// a header link of the frame (the Alerts bell, the plain Guide link) as a row of More (frame-strip.tsx makes these)
registerClient('app/frame-strip#ToolLink', ({ p, ctx }) => {
  const mode = useContext(HeadCompact);
  const href = String(p.href ?? '');
  if (mode !== 'row' || !href) return null;
  const alerts = /alerts/.test(href);
  // the link's own words are not sent with the header (icons only there): named from its page
  const last = href.split('?')[0]!.split('/').filter(Boolean).pop() ?? '';
  const label = alerts ? 'Alerts' : String(p.label || (last ? last[0]!.toUpperCase() + last.slice(1).replace(/-/g, ' ') : 'Guide'));
  return <HeadButton g={alerts ? 'bell' : 'book'} label={label} onPress={() => ctx.open(href)} testID={alerts ? 'frame-alerts' : 'frame-link'} />;
});
// What's new: the app's own store notes carry it
for (const id of ['features/whats-new/WhatsNewClient.tsx#WhatsNewClient']) registerClient(id, () => null);
