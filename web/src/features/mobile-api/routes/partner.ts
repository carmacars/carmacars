// Mobile API routes of the partner desk and the partner invite link (REQ-989, 6433). Spread into ROUTES in ../contract.ts.
// The same server actions as the website's /owner/partner and /partner-invite/[token]; the database checks the partner.
import { bag, obj, opt, str } from '../shape.ts';
import { get, photo, send, type RouteTable } from '../route-def.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DOLLARS = { max: 12 };

export const PARTNER = {
  'owner.partnerDesk': get('/owner/partner'),
  'owner.partnerCarAdd': send('POST', '/owner/partner/cars', obj({ plate: opt(str({ max: 12 })), vin: opt(str({ max: 17 })), year: str({ min: 4, max: 4, what: 'the year' }), make: str({ min: 1, max: 40, what: 'the make' }),
    model: str({ min: 1, max: 60, what: 'the model' }), colour: opt(str({ max: 30 })), daily: str({ min: 1, ...DOLLARS, what: 'your price a day' }), three_day: opt(str(DOLLARS)), weekly: opt(str(DOLLARS)), note: opt(str({ max: 500 })) })),
  // a form with the CSV file (field file), as the website's form sends it
  'owner.partnerCarsCsv': photo('/owner/partner/cars/csv'),
  'owner.partnerPrice': send('POST', '/owner/partner/price', obj({ vehicle_id: str({ re: UUID, what: 'the car' }), daily: str({ min: 1, ...DOLLARS, what: 'your price a day' }), three_day: opt(str(DOLLARS)), weekly: opt(str(DOLLARS)), note: opt(str({ max: 500 })) })),
  'owner.partnerPriceWithdraw': send('POST', '/owner/partner/price/withdraw', obj({ id: str({ re: UUID, what: 'the request' }) })),
  'owner.partnerBlock': send('POST', '/owner/partner/blocks', obj({ vehicle_id: str({ re: UUID, what: 'the car' }), starts_on: str({ re: DAY, what: 'the first day' }), ends_on: str({ re: DAY, what: 'the last day' }), note: opt(str({ max: 300 })) })),
  'owner.partnerUnblock': send('POST', '/owner/partner/blocks/remove', obj({ id: str({ re: UUID, what: 'the block' }) })),
  // a form with the policy's fields and its certificate (field certificate), as the website's form sends it
  'owner.partnerPolicy': photo('/owner/partner/policy'),
  // how the partner keeps track of availability, its rental agreement files and its VIN list (REQ-1236)
  'owner.partnerAvailability': send('POST', '/owner/partner/availability', obj({ method: str({ min: 1, max: 30, what: 'how you keep track' }), detail: opt(str({ max: 500 })) })),
  'owner.partnerAgreementFile': photo('/owner/partner/agreements'),
  'owner.partnerVinList': photo('/owner/partner/vins'),
  'owner.partnerFileRemove': send('POST', '/owner/partner/files/remove', obj({ id: str({ re: UUID, what: 'the file' }) })),
  'owner.partnerSign': send('POST', '/owner/partner/sign', obj({ id: str({ re: UUID, what: 'the agreement' }), sha: str({ re: SHA, what: 'the agreement' }), title: str({ min: 1, max: 200 }), input: bag({ maxBytes: 4000 }) })),
  // the invite link: its 64-character token is the key, as on the site; registering passes the bot check
  'link.partnerInvite': get('/partner-invite/:token', 'public'),
  'link.partnerInviteClaim': send('POST', '/partner-invite/:token', obj({ business_name: opt(str({ max: 200 })), contact_name: str({ min: 2, max: 100, what: 'Your name' }), email: str({ min: 3, max: 200, what: 'Your email' }),
    phone: str({ min: 7, max: 30, what: 'Your phone' }), turnstile: opt(str({ max: 4000 })) }), 'public')
} as const satisfies RouteTable;
