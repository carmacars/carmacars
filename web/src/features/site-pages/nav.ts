// The site's header menu and footer link lists. One copy, read by the website (src/components/Header.tsx, Footer.tsx)
// and by the app's header, menu and footer (apps/carmacars-native/src/ui/site.tsx, REQ-844). Pure: no imports.

/** [path, label, the line under it in the menu] */
export type NavItem = readonly [string, string, string];
export const NAV: readonly NavItem[] = [
  ['/cars', 'Fleet', 'Every car, with dates and prices'], ['/how-it-works', 'How it works', 'Request to book'],
  ['/delivery', 'Delivery', 'Anywhere, airports too'], ['/chauffeur', 'Chauffeur', 'A driver by the hour'], ['/requirements', 'Requirements', 'Age, licence, coverage'],
  ['/list-your-car', 'List your car', 'Owner program'], ['/faq', 'FAQ', 'Straight answers']
];
/** The menu panel's last row, after NAV. */
export const MENU_CONTACT: NavItem = ['/contact', 'Contact', 'Talk to a person'];
export const FIND_A_CAR = { href: '/cars', label: 'Find a car' } as const;

/** A footer link. when: shown only while that part of the site is on. */
export interface FootLink { href: string; label: string; testid?: string; when?: 'careers' | 'tracker' }

export const FOOTER_BLURB = 'Car rental in {{city}}, picked up or delivered. Bring it back the way you got it, and so does your deposit.';
/** Rent: these, then the use pages (SEO links of kind "use"), then RENT_TAIL. */
export const RENT_HEAD: readonly FootLink[] = [
  { href: '/cars', label: 'Fleet' }, { href: '/how-it-works', label: 'How it works' }, { href: '/requirements', label: 'Requirements and coverage' },
  { href: '/delivery', label: 'Delivery' }, { href: '/book', label: 'Request to book' }
];
export const RENT_TAIL: readonly FootLink[] = [{ href: '/guides', label: 'Guides' }];
export const TALK_TO_US = { heading: 'Talk to us', phoneNote: 'Phone and 24-hour roadside line' } as const;
/** The company list (headed by the brand name); the social links follow it. */
export const COMPANY: readonly FootLink[] = [
  { href: '/list-your-car', label: 'List your car' },
  { href: '/services', label: 'Services', testid: 'footer-services' }, { href: '/trackers', label: 'GPS tracker and kill switch', testid: 'footer-trackers', when: 'tracker' },
  { href: '/gift-cards', label: 'Gift cards', testid: 'footer-gift-cards' },
  { href: '/partners/body-shops', label: 'Body shop partners' }, { href: '/partners/tow-trucks', label: 'Tow truck partners' },
  { href: '/partners/rental-companies', label: 'Rental company partners', testid: 'footer-rental-partners' },
  { href: '/rental-software', label: 'Rental software' }, { href: '/faq', label: 'FAQ' }, { href: '/about', label: 'About' },
  { href: '/careers', label: 'Careers', testid: 'footer-careers', when: 'careers' }, { href: '/contact', label: 'Contact' }, { href: '/sign-in', label: 'Sign in' }
];
/** Legal (the site adds its cookie and motion controls after these). */
export const LEGAL_LINKS: readonly FootLink[] = [
  { href: '/terms', label: 'Terms of use' }, { href: '/privacy', label: 'Privacy policy' }, { href: '/notes', label: 'Notes' }, { href: '/cancellation-policy', label: 'Cancellation policy' }
];
/** Browse (owner, October 22, 2026): the one quiet way into the place and service pages. {{city}} is the site's city. */
export const BROWSE: readonly FootLink[] = [
  { href: '/car-rental/toronto', label: 'Car rental in {{city}}' }, { href: '/car-rental/gta', label: 'Car rental across the GTA' },
  { href: '/car-rental', label: 'All rental areas and terms' }, { href: '/detailing', label: 'Car detailing' }, { href: '/body-shop', label: 'Auto body shop' },
  { href: '/accident-help', label: 'What to do after a car accident' }, { href: '/turo-problems', label: 'Turo problems and alternatives' },
  { href: '/buy/cars-for-sale/toronto-on', label: 'Buying a car' }, { href: '/places', label: 'Every place we cover' }, { href: '/makes', label: 'Every make and model' }
];
/** The popular hubs, in this order, under these headings. */
/** REQ-1001 (Dec 12): no Services row: it was every service "in" one neighbourhood (keyword stuffing); the Rent column lists the services. */
export const HUB_HEADINGS = [['Popular makes', 'makes'], ['Popular models', 'models']] as const;
export const FOOTER_LEGAL_LINES = ['{{brand}}. {{area}}, Canada.', 'Prices in Canadian dollars, before HST unless stated.'] as const;
export const INVESTOR_LINK: FootLink = { href: '/investors', label: 'Investor sign in' };
/** The footer of a portal: one short line. */
export const PORTAL_FOOTER: readonly FootLink[] = [
  { href: '/', label: 'Website' }, { href: '/contact', label: 'Contact' }, { href: '/terms', label: 'Terms of use' }, { href: '/privacy', label: 'Privacy policy' }
];

export const SOCIAL: Readonly<Record<string, string>> = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', x: 'X', youtube: 'YouTube', linkedin: 'LinkedIn' };
export const waLink = (e164: string) => `https://wa.me/${e164.replace(/\D/g, '')}`;
/** Fills {{city}}, {{brand}} and {{area}} in the strings above. */
export const navFill = (t: string, v: { city?: string; brand?: string; area?: string }) =>
  t.replace(/\{\{(city|brand|area)\}\}/g, (_, k: 'city' | 'brand' | 'area') => v[k] ?? '');
