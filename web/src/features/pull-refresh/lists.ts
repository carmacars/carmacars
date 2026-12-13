// REQ-845: which lists offer a short-pull search and a held-pull action tray. ONE table for the website (PullToRefresh.tsx)
// and the app's tabs (apps/carmacars-native/app/(tabs)). Pure: no imports. `to` is a path; `param` is the list's search
// address parameter (default q). A list not named here keeps the plain pull to refresh.
export interface PullListAction { key: string; label: string; glyph: string; to: string }
export interface PullList { search?: { placeholder: string; param?: string }; actions: PullListAction[] }

/** The lead list's tray (the same chips as the list: mine, new, not claimed). */
function LEADS(base: string): PullListAction[] {
  return [
    { key: 'mine', label: 'Mine', glyph: '★', to: `${base}?mine=1` },
    { key: 'new', label: 'New', glyph: '+', to: `${base}?status=new` },
    { key: 'unclaimed', label: 'Not claimed', glyph: '◌', to: `${base}?status=unclaimed` }];
}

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
    { key: 'calendar', label: 'Calendar', glyph: '▦', to: '/admin/calendar' }] },
  // REQ-845: Leads, Chats and the renter's My bookings, and the staff portal's copies of To do, Bookings and Cars
  '/admin/sales-leads': { search: { placeholder: 'Name, phone, email or car' }, actions: LEADS('/admin/sales-leads') },
  '/admin/messages': { search: { placeholder: 'Name, phone, email or booking' }, actions: [
    { key: 'new', label: 'New message', glyph: '+', to: '/admin/messages?new=1' },
    { key: 'leads', label: 'Leads', glyph: '☆', to: '/admin/sales-leads' }] },
  '/staff': { actions: [
    { key: 'now', label: 'Now', glyph: '◷', to: '/staff/bookings' },
    { key: 'messages', label: 'Messages', glyph: '✉', to: '/staff/messages' },
    { key: 'leads', label: 'Leads', glyph: '☆', to: '/staff/sales-leads' }] },
  '/staff/bookings': { search: { placeholder: 'CC-1042, name, email, phone, plate or car code' }, actions: [
    { key: 'now', label: 'Now', glyph: '◷', to: '/staff/bookings' },
    { key: 'all', label: 'Every booking', glyph: '▤', to: '/staff/bookings?view=all' }] },
  '/staff/cars': { search: { placeholder: 'Plate, model, owner or car code' }, actions: [
    { key: 'listings', label: 'Listings', glyph: '▣', to: '/staff/listings' },
    { key: 'calendar', label: 'Calendar', glyph: '▦', to: '/staff/calendar' }] },
  '/staff/sales-leads': { search: { placeholder: 'Name, phone, email or car' }, actions: LEADS('/staff/sales-leads') },
  '/staff/messages': { search: { placeholder: 'Name, phone, email or booking' }, actions: [
    { key: 'new', label: 'New message', glyph: '+', to: '/staff/messages?new=1' }] },
  '/account': { actions: [
    { key: 'book', label: 'Book a car', glyph: '+', to: '/cars' },
    { key: 'messages', label: 'Messages', glyph: '✉', to: '/account/messages' },
    { key: 'documents', label: 'Documents', glyph: '▤', to: '/account/documents' }] }
};
/** The list for a page path, or null (an exact match: a booking's own page is not a list). */
export const pullListFor = (pathname: string): PullList | null => PULL_LISTS[pathname.replace(/\/+$/, '') || '/'] ?? null;
