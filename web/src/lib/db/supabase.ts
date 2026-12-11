import 'server-only';
import { required } from '@/lib/env';
import { ANON_DEADLINE_MS, Lane, neverReached, postgrestRpc, RpcError, withBuildRetry } from './postgrest';
import { DbError, type Backend } from './repo';

// Supabase backend: one POST to PostgREST per call (postgrest.ts), the request supabase-js's rpc() makes,
// without building a supabase-js client (auth, realtime, storage and functions clients) for every call as
// the signed-in user: that construction was a measurable part of the Worker's CPU time per portal page
// (Cloudflare's Workers Free plan allows 10 ms; docs/audit/2026-10-13-launch-audit.md). The service role key
// never leaves the server (this module is server-only).
let downLogged = 0;
function staffDown(e: TypeError) {
  if (Date.now() - downLogged < 60_000) return;
  downLogged = Date.now();
  console.error(`[db] the staff pool (DB_STAFF_REST_URL) did not answer: ${e.message}; using the public API`);
}

// REQ-847: the public pages' and sitemaps' calls share DB_PUBLIC_LANE turns (6 by default; postgrest.ts Lane), so a crawl
// can never use every core of the database; staff, Admin, sign-in and the jobs (the staff pool) never wait here
const publicLane = new Lane(Math.max(1, Number(process.env.DB_PUBLIC_LANE) || 6), 10_000);

export function supabaseBackend(): Backend {
  return {
    async call(fn, args, o) {
      try {
        const building = process.env.NEXT_PHASE === 'phase-production-build';
        // 0106: a visitor's anonymous read (the public pages) has one deadline for the call and its quick retries, so
        // a busy database fails the page within about 3 s (postgrest.ts ANON_DEADLINE_MS); never during the build
        const signal = o.role === 'anon' && !o.accessToken && !building ? AbortSignal.timeout(o.deadlineMs ?? ANON_DEADLINE_MS) : undefined;
        // pre-rendering during `next build` tries a slow database again (postgrest.ts, withBuildRetry)
        const t = { url: required('NEXT_PUBLIC_SUPABASE_URL'), anonKey: required('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
          serviceKey: o.role === 'service_role' ? required('SUPABASE_SERVICE_ROLE_KEY') : undefined };
        // REQ-561: the staff pool when the server has one (infra/vps/web/docker-compose.yml rest-staff); when it cannot be
        // reached (not started, restarting) the call goes to the public API as before, so it never makes things worse
        const staff = o.pool === 'staff' && !building ? process.env.DB_STAFF_REST_URL : undefined;
        if (staff) {
          try { return await withBuildRetry(() => postgrestRpc(fetch, { ...t, url: staff, direct: true }, fn, args, o, signal), { building }); }
          catch (e) { if (!neverReached(e) || signal?.aborted) throw e; staffDown(e as TypeError); }
        }
        const send = () => withBuildRetry(() => postgrestRpc(fetch, t, fn, args, o, signal), { building });
        return await (o.pool === 'public' && !building ? publicLane.run(fn, send, signal) : send());
      } catch (e) {
        if (e instanceof RpcError) throw new DbError(e.message, e.code, e.hint);
        throw e;
      }
    }
  };
}
