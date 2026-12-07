import 'server-only';
import { OWNER_DOCS } from '@/features/mobile-api/routes/owner-docs';
import type { AreaHandlers } from '../routes';

// Handlers for the routes in src/features/mobile-api/routes/owner-docs.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what.
export const OWNER_DOCS_H: AreaHandlers<keyof typeof OWNER_DOCS> = {
};
