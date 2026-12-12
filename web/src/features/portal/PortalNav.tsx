'use client';
import { MenuMore, PortalMenu } from '@/features/portal-nav/PortalMenu';
import { RENTER_MENU, RENTER_MORE } from './menu';

// The renter portal's menu (REQ-984): Search cars, My bookings, Messages, Documents, Help (features/portal/menu.ts).
export function PortalNav({ unread, messages = 0 }: { unread: number; messages?: number }) {
  return <PortalMenu menu={RENTER_MENU} label="Your account" unread={unread} messages={messages} testId="renter-nav" />;
}
/** Account and Rewards, in the account menu at the top. */
export function RenterMore({ unread }: { unread: number }) { return <MenuMore links={RENTER_MORE} unread={unread} />; }
