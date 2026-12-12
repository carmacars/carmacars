// REQ-845: which lists offer a short-pull search and a held-pull action tray. ONE table for the website (PullToRefresh.tsx)
// and the app's tabs (apps/carmacars-native/app/(tabs)). Pure: no imports. `to` is a path; `param` is the list's search
// address parameter (default q). A list not named here keeps the plain pull to refresh.
export interface PullListAction { key: string; label: string; glyph: string; to: string }
export interface PullList { search?: { placeholder: string; param?: string }; actions: PullListAction[] }

export const PULL_LISTS: Readonly<Record<string, PullList>> = {
  '/admin': { actions: [
    { key: 'new', label: 'Add a rental', glyph: '+', to: '/admin/bookings/new' },
    { key: 'offer', label: 'Send an offer', glyph: '✉', to: '/admin/offers/new' },
    { key: 'now', label: 'Now', glyph: '◷', to: '/admin/bookings' }] },
  '/admin/bookings': { search: { placeholder: 'CC-1042, name, email, phone, plate or car code' }, actions: [
    { key: 'new', label: 'Add a rental', glyph: '+', to: '/admin/bookings/new' },
    { key: 'now', label: 'Now', glyph: '◷', to: '/admin/bookings' },
    { key: 'all', label: 'Every booking', glyph: '▤', to: '/admin/bookings?view=all' }] },
  '/admin/vehicles': { search: { placeholder: 'Plate, model, owner, fleet number, supplier or mode' }, actions: [
    { key: 'new', label: 'Add a car', glyph: '+', to: '/admin/vehicles/new' },
    { key: 'listings', label: 'Listings', glyph: '▣', to: '/admin/listings' },
    { key: 'calendar', label: 'Calendar', glyph: '▦', to: '/admin/calendar' }] }
};
/** The list for a page path, or null (an exact match: a booking's own page is not a list). */
export const pullListFor = (pathname: string): PullList | null => PULL_LISTS[pathname.replace(/\/+$/, '') || '/'] ?? null;
