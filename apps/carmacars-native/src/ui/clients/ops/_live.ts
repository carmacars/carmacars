// The two small stores the Visitors page's parts share (web/src/features/live-map/contact.ts and focus.ts, which read
// localStorage and window events): "Show contact" (hidden until turned on, kept while the app is open) and "Show on the map".
import { useSyncExternalStore } from 'react';
import { getFlag, setFlag } from '@/native';

// Kept on the phone (the website keeps them in localStorage): the Keychain or Keystore through the app's own flag helper.
const CONTACT_FLAG = 'live-map.contact';
let contact = false;
const subs = new Set<() => void>();
void getFlag(CONTACT_FLAG).then((v) => { if (v === '1' && !contact) { contact = true; for (const f of subs) f(); } });
export const readContact = () => contact;
export function writeContact(on: boolean) { contact = on; void setFlag(CONTACT_FLAG, on ? '1' : '0'); for (const f of subs) f(); }

/** The map's layer switches (Leads, Fleet, People), kept the same way. */
const LAYERS_FLAG = 'live-map.layers';
export interface MapLayers { leads: boolean; fleet: boolean; people: boolean }
export const DEFAULT_LAYERS: MapLayers = { leads: true, fleet: true, people: true };
export async function readLayers(): Promise<MapLayers> {
  try { const raw = await getFlag(LAYERS_FLAG); return raw ? { ...DEFAULT_LAYERS, ...(JSON.parse(raw) as Partial<MapLayers>) } : DEFAULT_LAYERS; } catch { return DEFAULT_LAYERS; }
}
export const writeLayers = (l: MapLayers) => { void setFlag(LAYERS_FLAG, JSON.stringify(l)); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useContact = () => useSyncExternalStore(subscribe, readContact, readContact);

export interface FocusAsk { session_id?: string | null; renter_id?: string | null; booking_number?: string | null }
const handlers = new Set<(a: FocusAsk) => boolean>();
/** The Live map's list registers here; a row of Live now or History asks it to open a lead. False when it has no such lead. */
export function onFocus(f: (a: FocusAsk) => boolean) { handlers.add(f); return () => { handlers.delete(f); }; }
export function showOnMap(a: FocusAsk): boolean { let found = false; for (const h of handlers) found = h(a) || found; return found; }
