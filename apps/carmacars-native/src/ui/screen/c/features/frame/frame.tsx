import { registerClient } from '../../../registry';
import { Nodes } from '../../../render';

// Parts of the portal frame (the website's layout.tsx) the app draws differently:
// - providers that only hold their children on the web: the children are drawn;
// - parts the app does with the phone itself: alerts (src/push: the phone's own notifications, their sounds and the
//   push prompt), location (src/location: the background location task), the account menu (the Account tab), the alert
//   pulse and live refresh (a pushed alert reloads the screen; pull down reloads it too). These draw nothing here.
for (const id of ['features/admin/door.tsx#DoorProvider', 'features/admin/revamp/RevampScope.tsx#RevampScope']) registerClient(id, ({ kids }) => <Nodes nodes={kids} />);
for (const id of ['features/push/PushPrompt.tsx#PushPrompt', 'features/push/PushAlerts.tsx#PushInvite', 'features/location/LocationSharer.tsx#LocationSharer', 'components/AccountMenu.tsx#AccountMenu',
  'features/motion/AlertPulse.tsx#AlertPulse', 'features/live/realtime/LiveRefresh.tsx#LivePortal', 'features/sounds/SoundAlerts.tsx#SoundAlerts']) registerClient(id, () => null);
