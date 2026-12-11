'use client';
import { MenuMore, PortalMenu } from '@/features/portal-nav/PortalMenu';
import { OWNER_MENU, OWNER_MORE } from './menu';

// The owner portal's menu (REQ-983): Cars, Bookings, Earnings, Statements, Messages; a partner rental company (0046)
// uses the same menu (features/owner/menu.ts). Documents, Rewards and Account are in the account menu (OwnerMore).
export function OwnerNav({ unread, messages = 0, partner = false }: { unread: number; messages?: number; partner?: boolean }) {
  return <PortalMenu menu={OWNER_MENU} label={partner ? 'Partner portal' : 'Owner portal'} unread={unread} messages={messages} testId="owner-nav" />;
}
/** Documents, Rewards (not for a partner) and Account, in the account menu at the top. */
export function OwnerMore({ unread, partner = false }: { unread: number; partner?: boolean }) {
  return <MenuMore links={partner ? OWNER_MORE.filter((l) => l.href !== '/owner/rewards') : OWNER_MORE} unread={unread} />;
}
