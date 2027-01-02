-- REQ-1519, second pass: the Messages list asks "was that only a holding line?" once a conversation. Written in SQL with a
-- search_path, app.msg_stall and app.msg_closer were planned again on every such call. The same words as plpgsql keep
-- their plan for the session. Each body is taken from the live definition, so its rules do not change.
do $mig$
declare f record;
begin
  for f in select p.prosrc, p.proname from pg_proc p join pg_language l on l.oid = p.prolang
            where p.oid in ('app.msg_stall(text)'::regprocedure, 'app.msg_closer(text)'::regprocedure) and l.lanname = 'sql' loop
    execute format('create or replace function app.%I(p_body text) returns boolean language plpgsql immutable set search_path = public, app, pg_temp as %L',
      f.proname, E'begin\n  return (\n' || rtrim(f.prosrc, E' \n;') || E'\n  );\nend');
  end loop;
end $mig$;
