import { PortalTab } from '@/ui/screen/portal-page';

// REQ-844 slice 2: Admin Bookings (the website's /admin/bookings, opening on Now), native. Pull down: refresh; a short
// pull: search every booking; hold: add a rental, Now, every booking.
export default function BookingsTab() {
  return <PortalTab path="/admin/bookings" pull={{ search: { placeholder: 'CC-1042, name, email, phone, plate or car code' }, actions: [
    { key: 'new', label: 'Add a rental', glyph: '+', to: '/admin/bookings/new' },
    { key: 'now', label: 'Now', glyph: '◷', to: '/admin/bookings' },
    { key: 'all', label: 'Every booking', glyph: '▤', to: '/admin/bookings?view=all' }] }} />;
}
