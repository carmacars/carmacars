import type { ClientComp } from './types';
import { CLIENTS as settings } from './settings';
import { CLIENTS as marketing } from './marketing';
import { CLIENTS as owners } from './owners';
import { CLIENTS as people } from './people';
import { CLIENTS as claims } from './claims';
import { CLIENTS as ops } from './ops';
import { CLIENTS as fleet } from './fleet';

// REQ-842 slice 5 (Admin rest): every native counterpart of a website client component the 151 Admin rest pages reach,
// by the website's id. The screen renderer looks a client component up here, next to SLICE2_CLIENTS.
export const SLICE5_CLIENTS: Record<string, ClientComp> = { ...settings, ...marketing, ...owners, ...people, ...claims, ...ops, ...fleet };
