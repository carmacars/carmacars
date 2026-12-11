import { PortalTab } from '@/ui/screen/portal-page';

// REQ-844 slice 2: Admin Cars (the website's /admin/vehicles), native. Pull down: refresh; a short pull: search the
// fleet; hold: add a car, listings, the calendar.
export default function FleetTab() {
  return <PortalTab path="/admin/vehicles" pull={{ search: { placeholder: 'Plate, model, owner, fleet number, supplier or mode' }, actions: [
    { key: 'new', label: 'Add a car', glyph: '+', to: '/admin/vehicles/new' },
    { key: 'listings', label: 'Listings', glyph: '▣', to: '/admin/listings' },
    { key: 'calendar', label: 'Calendar', glyph: '▦', to: '/admin/calendar' }] }} />;
}
