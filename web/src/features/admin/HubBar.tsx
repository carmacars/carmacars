'use client';
import Link from '@/components/Link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { placeOf, type Hub, type Section } from './hubs';

// The rows on top of a page (r27): the section's pages (Cars: Vehicles, Listings, Maintenance), then, when the page is in a
// page group, the group's tabs (Vehicles: All cars, Rates for many cars...). Red, black and white; on a phone each row
// scrolls sideways with the current one in view. Nothing shows on a page outside them or on a detail page.
// The current tab stands in the middle of its row, and again once the letters have arrived: measured before the font, a
// tab near the edge stayed half cut off (REQ-1516).
const middle = (el: HTMLAnchorElement) => { const row = el.parentElement; if (row) row.scrollLeft += el.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - el.offsetWidth) / 2; };
const seen = (el: HTMLAnchorElement | null) => { if (!el) return; middle(el); void document.fonts?.ready.then(() => { if (el.isConnected) middle(el); }); };

function Bar({ hubs, sections, counts, meHref }: { hubs: Hub[]; sections: Section[]; counts: Record<string, number>; meHref?: string }) {
  const path = usePathname() ?? '';
  const sp = useSearchParams();
  const { section, hub } = placeOf(sections, hubs, path, sp?.toString() ?? '');
  const tabs = hub && hub.hub.tabs.length > 1 && (!section || section.current.key === hub.hub.key) ? hub : null;
  if (!section && !tabs) return null;

  return (
    <div className="hub-rows" data-testid="hub-rows">
      {section && (
        <nav className="hub hub--section" aria-label={section.label} data-testid="section-bar">
          {/* REQ-905: the Me header opens the person's Profile (where the birthday is); it is not one of the section's items */}
          {meHref && section.label === 'Me'
            ? <Link prefetch={false} scroll={false} className="hub__name" href={meHref} title="Your profile" data-testid="me-header">{section.label}: your profile</Link>
            : <span className="hub__name" aria-hidden="true">{section.label}</span>}
          <div className="hub__tabs">
            {section.items.map((i) => (
              <Link prefetch={false} scroll={false} key={i.key} href={i.href} aria-current={i === section.current ? (tabs ? 'true' : 'page') : undefined} ref={i === section.current ? seen : undefined}>
                {i.label}{counts[i.href] ? <span className="pt__count">{counts[i.href]}</span> : null}
              </Link>
            ))}
          </div>
        </nav>
      )}
      {tabs && (
        <nav className={`hub${section ? ' hub--sub' : ''}`} aria-label={tabs.hub.label} data-testid="hub-bar" data-hub={tabs.hub.key}>
          {!section && <span className="hub__name" aria-hidden="true">{tabs.hub.label}</span>}
          <div className="hub__tabs">
            {tabs.hub.tabs.map((t) => (
              <Link prefetch={false} scroll={false} key={t.href} href={t.href} aria-current={t === tabs.tab ? 'page' : undefined} ref={t === tabs.tab ? seen : undefined}>
                {t.label}{counts[t.href] ? <span className="pt__count">{counts[t.href]}</span> : null}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

export function HubBar({ hubs, sections = [], counts = {}, meHref }: { hubs: Hub[]; sections?: Section[]; counts?: Record<string, number>; meHref?: string }) {
  return <Suspense fallback={null}><Bar hubs={hubs} sections={sections} counts={counts} meHref={meHref} /></Suspense>;
}
