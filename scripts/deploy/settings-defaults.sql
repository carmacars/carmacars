-- REQ-1059 (Dec 23): run by the deploy before its first migration (supabase.sh migrate), on the live database, until none is left.
-- The database API reads every column default when it reloads its table list, and Postgres names all of a table's columns to
-- write out each default. program_settings has over 1,000 columns with defaults: 4.6 s of a 4.8 s read, at every deploy, while
-- the page reads wait (Dec 23 21:46 UTC: pages gave up "the database is busy").
-- Nothing live uses these defaults: a new settings row copies the row before it (app.admin_save), and a column a migration
-- adds has its value in every row at once. The migrations and the test database keep them, so a migration must not read one
-- back or insert a row by a few columns (scripts/check-migrations.mjs). id and created_at keep theirs. 100 columns at a time:
-- each step holds the table for about 0.1 s. The API needs no reload for a dropped default, so its "reload" event trigger does
-- not fire for these steps (session_replication_role, this transaction only).
do $$
declare v text;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('session_replication_role', 'replica', true);
  select string_agg(format('alter column %I drop default', x.attname), ', ') into v
    from (select a.attname from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
           where d.adrelid = 'public.program_settings'::regclass and a.attgenerated = '' and a.attidentity = ''
             and a.attname not in ('id', 'created_at') order by a.attnum limit 100) x;
  if v is not null then execute 'alter table public.program_settings ' || v; end if;
end $$;
