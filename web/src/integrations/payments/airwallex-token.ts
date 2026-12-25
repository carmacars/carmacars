// REQ-741: what the browser's Airwallex card box needs (lib/card-js.ts), as one opaque string the card forms pass through
// unchanged in place of Stripe's client secret: the intent, its client secret (60 minutes), the currency, how it is
// captured and whether the card is saved for later charges. Nothing secret to the site: Airwallex.js needs exactly this.
// Pure, shared by the server (airwallex.ts) and the browser.

export type CaptureMode = 'auto' | 'manual' | 'preauth';
export interface DropInToken { v: 1; env: 'prod' | 'demo'; intent: string; secret: string; currency: string; mode: CaptureMode; save: boolean; customer: string | null;
  /** how long the client secret still works when the token was made (ms): after that Airwallex shows an empty form with no error */ left?: number }

export const dropInToken = (t: Omit<DropInToken, 'v'>): string => `awx:${btoa(JSON.stringify({ v: 1, ...t }))}`;

export function readDropInToken(s: string): DropInToken | null {
  if (!s.startsWith('awx:')) return null;
  try { const t = JSON.parse(atob(s.slice(4))) as DropInToken; return t.v === 1 && t.intent && t.secret ? t : null; } catch { return null; }
}

/** REQ-1309: whether a card form opened at `at` can still be used now (its client secret is past its life otherwise). */
export const dropInLapsed = (t: Pick<DropInToken, 'left'>, at: number, now: number): boolean => t.left !== undefined && now - at >= t.left;
