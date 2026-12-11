import { View } from 'react-native';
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
registerClient('components/AccountMenu.tsx#AccountMenu', ({ kids }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}><Nodes nodes={kids} /></View>);
