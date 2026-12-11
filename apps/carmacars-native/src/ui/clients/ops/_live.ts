// The two small stores the Visitors page's parts share (web/src/features/live-map/contact.ts and focus.ts, which read
// localStorage and window events): "Show contact" (hidden until turned on, kept while the app is open) and "Show on the map".
import { useSyncExternalStore } from 'react';

let contact = false;
const subs = new Set<() => void>();
export const readContact = () => contact;
export function writeContact(on: boolean) { contact = on; for (const f of subs) f(); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useContact = () => useSyncExternalStore(subscribe, readContact, readContact);

export interface FocusAsk { session_id?: string | null; renter_id?: string | null; booking_number?: string | null }
const handlers = new Set<(a: FocusAsk) => boolean>();
/** The Live map's list registers here; a row of Live now or History asks it to open a lead. False when it has no such lead. */
export function onFocus(f: (a: FocusAsk) => boolean) { handlers.add(f); return () => { handlers.delete(f); }; }
export function showOnMap(a: FocusAsk): boolean { let found = false; for (const h of handlers) found = h(a) || found; return found; }
