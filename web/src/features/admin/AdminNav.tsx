import { Suspense } from 'react';
import { GroupNav } from './GroupNav';
import { GROUPS } from './nav-groups';

export { GROUPS, NAV } from './nav-groups';

export function AdminSearch({ staff = false }: { staff?: boolean }) {
  // ONE box (r32): pages and records. Enter searches both; Ctrl K opens the quick list (AdminCommand), / focuses the box.
  // REQ-984: the staff portal has the same box (booking number, name or plate), its results by role (/staff/search).
  return (
    <form className="gn-search" action={staff ? '/staff/search' : '/admin/search'} role="search" data-testid={staff ? 'staff-search' : 'admin-search'}>
      <label className="vh" htmlFor="gn-q">{staff ? 'Search bookings, renters, cars and leads by booking number, name or plate' : 'Search pages, bookings, cars, owners, partners and renters'}</label>
      <input className="input" id="gn-q" name="q" type="search" placeholder={staff ? 'Booking, name or plate' : 'Search pages and records'} data-shortcut="/" autoComplete="off" />
      {staff ? null : <kbd className="adm-kbd gn-search__kbd" aria-hidden="true">Ctrl K</kbd>}
      <button className="btn btn--ghost btn--sm gn-search__go" type="submit" aria-label="Search" title="Search"><svg viewBox="0 0 20 20" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M8.5 3a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12.5 12.5 17 17" /></svg></button>
    </form>
  );
}

export function AdminNav({ counts }: { counts: Record<string, number> }) {
  return (
    <Suspense fallback={<nav className="gn" aria-label="Admin" />}>
      <GroupNav groups={GROUPS} counts={counts} label="Admin" testId="admin-nav" />
    </Suspense>
  );
}
