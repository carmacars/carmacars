// Mobile API routes for owner documents, forms and signing (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, num, obj, oneOf, opt, str } from '../shape.ts';
import { get, send, type RouteTable } from '../route-def.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/i;
/** The documents a signing session covers (the website's EsignDoc); the database checks each one. */
const esignDoc = obj({ kind: oneOf('packet', 'request', 'schedule_change', 'govform', 'partner_booking'), ref: str({ min: 1, max: 80 }), sha: str({ re: SHA, what: 'the document' }), title: str({ min: 1, max: 160 }) });
/** One step of the signer (the website's EsignStep). */
const ownerEsignStep = obj({
  kind: oneOf('viewed', 'document_opened', 'initial', 'initial_clear', 'consent', 'geolocation', 'signature', 'full_name'),
  title: opt(str({ max: 160 })), code: opt(str({ max: 60 })), png: opt(str({ max: 600_000, trim: false })), typed: opt(str({ max: 120 })), fullName: opt(str({ max: 120 })),
  lat: opt(num({ min: -90, max: 90 })), lng: opt(num({ min: -180, max: 180 })), accuracy: opt(num({ min: 0, max: 100_000 }))
});

export const OWNER_DOCS = {
  // the pages' reads, each the same as the website's page
  'owner.documents': get('/owner/documents'),
  'owner.docFile': get('/owner/files/:id'),
  'owner.signPage': get('/owner/sign'),
  'owner.govForms': get('/owner/sign/forms/:vehicle'),
  'owner.scheduleChange': get('/owner/sign/schedule/:id'),
  'owner.screenForm': get('/owner/documents/screen/:code'),
  'owner.formC': get('/owner/documents/form-c/:vehicle'),
  'owner.formD': get('/owner/documents/form-d'),
  'owner.official': get('/owner/documents/forms/:id/official'),
  // the blank publisher's PDF of that form (as /owner/documents/forms/[id]/template): the phone fills it, as the browser does
  'owner.officialTemplate': get('/owner/documents/forms/:id/template'),
  'owner.partnerAgreement': get('/owner/partner-agreement'),
  'owner.referralAgreement': get('/owner/referral-agreement/:id'),
  // a document made ready for signature (the website's POST /api/sign/prepare)
  'owner.prepare': send('POST', '/owner/sign/prepare', obj({ target: bag({ maxBytes: 400 }) })),
  // the signing session of the owner's documents (the website's EsignFlow, context "documents")
  'owner.esign': send('POST', '/owner/esign', obj({ op: oneOf('start', 'send_code', 'check_code', 'step'), docs: arr(esignDoc, { max: 40 }), role: oneOf('owner', 'partner'),
    session: opt(str({ re: UUID, what: 'the signing' })), channel: opt(oneOf('sms', 'email')), code: opt(str({ max: 12 })), step: opt(ownerEsignStep) })),
  // the signatures: the same server actions as the website's buttons
  'owner.signPackage': send('POST', '/owner/sign/package', obj({ spec: bag({ maxBytes: 20_000 }), input: bag({ maxBytes: 4000 }) })),
  'owner.signWitness': send('POST', '/owner/documents/witness', obj({ form: oneOf('C', 'D'), id: str({ re: UUID, what: 'the form' }), sha: str({ re: SHA, what: 'the form' }), input: bag({ maxBytes: 4000 }) })),
  'owner.signGovForms': send('POST', '/owner/sign/forms/:vehicle', obj({ forms: arr(obj({ fill: str({ re: UUID, what: 'the form' }), sha: str({ re: SHA, what: 'the form' }), title: str({ min: 1, max: 160 }) }), { max: 30 }), input: bag({ maxBytes: 4000 }) })),
  'owner.signSchedule': send('POST', '/owner/sign/schedule/:id', obj({ name: str({ min: 1, max: 160 }), sha256: str({ re: SHA, what: 'the schedule' }), esign: bag({ maxBytes: 1000 }) }))
} as const satisfies RouteTable;
