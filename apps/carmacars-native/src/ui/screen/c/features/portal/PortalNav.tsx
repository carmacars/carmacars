import { Pressable, Text, View } from 'react-native';
import { RENTER_MORE, OWNER_MORE } from '@/shared';
import { color, space, type } from '@/theme';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// REQ-984: the account menu's links that left the short menus (web/src/features/portal-nav/PortalMenu.tsx MenuMore):
// the renter's Account and Rewards, the owner's Documents, Rewards and Account.
function More({ links, unread }: { links: Array<{ href: string; label: string; count?: string }>; unread: number }) {
  const ctx = useScreen();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {links.map((l) => (
        <Pressable key={l.href} accessibilityRole="link" onPress={() => ctx.open(l.href)} style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: 10 }, pressed && { backgroundColor: color.field }]}>
          <Text style={type.label}>{l.label}{l.count === 'unread' && unread > 0 ? ` (${unread})` : ''}</Text>
        </Pressable>))}
    </View>
  );
}
registerClient('features/portal/PortalNav.tsx#RenterMore', ({ p }) => <More links={RENTER_MORE} unread={Number(p.unread) || 0} />);
registerClient('features/owner/OwnerNav.tsx#OwnerMore', ({ p }) => <More links={OWNER_MORE.filter((l) => (p.partner ? l.href !== '/owner/rewards' : !(l as { partner?: true }).partner))} unread={Number(p.unread) || 0} />);
