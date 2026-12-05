import type { FaxProvider, FaxResult } from './types';

/** Records each fax in memory (tests read `sentFaxes`); a number ending in 0000 fails, like a provider refusing it. */
export const sentFaxes: Array<{ to: string; mediaUrl: string }> = [];
export function fakeFax(): FaxProvider {
  return {
    name: 'fake', ready: true,
    async send(p): Promise<FaxResult> {
      if (p.to.endsWith('0000')) return { ok: false, id: null, status: 'failed', error: 'The number cannot receive faxes' };
      sentFaxes.push(p);
      return { ok: true, id: `fake-fax-${sentFaxes.length}`, status: 'queued' };
    }
  };
}
