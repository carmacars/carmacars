import type { MenuLink, PageTab } from '../portal-nav/tabs.ts';

// The renter portal's menu (REQ-984, co-owner doc 2 edit 36: "Renters short menu (Search cars, My bookings, Messages,
// Documents, Help)"). My bookings is the home (the trip that needs you now, first, with its next step); Rewards and the
// account (profile and notifications) moved into the account menu at the top. Pure: PortalNav and the unit tests read it.
export const RENTER_MENU: MenuLink[] = [
  { href: '/cars', label: 'Search cars', icon: 'search', exact: true },
  { href: '/account', label: 'My bookings', icon: 'car', exact: true, also: ['/account/bookings'] },
  { href: '/account/messages', label: 'Messages', icon: 'chat', count: 'messages' },
  { href: '/account/documents', label: 'Documents', icon: 'doc' },
  { href: '/account/guide', label: 'Help', icon: 'help' }
];
/** The account menu's links (top right): the pages the short menu left out. */
export const RENTER_MORE: MenuLink[] = [
  { href: '/account/profile', label: 'Account', icon: 'user', count: 'unread', also: ['/account/notifications'] },
  { href: '/account/rewards', label: 'Rewards', icon: 'star', also: ['/account/gift-cards'] },
  { href: '/account/trackers', label: 'My trackers', icon: 'car' }
];

/** Account: the profile (details, sign-in, card, drivers) and the notifications (messages and email preferences). */
export const RENTER_ACCOUNT_TABS: PageTab[] = [
  { key: 'profile', href: '/account/profile', label: 'Profile' },
  { key: 'notifications', href: '/account/profile?tab=notifications', label: 'Notifications' }
];

/** The old addresses: where each now lives (the merged page and its tab). */
export const RENTER_MOVED: Record<string, [string, string | null]> = {
  '/account/notifications': ['/account/profile', 'notifications'],
  '/account/bookings': ['/account', null]
};
