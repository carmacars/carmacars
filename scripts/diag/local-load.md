# Local staff-peak load test (REQ-561, REQ-247), no Docker

Proves the staff pool on a laptop or a cloud session before any deploy.
1. Postgres 16: initdb, start on 127.0.0.1:54400 (max_connections 200), `create database lt`.
2. `psql lt -f supabase/tests/shim/00_supabase_shim.sql`, then every `supabase/migrations/*.sql` with `-1`, then `supabase/tests/helpers.sql`, `create schema extensions`, role `authenticator` (login, granted anon, authenticated, service_role).
3. `select test.mk_user('lt_admin','admin')` gives ADMIN_ID. Seed the database too (`node web/scripts/seed.mjs`): the visitors need cars to search.
4. Two PostgREST v14.18 binaries on one JWT secret: port 3100 PGRST_DB_POOL=20 (public), port 3101 PGRST_DB_POOL=30 (staff); PGRST_DB_POOL_ACQUISITION_TIMEOUT=10, PGRST_DB_SCHEMAS=public, PGRST_DB_EXTRA_SEARCH_PATH=public,extensions.
5. Run `node scripts/diag/staff-load.mjs` with ADMIN_ID, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (HS256 keys for roles anon and service_role) and PUBLIC_REST_URL=http://127.0.0.1:3100. Add DB_STAFF_REST_URL=http://127.0.0.1:3101 for the staff-pool run.

Result Dec 4 (20 staff workers, 60 crawler workers, 60 s): shared pool, staff gate p50 500 ms, p95 2366 ms, max 6604 ms, 1316 calls. Own pool: p50 12 ms, p95 27 ms, max 203 ms, 7301 calls. Public reads were unchanged (p95 about 2.9 s).

Result Jan 2 2027 (20 staff, 60 visitors; 60 more clients flood the page reads without a pause through Caddy 2.10.2 with our Caddyfile, from a public address; a small Node proxy stood in for Kong; seo_links, seo_hub_links and site_facts made to take 1.2 s with pg_sleep, about what the live run of Dec 23 showed):

| Caddyfile | Flood | Visitors | Staff p95 |
| --- | --- | --- | --- |
| before | 1,987 answered, 13 refused by the full pool | 918 calls, 6 refused, p50 1,438 ms, p95 6,413 ms | 27 ms |
| with @rest_other | every call 403 in Caddy | 1,775 calls, 0 refused, p50 21 ms, p95 438 ms | 42 ms |

Without a flood: 1,779 visitor calls, 0 refused, p95 387 ms.
