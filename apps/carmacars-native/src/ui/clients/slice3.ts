import type { ClientComp } from './types';
import { CLIENTS as sfield } from './sfield';
import { CLIENTS as sself } from './sself';
import { CLIENTS as ssales } from './ssales';
import { CLIENTS as smisc } from './smisc';

// REQ-844 slice 3 (staff roles): native counterparts of the website client components only staff pages reach (field
// work, the staff member's own profile and onboarding, Sales and customer service tools, small shared parts).
export const SLICE3_CLIENTS: Record<string, ClientComp> = { ...sfield, ...sself, ...ssales, ...smisc };
