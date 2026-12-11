// Mobile API routes for owner account, profile, alerts, guide, review (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, bool, obj, oneOf, opt, str } from '../shape.ts';
import { bare, get, send, type RouteTable } from '../route-def.ts';

export const OWNER_ACCOUNT = {
  // Account (/owner/account, /owner/profile, /owner/notifications): what its Profile and Notifications tabs show
  'owner.account': get('/owner/account'),
  'owner.profileSave': send('PUT', '/owner/account/profile', obj({ email: str({ max: 200 }), phone: str({ max: 40 }), address_line1: str({ max: 200 }), address_line2: opt(str({ max: 200 })),
    city: str({ max: 120 }), province: str({ max: 60 }), postal_code: str({ max: 20 }), hst_number: opt(str({ max: 40 })) })),
  'owner.displayName': send('PUT', '/owner/account/display-name', obj({ display_name: str({ max: 80 }) })),
  'owner.nameChange': send('POST', '/owner/account/name-change', obj({ requested_name: str({ max: 200 }), reason: opt(str({ max: 500 })) })),
  'owner.channel': send('PUT', '/owner/account/channel', obj({ channel: oneOf('email', 'text', 'both') })),
  'owner.signIn': send('POST', '/owner/account/sign-in', obj({ action: oneOf('code', 'verify', 'contact', 'method', 'email', 'change_email'),
    phone: opt(str({ max: 40 })), code: opt(str({ max: 12 })), method: opt(oneOf('phone', 'email')), email: opt(str({ max: 200 })) })),
  'owner.marketing': send('PUT', '/owner/account/marketing', obj({ on: bool })),
  // the owner guide and its stored PDF
  'owner.guide': get('/owner/guide'),
  'owner.guidePdf': bare('POST', '/owner/guide/pdf'),
  // Review your details (before signing)
  'owner.review': get('/owner/review'),
  'owner.reviewSave': send('PUT', '/owner/review', obj({ owner: opt(bag({ maxBytes: 4000 })), cars: opt(arr(bag({ maxBytes: 4000 }), { max: 50 })) }))
} as const satisfies RouteTable;
