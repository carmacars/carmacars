import Link from '@/components/Link';
import type { SiteSettings } from '@/lib/types';
import { Wordmark } from './Wordmark';
import { AccountLink, MenuButton, NavLink, PublicOnly } from './HeaderClient';
import { SiteSearch } from '@/features/search/SiteSearch';
import { FIND_A_CAR, MENU_CONTACT, NAV } from '@/features/site-pages/nav';

export { NAV };

export function Header({ s }: { s: SiteSettings }) {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="site-header on-dark">
        <div className="wrap">
          <Wordmark s={s} />
          <PublicOnly><nav className="nav" aria-label="Main">
            {NAV.map(([h, l]) => <NavLink key={h} className="nav__link" href={h}>{l}</NavLink>)}
          </nav></PublicOnly>
          <div className="header-actions">
            {/* release 28: one search box on every page and portal (features/search) */}
            <SiteSearch />
            <AccountLink className="btn btn--quiet btn--sm header-signin" />
            <PublicOnly keep={['account']}><Link prefetch={false} className="btn btn--primary btn--sm" href={FIND_A_CAR.href}>{FIND_A_CAR.label}</Link></PublicOnly>
            <MenuButton />
          </div>
        </div>
      </header>
      <div className="menu-panel on-dark" id="menu" inert>
        <nav className="menu-panel__links" aria-label="Menu">
          {NAV.map(([h, l, sub]) => <NavLink key={h} href={h}>{l}<span>{sub}</span></NavLink>)}
          <NavLink href={MENU_CONTACT[0]}>{MENU_CONTACT[1]}<span>{MENU_CONTACT[2]}</span></NavLink>
        </nav>
        <div className="row"><AccountLink className="btn btn--light" /><Link prefetch={false} className="btn btn--primary" href={FIND_A_CAR.href}>{FIND_A_CAR.label}</Link></div>
      </div>
    </>
  );
}
