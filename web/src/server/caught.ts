import 'server-only';
import { rpc } from '@/lib/db/repo';
import { caughtWith } from '@/lib/caught-read';

/** `.catch(caught(path, read, fallback))`: the failure goes to the site's errors (server_error_log), the page gets the
 *  fallback (src/lib/caught-read.ts, REQ-542). */
export const caught = caughtWith((row) => rpc('server_error_log', { p: row }, { role: 'service_role', skipViewAs: true }));
