import 'server-only';
import type { PortalFn } from './fns';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
export const FNS: Record<string, PortalFn> = {};
