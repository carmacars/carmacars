// Mobile API routes for owner documents, forms and signing (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from '../shape.ts';
import { bare, get, send, type RouteTable } from '../route-def.ts';

export const OWNER_DOCS = {
} as const satisfies RouteTable;
