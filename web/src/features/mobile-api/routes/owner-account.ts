// Mobile API routes for owner account, profile, alerts, guide, review (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, bool, obj, opt, str } from '../shape.ts';
import { bare, get, send, type RouteTable } from '../route-def.ts';

export const OWNER_ACCOUNT = {
  // Account (/owner/account, /owner/profile, /owner/notifications): what its Profile and Notifications tabs show
  'owner.account': get('/owner/account'),
  'owner.profileSave': send('PUT', '/owner/account/profile', obj({ email: str({ max: 200 }), phone: str({ max: 40 }), address_line1: str({ max: 200 }), address_line2: opt(str({ max: 200 })),
    city: str({ max: 120 }), province: str({ max: 60 }), postal_code: str({ max: 20 }), hst_number: opt(str({ max: 40 })),
    // REQ-1456: a detail still missing on file
    licence_number: opt(str({ max: 40 })), date_of_birth: opt(str({ max: 10 })), corporation_name: opt(str({ max: 200 })), corporation_number: opt(str({ max: 40 })),
    signing_officer_name: opt(str({ max: 200 })), signing_officer_title: opt(str({ max: 100 })) })),
  'owner.marketing': send('PUT', '/owner/account/marketing', obj({ on: bool })),
  // the owner guide and its stored PDF
  'owner.guide': get('/owner/guide'),
  'owner.guidePdf': bare('POST', '/owner/guide/pdf'),
  // Review your details (before signing)
  'owner.review': get('/owner/review'),
  'owner.reviewSave': send('PUT', '/owner/review', obj({ owner: opt(bag({ maxBytes: 4000 })), cars: opt(arr(bag({ maxBytes: 4000 }), { max: 50 })) }))
} as const satisfies RouteTable;
