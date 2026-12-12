// The newest migration this website was built for (migration 2843). Every response carries it (custom-worker.ts,
// header x-carmacars-schema) and /api/health returns it, so the site check in the database can tell a website that is
// older than the database (waiting for its deploy) from a broken one. schema-marker.test.ts fails until this is the
// highest migration number in ../supabase/migrations: raise it with each new migration.
<<<<<<< HEAD
export const SCHEMA_MARKER = '6692';
=======
export const SCHEMA_MARKER = '6700';
>>>>>>> c47c0c539 (REQ-1087: fix invalid format specifier in the Not opened alert so the staff alerts job runs (6700))
export const SCHEMA_HEADER = 'x-carmacars-schema';
