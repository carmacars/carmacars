import Link from '@/components/Link';
import type { SiteSettings } from '@/lib/types';
import { Wordmark } from './Wordmark';
import { CookiePrefsButton } from './CookieBanner';
import { MotionPauseToggle } from '@/portable/motion/react';
import { napAddress } from '@/features/seo/business';
import { PortalSwitchFooter } from './HeaderClient';
import type { HubLinks } from '@/features/seo/data';
import type { AppLinks } from '@/lib/site';
import { AppDownload } from '@/features/push/AppDownload';
import { AccidentBand } from '@/features/accident-help/AccidentHelpPage';

import { ALL_AREAS, BROWSE, COMPANY, FIND_A_CAR, FOOTER_BLURB, FOOTER_LEGAL_LINES, HUB_HEADINGS, INVESTOR_LINK, LEGAL_LINKS, PORTAL_FOOTER, RENT_HEAD, RENT_TAIL, SOCIAL, TALK_TO_US, navFill, waLink, type FootLink } from '@/features/site-pages/nav';
export { waLink };
const li = (l: FootLink, v: { city: string }) => <li key={l.href}><Link prefetch={false} href={l.href} data-testid={l.testid}>{navFill(l.label, v)}</Link></li>;

type Link_ = { slug: string; kind: string; name: string; path: string };
export function Footer({ s, reply, links = [], hubs, careers = false, apps, tracker = false }: { s: SiteSettings; reply: string; links?: Link_[]; hubs?: HubLinks; careers?: boolean; apps?: AppLinks; /** r48: the tracker product is on (its page exists) */ tracker?: boolean }) {
  const places = links.filter((l) => l.kind === 'location');
  const uses = links.filter((l) => l.kind === 'use');
  const v = { city: s.city, brand: s.brand_name, area: s.service_area };
  const on = (l: FootLink) => !l.when || (l.when === 'careers' ? careers : tracker);
  const socials = Object.entries(s.social_links ?? {}).filter(([k, v]) => SOCIAL[k] && /^https:\/\//.test(v));
  // inside a portal: one short line (contact, the public site, the legal pages) instead of the site's long footer
  const compact = (
    <footer className="site-footer site-footer--portal on-dark" data-testid="portal-footer">
      <div className="wrap footer-portal">
        <span>{s.brand_name}</span>
        {s.phone && <a href={`tel:${s.phone}`}>{s.phone_display}</a>}
        {s.public_email && <a href={`mailto:${s.public_email}`}>{s.public_email}</a>}
        {PORTAL_FOOTER.map((l) => <Link key={l.href} prefetch={false} href={l.href}>{l.label}</Link>)}
        <CookiePrefsButton />
        <MotionPauseToggle className="motion-pause" />
      </div>
    </footer>
  );
  return <PortalSwitchFooter compact={compact} full={(
    <footer className="site-footer on-dark">
      <div className="wrap">
        {/* REQ-703: "In an accident? Call us first" on every public page, with the way into the accident help pages */}
        <AccidentBand phone={s.phone || null} phoneDisplay={s.phone_display || null} />
        <div className="footer-grid">
          <div className="footer-cta stack">
            {s.tagline && <p className="d3">{s.tagline}</p>}
            <p className="muted small measure">{navFill(FOOTER_BLURB, v)}</p>
            <p><Link prefetch={false} className="btn btn--primary" href={FIND_A_CAR.href}>{FIND_A_CAR.label}</Link></p>
            {apps && (apps.ios || apps.android) ? <AppDownload apps={apps} /> : null}
          </div>
          <nav aria-label="Rent"><h2>Rent</h2><ul>
            {RENT_HEAD.map((l) => li(l, v))}
            {uses.map((l) => <li key={l.slug}><Link prefetch={false} href={l.path}>{l.name}</Link></li>)}
            {RENT_TAIL.map((l) => li(l, v))}
          </ul></nav>
          {places.length > 0 && <nav aria-label="Locations"><h2>Locations</h2><ul>
            {places.map((l) => <li key={l.slug}><Link prefetch={false} href={l.path}>{l.name}</Link></li>)}
            {li(ALL_AREAS, v)}
          </ul></nav>}
          <div className="footer-contact"><h2>{TALK_TO_US.heading}</h2><ul>
            {s.phone && <li><a href={`tel:${s.phone}`}>{s.phone_display}</a><span>{TALK_TO_US.phoneNote}</span></li>}
            {s.whatsapp && <li><a href={waLink(s.whatsapp)} rel="noopener">WhatsApp</a></li>}
            {s.public_email && <li><a href={`mailto:${s.public_email}`}>{s.public_email}</a></li>}
            <li><span>{[s.opening_hours_text, reply].filter(Boolean).join('. ')}.</span></li>
            {napAddress(s).street && <li><span data-testid="footer-address">{napAddress(s).line}</span></li>}
          </ul></div>
          <nav aria-label="Company"><h2>{s.brand_name}</h2><ul>
            {COMPANY.filter(on).map((l) => li(l, v))}
            {socials.map(([k, v]) => <li key={k}><a href={v} rel="noopener">{SOCIAL[k]}</a></li>)}
          </ul></nav>
          <nav aria-label="Legal"><h2>Legal</h2><ul>
            {LEGAL_LINKS.map((l) => li(l, v))}
            <li><CookiePrefsButton /></li>
            <li><MotionPauseToggle className="motion-pause" /></li>
          </ul></nav>
        </div>
        {/* Browse (owner, October 22, 2026): the one quiet way into the place and service pages; they link on among themselves */}
        <nav aria-label="Browse" className="footer-browse"><h2>Browse</h2><ul>
          {BROWSE.map((l) => li(l, v))}
        </ul></nav>
        {/* 0124: the popular hubs of the priority list (cities nearest us, the first services, the popular makes and
            models), on every page, so a crawler reaches them in one click from anywhere */}
        {HUB_HEADINGS.map(([h, k]) => [h, hubs?.[k]] as const)
          .filter(([, l]) => l && l.length > 0).map(([h, l]) => (
            <nav key={h} aria-label={h} className="footer-browse"><h2>{h}</h2><ul>
              {l!.map((x) => <li key={x.path}><Link prefetch={false} href={x.path}>{x.name}</Link></li>)}
            </ul></nav>
          ))}
        <div className="footer-legal">
          {FOOTER_LEGAL_LINES.map((t) => <span key={t}>{navFill(t, v)}</span>)}
          <Link prefetch={false} className="footer-investor" href={INVESTOR_LINK.href}>{INVESTOR_LINK.label}</Link>
        </div>
        <Wordmark s={s} className="wordmark--xl footer-mark" link={false} />
      </div>
    </footer>
  )} />;
}
