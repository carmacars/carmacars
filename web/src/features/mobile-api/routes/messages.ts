// Mobile API routes for Messages (REQ-982, REQ-983; migration 6490): the same reads and actions as the website's
// /api/messages, for the app's Messages screen (staff, renter, owner). Spread into ROUTES in ../contract.ts.
import { bag, obj, oneOf, opt, str } from '../shape.ts';
import { photo, send, type RouteTable } from '../route-def.ts';

const side = oneOf('staff', 'renter', 'owner');
const NAME = /^[a-z_]{2,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MESSAGES = {
  'msg.read': send('POST', '/messages/read', obj({ side, what: str({ re: NAME, what: 'the read' }), p: opt(bag({ maxBytes: 4000 })) })),
  'msg.do': send('POST', '/messages/do', obj({ side, action: str({ re: NAME, what: 'the step' }), p: opt(bag({ maxBytes: 20_000 })) })),
  // a photo, PDF or voice note (a form: side, key, file), checked and stored by the website's own upload route
  'msg.upload': photo('/messages/file'),
  // REQ-1190: a spoken clip (form field audio) turned into words for any long text box in the app; the clip is not kept
  'msg.voice': photo('/messages/voice'),
  // a file of a conversation: a link valid for 5 minutes, after the conversation's own check
  'msg.fileUrl': send('POST', '/messages/file-url', obj({ side, key: str({ max: 60 }), id: str({ re: UUID, what: 'the file' }) }))
} as const satisfies RouteTable;
