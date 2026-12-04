// Faxing an insurer estimate or invoice (migration 5562, REQ-694). Real adapter: Telnyx Fax API (it fetches the PDF from a
// signed link); fake: records the fax and answers like the provider, for local work and tests. `off` (the default) sends
// nothing and says why.
export interface FaxResult { ok: boolean; id: string | null; status: 'queued' | 'sent' | 'delivered' | 'failed'; error?: string }
export interface FaxProvider {
  readonly name: 'telnyx' | 'fake' | 'off';
  /** false when nothing can be sent (no provider or no keys): the screen says what to set up. */
  readonly ready: boolean;
  send(p: { to: string; mediaUrl: string }): Promise<FaxResult>;
}
