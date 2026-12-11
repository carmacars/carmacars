import 'server-only';
import type { RENTER_ROUTES } from '@/features/mobile-api/routes-renter';
import type { Handler } from './routes';

// REQ-844 slice 1: handlers for the renter's booking pages (routes in src/features/mobile-api/routes-renter.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const RENTER_HANDLERS: { [I in keyof typeof RENTER_ROUTES]: Handler<I> } = {
};
