'use client';
import type { ReactNode } from 'react';

// REQ-1323: parts of a page that only one of the two shows (apps/carmacars-native/src/ui/clients/phone/only.tsx).
/** Drawn by the app alone: a short line or a control that the website has elsewhere on the page. */
export const PhoneOnly: (p: { children?: ReactNode }) => ReactNode = () => null;
/** Drawn by the website alone: the app says it in another part of the same screen. */
export function PhoneHide({ children }: { children?: ReactNode }) { return <>{children}</>; }
/** The cards of a long page: the app shows each as one row with its icon and name, which opens in place. `first`: the
 *  first card is the page's job and stays open. The website shows its cards unchanged. */
export function PhoneFolds({ children }: { first?: boolean; children?: ReactNode }) { return <>{children}</>; }
