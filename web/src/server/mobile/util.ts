import 'server-only';
import type { RouteId } from '@/features/mobile-api/contract';
import type { Ctx } from './routes';

// Helpers for the slice 4 handlers (areas/*.ts): the shared replies of ./reply plus the signed-in person.
export { fail, ok, SR } from './reply';
export const me = <I extends RouteId>(c: Ctx<I>) => c.user!;
