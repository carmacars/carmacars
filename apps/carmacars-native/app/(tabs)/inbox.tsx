import { useApp } from '@/app-state';
import { Screen } from '@/ui/kit';
import { Messenger } from '@/ui/clients/msg/Messenger';

// REQ-982 (Mahad doc 2 edit 30): the Messages tab. Staff and Admins: every conversation that is theirs (it replaced the
// Inbox of REQ-698); an owner: their conversation with CarmaCars; a renter: one conversation a booking. The same screen
// as the website's Messages page (src/ui/clients/msg/Messenger.tsx).
export default function MessagesTab() {
  const { me, open } = useApp();
  const r = me?.roles;
  const side = r && (r.admin || r.va || r.field) ? 'staff' : r?.owner ? 'owner' : 'renter';
  const base = r?.admin ? '/admin' : side === 'staff' ? '/staff' : side === 'owner' ? '/owner' : '/account';
  return (
    <Screen testID="messages">
      <Messenger p={{ side, base, field: !!r && !r.admin && !r.va && !!r.field }} ctx={{ open, reload: () => undefined, path: `${base}/messages` }} />
    </Screen>
  );
}
