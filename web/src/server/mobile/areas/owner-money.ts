import 'server-only';
import { OWNER_MONEY } from '@/features/mobile-api/routes/owner-money';
import type { AreaHandlers } from '../routes';

// Handlers for the routes in src/features/mobile-api/routes/owner-money.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what.
export const OWNER_MONEY_H: AreaHandlers<keyof typeof OWNER_MONEY> = {
};
