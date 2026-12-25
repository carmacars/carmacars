'use client';
import Link from '@/components/Link';
import { usePathname } from 'next/navigation';
import { MenuGroup } from '@/components/MenuGroup';
import { topCurrent, type TopIcon, type TopLink } from './links';

// REQ-143: the most used pages as their own buttons on the top bar, before Alerts and Account (the same .hd-act button:
// icon above the word on a phone, a cell of the rail's grid on a desktop, admin-ui.css "the menu's top").
const ICON: Record<TopIcon, React.ReactNode> = {
  checkin: <><circle cx="8" cy="12" r="4" /><path d="M12 12h9M18 12v3.5M21 12v2.5" /></>,
  todo: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17" /></>,
  bookings: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  insurance: <><path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.7 7 9 4.1-1.3 7-4.8 7-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  visitors: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  requests: <><path d="M4 13.5 6.5 5h11l2.5 8.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M4 13.5h4.5l1 2h5l1-2H20" /></>,
  jobs: <path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4z" />,
  map: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  checks: <><rect x="5" y="4.5" width="14" height="16" rx="2" /><path d="M9 3.5h6v2.5H9zM8.5 13l2.5 2.5 4.5-4.5" /></>,
  money: <><rect x="3" y="6" width="18" height="12.5" rx="2.2" /><path d="M3 10h18M6.5 15h4" /></>,
  owners: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.5a3.2 3.2 0 0 1 0 6.2M18 14.2a6 6 0 0 1 3 5.3" /></>,
  sales: <><path d="M4 19.5h16" /><path d="M7 16v-4.5M11 16V7.5M15 16v-6M19 16V5" /></>,
  shifts: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  pay: <><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2.1 2.8.9 2.8 2.1-1.2 2-2.8 2c-1.3 0-2.4-.5-2.9-1.5M12 6v1.8M12 16.2V18" /></>
};

/** REQ-984 (Dec 12, "There's just too many of them"): on a phone the bar keeps the first two links, Messages, Alerts and Menu;
 *  the other links and Create move into Menu (PhoneMore). */
export const PHONE_KEEP = 2;
/** REQ-1387: a phone also keeps Check-in, the third button of a person who has field work beside an office function. */
export const phoneKeep = (links: TopLink[]) => (links[2]?.icon === 'checkin' ? 3 : PHONE_KEEP);

/** The links and Create items a phone finds in Menu instead of the bar. REQ-143: a desktop keeps the same links in Menu (one row
 *  of at most six on the bar); its Create stays on the bar, so the Create group is for phones only (.hd-phone). */
export function PhoneMore({ links, create = [] }: { links: TopLink[]; create?: { href: string; label: string }[] }) {
  const rest = links.slice(phoneKeep(links));
  if (!rest.length && !create.length) return null;
  return (
    <div className="hd-narrow" data-testid="phone-more">
      <MenuGroup title="Go to">{rest.map((l) => <Link prefetch={false} key={l.href} href={l.href} className="btn btn--quiet btn--sm hd-act" data-testid={`more-${l.icon}`}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICON[l.icon]}</svg><span className="hd-lbl">{l.label}</span></Link>)}</MenuGroup>
      <MenuGroup title="Create" className="hd-phone">{create.map((l) => <Link prefetch={false} key={l.href} href={l.href} className="btn btn--quiet btn--sm hd-act" data-testid={`more-create-${l.label.toLowerCase().replace(/\W+/g, '-')}`}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg><span className="hd-lbl">{l.label}</span></Link>)}</MenuGroup>
    </div>
  );
}

export function TopLinks({ links, counts = {} }: { links: TopLink[]; counts?: Record<string, number> }) {
  const path = usePathname() ?? '';
  const here = topCurrent(links, path);
  return links.map((l, i) => {
    const n = l.count ? counts[l.count] ?? 0 : 0;
    const name = n > 0 ? `${l.label}, ${n}` : l.label;
    return (
      <Link prefetch={false} key={l.href} href={l.href} className={`btn btn--quiet btn--sm hd-act hd-go${i >= phoneKeep(links) ? ' hd-wide' : ''}`} aria-label={name} title={name} aria-current={here === l ? 'page' : undefined} data-testid={`top-${l.icon}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICON[l.icon]}</svg>
        <span className="hd-lbl" aria-hidden="true">{l.label}</span>
        {n > 0 && <span className="al-bell__n" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </Link>
    );
  });
}
