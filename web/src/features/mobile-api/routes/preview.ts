// REQ-1003: the Admin's quick switcher in the app (More > Preview as). Spread into ROUTES in ../contract.ts; the handler
// is src/server/mobile/areas/preview.ts. The answer's token goes back on every call as the X-CC-View-As header: the
// door (web/src/app/api/m/v1/[...path]/route.ts) then answers as the demo account, read only.
import { obj, oneOf } from '../shape.ts';
import { send } from '../route-def.ts';

export const PREVIEW_KEYS = ['renter', 'sales', 'cs', 'finance', 'fleet', 'field', 'owner', 'investor'] as const;
export const VIEW_AS_HEADER = 'x-cc-view-as';

export const PREVIEW = {
  'admin.preview': send('POST', '/admin/preview', obj({ demo: oneOf(...PREVIEW_KEYS) }))
};
export interface PreviewStart { token: string; label: string; name: string; home: string }
export interface PreviewResponses { 'admin.preview': PreviewStart }
