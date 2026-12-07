import { BrandMark } from '@/components/BrandMark';
import { PortalCardLink } from './PortalCardLink';
import type { PortalKey, PortalLink } from '@/server/portals';
import { CHOOSE_PORTAL, PORTAL_ICON } from './portal-list';

// "Choose a portal" (0720, the owner's redesign of November 7): the brand mark, then one large card per portal the
// person has, the one they used last first: an icon, the portal's name, one line of what is there and their role in it.
// The card is one link (a large tap target on a phone); choosing it remembers the portal for next time (PortalCardLink).
export { LAST_PORTAL_COOKIE } from './roles';
export { orderCards } from './portal-list';
import { LAST_PORTAL_COOKIE } from './roles';

export interface PortalCard extends PortalLink { what: string; role: string; icon: PortalKey }


export function PortalChooser({ cards, email, last, banner, footer }: { cards: PortalCard[]; email: string; last: string | null; banner?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="cp" data-testid="choose-portal-page">
      <div className="cp__in">
        <div className="cp__brand"><BrandMark size={44} /><span className="cp__word">CarmaCars</span></div>
        {banner}
        <header className="cp__head">
          <h1 className="d2">{CHOOSE_PORTAL.title}</h1>
          <p className="muted">{CHOOSE_PORTAL.signedInAs} <b data-testid="account-email">{email}</b></p>
        </header>
        <ul className="cp__list" data-testid="choose-portal">
          {cards.map((c) => (
            <li key={c.href}>
              <PortalCardLink className={`cp-card${c.key === last ? ' is-last' : ''}`} href={c.href} portal={c.key} cookie={LAST_PORTAL_COOKIE}>
                <span className="cp-card__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={PORTAL_ICON[c.icon]} /></svg>
                </span>
                <span className="cp-card__body">
                  <span className="cp-card__name">{c.label}{c.key === last && <span className="cp-card__last">{CHOOSE_PORTAL.lastUsed}</span>}</span>
                  <span className="cp-card__what">{c.what}</span>
                  <span className="cp-card__role">{c.role}</span>
                </span>
                <span className="cp-card__go" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" /></svg></span>
              </PortalCardLink>
            </li>
          ))}
        </ul>
        {footer}
      </div>
    </div>
  );
}
