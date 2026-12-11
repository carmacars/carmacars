// Mobile API routes for the investor portal (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, num, obj, oneOf, opt, str } from '../shape.ts';
import { get, send, type RouteTable } from '../route-def.ts';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = arr(str({ re: ID, what: 'the document' }), { max: 20 });

export const INVESTOR = {
  // the portal's pages, as the website's investor pages read them
  'investor.home': get('/investor'),
  'investor.pulse': get('/investor/pulse'),
  'investor.statements': get('/investor/statements'),
  'investor.statement': get('/investor/statements/:id'),
  'investor.files': get('/investor/files'),
  'investor.library': get('/investor/library'),
  'investor.deck': get('/investor/deck'),
  'investor.model': get('/investor/model'),
  'investor.profile': get('/investor/profile'),
  'investor.guide': get('/investor/guide'),
  'investor.updates': get('/investor/updates'),
  // the notices an investor sends (election change, bank account, transfer)
  'investor.request': send('POST', '/investor/requests', obj({ action: oneOf('election_change', 'bank_change', 'transfer_request'), p: bag({ maxBytes: 4000 }) })),
  // documents to sign: the package, one document, the signing steps (the site's signing session) and the signature
  'investor.signList': get('/investor/sign'),
  'investor.signOne': get('/investor/sign/:id'),
  'investor.esign': send('POST', '/investor/esign', obj({ ids, op: oneOf('start', 'saved', 'send_code', 'check_code', 'step', 'use_saved'), session: opt(str({ re: ID, what: 'the signing' })),
    channel: opt(oneOf('sms', 'email')), code: opt(str({ max: 12 })), step: opt(bag({ maxBytes: 700_000 })), part: opt(oneOf('initials', 'signature')) })),
  'investor.sign': send('POST', '/investor/sign', obj({ ids, session: str({ re: ID, what: 'the signing' }), drawnPath: opt(str({ max: 300 })), typedName: opt(str({ max: 120 })),
    initials: opt(str({ max: 8 })), legalAdvice: opt(oneOf('obtained', 'declined')), adviser: opt(str({ max: 120 })), secondsToSign: num({ int: true, min: 0, max: 86_400 }) })),
  // a download: a five-minute link the phone opens (a stored file's signed link, or the file made for this investor)
  'investor.fileLink': send('POST', '/investor/file-link', obj({ path: str({ min: 2, max: 200, what: 'the file' }) })),
  'investor.file': get('/investor/file', 'public')
} as const satisfies RouteTable;
