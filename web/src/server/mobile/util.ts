import 'server-only';
import type { RouteId } from '@/features/mobile-api/contract';
import type { Ctx } from './routes';

// Small helpers shared by the mobile API's handlers (routes.ts and areas/*.ts).
export const SR = { role: 'service_role' as const };
export const ok = <T>(data: T) => ({ ok: true as const, data });
export const fail = (code: string, message: string, status?: number) => ({ ok: false as const, code, message, ...(status ? { status } : {}) });
export const me = <I extends RouteId>(c: Ctx<I>) => c.user!;
