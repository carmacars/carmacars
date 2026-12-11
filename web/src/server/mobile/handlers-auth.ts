import 'server-only';
import type { AUTH_ROUTES } from '@/features/mobile-api/routes-auth';
import type { Handler } from './routes';

// REQ-844 slice 1: handlers for sign-up, passwords, two-step and the other entry pages (routes in src/features/mobile-api/routes-auth.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const AUTH_HANDLERS: { [I in keyof typeof AUTH_ROUTES]: Handler<I> } = {
};
