import 'server-only';
import { env } from '@/lib/env';
import type { FaxProvider } from './types';
import { fakeFax } from './fake';
import { telnyxFax } from './telnyx';

export type * from './types';

/** FAX_PROVIDER=telnyx with TELNYX_API_KEY, FAX_CONNECTION_ID and FAX_FROM_NUMBER in production; fake elsewhere; off (the
 *  default, and telnyx with a missing key) sends nothing. */
export function faxProvider(): FaxProvider {
  const e = env();
  if (e.FAX_PROVIDER === 'fake') return fakeFax();
  if (e.FAX_PROVIDER === 'telnyx' && e.TELNYX_API_KEY && e.FAX_CONNECTION_ID && e.FAX_FROM_NUMBER) return telnyxFax({ apiKey: e.TELNYX_API_KEY, connectionId: e.FAX_CONNECTION_ID, from: e.FAX_FROM_NUMBER });
  return { name: 'off', ready: false, send: async () => ({ ok: false, id: null, status: 'failed', error: 'Fax is not set up yet.' }) };
}
export { faxNumber } from './number';
