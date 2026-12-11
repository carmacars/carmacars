import 'server-only';
import type { ACCOUNT_ROUTES } from '@/features/mobile-api/routes-account';
import type { Handler } from './routes';

// REQ-844 slice 1: handlers for the renter's account pages and link pages (routes in src/features/mobile-api/routes-account.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const ACCOUNT_HANDLERS: { [I in keyof typeof ACCOUNT_ROUTES]: Handler<I> } = {
};
