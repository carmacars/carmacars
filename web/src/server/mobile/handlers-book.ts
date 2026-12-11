import 'server-only';
import type { BOOK_ROUTES } from '@/features/mobile-api/routes-book';
import type { Handler } from './routes';

// REQ-844 slice 1: handlers for cars list, car page, request flow (routes in src/features/mobile-api/routes-book.ts). Each is a thin call to what
// the website already runs for the same page: a server action, a read of src/server, or an existing route.
export const BOOK_HANDLERS: { [I in keyof typeof BOOK_ROUTES]: Handler<I> } = {
};
