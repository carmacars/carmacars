import { createContext, useContext, type MutableRefObject } from 'react';
import type { StoredRequest } from '../book/draft';

// REQ-1306: inside the customer tablet the app's own Cars list and request form ask this what a tap does, so neither leaves
// the tablet's screen. Null everywhere else: they work as always.
export interface KioskValue {
  token: string;
  /** a car chosen in the list, with the dates chosen there */
  pick(slug: string, dates: { from?: string; to?: string; tf?: string; tt?: string }): void;
  /** a policy page, over the form */
  read(path: string): void;
  sent(r: { number: string; first: string }): void;
  /** something is on its way or waits for the connection: the quiet time does not clear it */
  hold(on: boolean): void;
  touch(): void;
  /** clear this customer and go back to the welcome screen */
  again(): void;
  /** this customer's answers, in memory only: never on the device's storage */
  answers: MutableRefObject<(StoredRequest & { token?: string | null; draftId?: string | null }) | null>;
}
export const KioskCtx = createContext<KioskValue | null>(null);
export const useKiosk = () => useContext(KioskCtx);
