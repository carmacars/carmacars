import 'server-only';
import type { PortalFn } from './fns';

// REQ-844 slice 3 (sphone): named portal buttons of the app frame. One line each: the app's name, the website's action.
export const FNS: Record<string, PortalFn> = {};
