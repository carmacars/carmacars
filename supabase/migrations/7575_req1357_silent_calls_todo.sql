-- 7575 (REQ-1357, REQ-1083): the clean-up that closes a "Missed call" To do once staff got back to the caller counted every answered call,
-- also one picked up while nobody on our side spoke (7574): the To do closed and nobody had talked to them. And Quo's own fixed
-- "Hey! Thanks for messaging CarmaCars" text counted as a person's reply, so no automatic answer went out.
set local check_function_bodies = off;
do $do$
declare
  v_old text := '(x.direction = ''in'' and x.kind = ''call'' and x.answered_at is not null)';
  v_fn regprocedure;
  v_n integer;
  v_def text;
begin
  -- the rule sits in whichever dh_resolved_tasks a later migration renamed (7565, 7654): found by its text, never by its name
  select count(*), min(p.oid)::regprocedure into v_n, v_fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'dh\_resolved\_tasks%' and position(v_old in p.prosrc) > 0;
  if v_n <> 1 then raise exception '7575: % functions hold the missed call rule of dh_resolved_tasks, not one', v_n; end if;
  execute replace(pg_get_functiondef(v_fn), v_old, '(x.direction = ''in'' and x.kind = ''call'' and x.answered_at is not null and not app.call_nobody_spoke(x))');

  v_old := '''^\s*sorry,? we missed your call''';
  v_def := pg_get_functiondef('app.missed_call_person_since(uuid, timestamptz)'::regprocedure);
  if position(v_old in v_def) = 0 then raise exception '7575: missed_call_person_since does not read as 7574 left it'; end if;
  execute replace(v_def, v_old, '''^\s*(sorry,? we missed your call|hey!? thanks for messaging carmacars)''');
end $do$;
