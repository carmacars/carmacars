import type { MenuLink, PageTab } from '../portal-nav/tabs.ts';
import { ACCOUNT_TAB_LABELS, CARS_TAB_LABELS, MONEY_TAB_LABELS, OWNER_MENU_LINKS, OWNER_MORE_LINKS } from '../app-words/owner-cars.ts';

// The owner portal's menu (REQ-984, Dec 11 2026: Cars, Bookings, Earnings, Statements, Messages; Documents, Rewards and
// Account in the account menu); a partner rental company has the same menu without Rewards (its Money has no invoices). Cars holds the cars and their bookings; Money the statements, payouts and invoices on one page; Account the
// profile, banking and notifications on one page. Pure: OwnerNav and the unit tests read it.
export const OWNER_MENU: MenuLink[] = OWNER_MENU_LINKS as MenuLink[];
export const OWNER_MORE: MenuLink[] = OWNER_MORE_LINKS as MenuLink[];

export const OWNER_CARS_TABS: PageTab[] = [
  { key: 'cars', href: '/owner/vehicles', label: CARS_TAB_LABELS.cars },
  { key: 'bookings', href: '/owner/vehicles?tab=bookings', label: CARS_TAB_LABELS.bookings }
];
/** Money: what you earned (statements), what we sent (payouts), what you owe (invoices; a partner or a fleet supplier, 0710, pays no fees). */
export const OWNER_MONEY_TABS: PageTab[] = [
  { key: 'statements', href: '/owner/money', label: MONEY_TAB_LABELS.statements },
  { key: 'payouts', href: '/owner/money?tab=payouts', label: MONEY_TAB_LABELS.payouts },
  { key: 'invoices', href: '/owner/money?tab=invoices', label: MONEY_TAB_LABELS.invoices, not: 'nofees' }
];
export const OWNER_ACCOUNT_TABS: PageTab[] = [
  { key: 'profile', href: '/owner/account', label: ACCOUNT_TAB_LABELS.profile },
  { key: 'banking', href: '/owner/account?tab=banking', label: ACCOUNT_TAB_LABELS.banking },
  { key: 'notifications', href: '/owner/account?tab=notifications', label: ACCOUNT_TAB_LABELS.notifications }
];

export const OWNER_MOVED: Record<string, [string, string | null]> = {
  '/owner/bookings': ['/owner/vehicles', 'bookings'],
  '/owner/statements': ['/owner/money', 'statements'],
  '/owner/payouts': ['/owner/money', 'payouts'],
  '/owner/invoices': ['/owner/money', 'invoices'],
  '/owner/profile': ['/owner/account', 'profile'],
  '/owner/banking': ['/owner/account', 'banking'],
  '/owner/notifications': ['/owner/account', 'notifications']
};
