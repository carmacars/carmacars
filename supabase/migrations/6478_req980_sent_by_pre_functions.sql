-- 6478 (REQ-980): 6476 skipped the renamed "_preNNNN" functions, but the live chat's messages are built in
-- app.chat_messages_json_pre0370 (called by its wrappers), so the chat still showed the bare name on Dec 12. Patch every
-- function, renamed ones included, that still returns a bare sender name for a message, call or chat reply.
set local check_function_bodies = off;

do $$
declare
  f record; d text; d2 text; n int := 0;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname in ('app', 'public') and p.prokind = 'f' and p.proname <> 'sent_by_line' loop
    d := pg_get_functiondef(f.sig);
    d2 := replace(replace(replace(d,
      '(select u.full_name from users u where u.id = m.sent_by)', 'app.sent_by_line(m.sent_by)'),
      '(select u.full_name from users u where u.id = a.sent_by)', 'app.sent_by_line(a.sent_by)'),
      '''staff_name'', (select u.full_name from users u where u.id = m.staff_id)', '''staff_name'', app.sent_by_line(m.staff_id)');
    continue when d2 = d;
    execute d2; n := n + 1;
  end loop;
  if not exists (select 1 from pg_proc where proname = 'chat_messages_json_pre0370'
                  and pg_get_functiondef(oid) like '%app.sent_by_line(m.staff_id)%') then
    raise exception '6478: the chat messages function still returns a bare name';
  end if;
end $$;
