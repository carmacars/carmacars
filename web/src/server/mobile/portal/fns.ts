import 'server-only';
import { FNS as common } from './fns-common';
import { FNS as todo } from './fns-todo';
import { FNS as money } from './fns-money';
import { FNS as booking } from './fns-booking';
import { FNS as trips } from './fns-trips';
import { FNS as cars } from './fns-cars';
import { FNS as leads } from './fns-leads';
import { FNS as settings } from './fns-settings';
import { FNS as marketing } from './fns-marketing';
import { FNS as owners } from './fns-owners';
import { FNS as people } from './fns-people';
import { FNS as claims } from './fns-claims';
import { FNS as ops } from './fns-ops';
import { FNS as fleet } from './fns-fleet';
import { FNS as sfield } from './fns-sfield';
import { FNS as sself } from './fns-sself';
import { FNS as ssales } from './fns-ssales';
import { FNS as smisc } from './fns-smisc';
import { FNS as sframe } from './fns-sframe';
import { FNS as sphone } from './fns-sphone';

// REQ-842: the portal buttons whose website handler is a server action of its own (not opsAct, adminAct, adminSaveRow,
// adminPreview or opsRead). One line per action, in the area's file: the name the app sends ("area.verb") and the call
// to the website's own action with the fields it sends. No rule and no check here: the action and the database hold them.
export type PortalFn = (p: Record<string, unknown>) => Promise<unknown>;

export const PORTAL_FNS: Record<string, PortalFn> = { ...common, ...todo, ...money, ...booking, ...trips, ...cars, ...leads, ...settings, ...marketing, ...owners, ...people, ...claims, ...ops, ...fleet, ...sfield, ...sself, ...ssales, ...smisc, ...sframe, ...sphone };
