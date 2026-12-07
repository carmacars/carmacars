import type { ClientComp } from '../types';

// REQ-842 slice 2: the native counterparts of the website's client components in this area, by the website's id
// (module#Export, the id the screen route sends). Filled by the area's builder.
export const CLIENTS: Record<string, ClientComp> = {};
