import { PortalTab } from '@/ui/screen/portal-page';

// REQ-844 slice 2: the Admin's To do (the website's /admin), native. Pull down: refresh; hold: add a rental, send an offer, Bookings now.
export default function TodoTab() {
  return <PortalTab path="/admin" pull={{ actions: [
    { key: 'new', label: 'Add a rental', glyph: '+', to: '/admin/bookings/new' },
    { key: 'offer', label: 'Send an offer', glyph: '✉', to: '/admin/offers/new' },
    { key: 'now', label: 'Now', glyph: '◷', to: '/admin/bookings' }] }} />;
}
