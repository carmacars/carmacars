import type { FaxProvider, FaxResult } from './types';

// Telnyx Programmable Fax: POST /v2/faxes with the connection (a Fax Application), the number it comes from, the number it
// goes to and a public link to the PDF. The answer holds the fax id and "queued"; Telnyx faxes it and retries busy lines.
export function telnyxFax(o: { apiKey: string; connectionId: string; from: string; base?: string }): FaxProvider {
  const base = (o.base ?? 'https://api.telnyx.com').replace(/\/$/, '');
  return {
    name: 'telnyx', ready: true,
    async send({ to, mediaUrl }): Promise<FaxResult> {
      try {
        const r = await fetch(`${base}/v2/faxes`, { method: 'POST', headers: { authorization: `Bearer ${o.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ connection_id: o.connectionId, from: o.from, to, media_url: mediaUrl, quality: 'high' }) });
        const j = (await r.json().catch(() => ({}))) as { data?: { id?: string; status?: string }; errors?: Array<{ title?: string; detail?: string }> };
        if (!r.ok) return { ok: false, id: null, status: 'failed', error: (j.errors?.[0]?.detail ?? j.errors?.[0]?.title ?? `Telnyx answered ${r.status}`).slice(0, 300) };
        return { ok: true, id: j.data?.id ?? null, status: 'queued' };
      } catch (e) { return { ok: false, id: null, status: 'failed', error: (e instanceof Error ? e.message : 'The fax provider could not be reached').slice(0, 300) }; }
    }
  };
}
