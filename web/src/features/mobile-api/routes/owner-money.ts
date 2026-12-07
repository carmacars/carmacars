// Mobile API routes for owner money: statements, invoices, payouts, banking, rewards (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from '../shape.ts';
import { bare, get, send, type RouteTable } from '../route-def.ts';

export const OWNER_MONEY = {
} as const satisfies RouteTable;
