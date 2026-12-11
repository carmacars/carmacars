// Mobile API routes for owner cars, bookings and the list-your-car apply flow (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { bag, bool, num, obj, oneOf, opt, str } from '../shape.ts';
import { get, send, type RouteTable } from '../route-def.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cents = opt(num({ int: true, min: 0, max: 100_000_000 }));
const DOC_KINDS = ['ownership_permit', 'finance_party_permission', 'owner_insurance_proof', 'owner_id', 'lien_payout_letter', 'corporate_documents', 'uvip', 'safety_certificate', 'new_registration'] as const;

export const OWNER_CARS = {
  // the pages, as the website's page works them out (src/server/mobile/areas/owner-cars.ts)
  'owner.homePage': get('/owner/home-page'),
  'owner.carsPage': get('/owner/vehicles'),
  'owner.bookingsPage': get('/owner/vehicles/bookings'),
  'owner.vehiclePage': get('/owner/vehicles/:id'),
  'owner.addPage': get('/owner/vehicles/add/page'),
  'owner.notOwner': get('/owner/not-an-owner'),
  // the steps of those pages: the website's server actions
  'owner.plate': send('POST', '/owner/vehicles/:id/plate', obj({ plate: str({ max: 12, what: 'The plate' }) })),
  'owner.exitNotice': send('POST', '/owner/vehicles/:id/exit-notice', obj({ reason: str({ max: 500 }), returnTo: str({ max: 500 }), confirmed: bool })),
  'owner.buyout': send('POST', '/owner/vehicles/:id/buyout', obj({ note: str({ max: 500 }), confirmed: bool })),
  'owner.stage': send('POST', '/owner/vehicles/:id/stage', obj({ op: oneOf('appointment', 'visited'), at: opt(str({ max: 40 })), place: opt(str({ max: 200 })), fees_paid: opt(bool) })),
  'owner.uploadStart': send('POST', '/owner/vehicles/:id/uploads', obj({ kind: oneOf(...DOC_KINDS), contentType: oneOf('image/jpeg', 'image/png', 'application/pdf'), size: num({ int: true, min: 1, max: 20_000_000 }) })),
  'owner.uploadDone': send('POST', '/owner/uploads/done', obj({ ticket: str({ min: 10, max: 4000 }) })),
  'owner.priceLimits': send('PUT', '/owner/price-limits', obj({ scope: oneOf('owner', 'car'), vehicle_id: opt(str({ re: UUID })), min_daily_cents: cents, max_daily_cents: cents })),
  'owner.bookOwn': send('POST', '/owner/own-bookings', obj({ vehicle_id: str({ re: UUID, what: 'The car' }), pickup: str({ max: 40 }), ret: str({ max: 40 }), note: str({ max: 500 }), who: oneOf('self', 'other'),
    driver: opt(obj({ full_name: str({ max: 120 }), email: str({ max: 200 }), mobile: str({ max: 30 }), date_of_birth: str({ max: 10 }) })), ack: bool })),
  'owner.appAnswer': send('POST', '/owner/applications/:id/answer', obj({ reply: str({ max: 4000 }) })),
  // the application (/list-your-car/apply): anyone may apply; the draft is kept on the account once signed in
  'apply.start': get('/owner/apply', 'public'),
  'apply.save': send('PUT', '/owner/apply/draft', obj({ state: bag({ maxBytes: 100_000 }) })),
  'apply.vin': send('POST', '/owner/apply/vin', obj({ vin: str({ max: 30 }) }), 'public'),
  // the earnings calculator's numbers (public.owner_calc_data, as the site's calculator reads them with the anon key)
  'apply.calc': get('/owner/calc', 'public'),
  'apply.models': send('POST', '/owner/apply/models', obj({ make: str({ min: 1, max: 60 }), year: num({ int: true, min: 1980, max: 2100 }) }), 'public'),
  'apply.methods': send('POST', '/owner/apply/methods', obj({ held_by: str({ max: 20 }), title_status: str({ max: 20 }), mode: str({ max: 20 }) }), 'public'),
  'apply.submit': send('POST', '/owner/apply', obj({ state: bag({ maxBytes: 100_000 }), password: str({ max: 200, trim: false }), turnstile: opt(str({ max: 4000 })) }), 'public'),
  'apply.link': send('POST', '/owner/apply/link', obj({ email: str({ max: 200 }) })),
  // the owner landing pages (/list-your-car/[slug], REQ-701) as page blocks
  'apply.landing': get('/owner/landing/:slug', 'public'),
  // a photo of a VIN read on the server (the site's /api/vin/read, server/vin/read-photo.ts): every VIN field's scanner
  'vin.read': send('POST', '/vin/read', obj({ image: str({ max: 1_400_000, trim: false, what: 'The photo' }) }), 'public')
} as const satisfies RouteTable;
