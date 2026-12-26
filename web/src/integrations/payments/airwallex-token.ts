// REQ-741: what the browser's Airwallex card box needs (lib/card-js.ts), as one opaque string the card forms pass through
// unchanged in place of Stripe's client secret: the intent, its client secret (60 minutes), the currency, how it is
// captured and whether the card is saved for later charges. Nothing secret to the site: Airwallex.js needs exactly this.
// Pure, shared by the server (airwallex.ts) and the browser.

/** Airwallex's own script: the only script of another company that a payment form loads (card-js.ts; the daily check reads it too, REQ-1408). */
export const AIRWALLEX_JS = 'https://static.airwallex.com/components/sdk/v1/index.js';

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

/** REQ-1309, Dec 25: whether the person has the card form in front of them. Airwallex's ready event can come late or not at all while the
 *  form works (two renters paid after "did not open"), so typing in a frame tall enough to hold the card fields counts too. */
export const dropInShown = (s: { event: boolean; frameHeight: number; typing: boolean }): boolean => s.event || (s.typing && s.frameHeight >= 120);
