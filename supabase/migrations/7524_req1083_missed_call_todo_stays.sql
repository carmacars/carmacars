-- REQ-1083, REQ-1357 (Dec 25 2026): a "Missed call" To do closed itself before anybody called back. The clean-up closes it once
-- staff called or texted, and it took Quo's own fixed texts ("Sorry we missed your call! ...", "Hey! Thanks for messaging
-- CarmaCars ...") for a staff text: Quo sends them itself, so they have no row in our outbox, like a text typed in the Quo app.
-- Almost every missed call of Dec 24 was closed this way. Now those texts do not count, and the To do's of the last two days
-- that nobody answered are open again, one for each caller.
set local check_function_bodies = off;

create function app.quo_fixed_text(p_body text) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(p_body, '') ~* '^\s*(sorry,? we missed your call|hey!? thanks for messaging carmacars)'
$$;
revoke all on function app.quo_fixed_text(text) from public, anon, authenticated;
grant execute on function app.quo_fixed_text(text) to service_role;

-- the rule is found by its text: later migrations wrap app.dh_resolved_tasks() and rename the one that holds it, and some of
-- them (7654) are on the live database before this one
do $$
declare
  o constant text := '(x.outbox_id is null or o.kind = ''staff'')';
  f regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into f from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname like 'dh\_resolved\_tasks%' and position(o in p.prosrc) > 0;
  if coalesce(cardinality(f), 0) <> 1 then raise exception '7524: expected one dh_resolved_tasks with the text to change, found %', coalesce(f::text, 'none'); end if;
  execute replace(pg_get_functiondef(f[1]), o, '((x.outbox_id is null and not app.quo_fixed_text(x.body)) or o.kind = ''staff'')');
end $$;

-- open again: closed by this rule, the caller's newest one, and no person has called, texted or answered them since
create function app.missed_call_todos_reopen(p_from timestamptz) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update tasks t set status = 'open', completed_at = null, completion_note = null, due_at = now() + interval '15 minutes'
   where t.id in (select distinct on (x.related_id) x.id from tasks x
                   where x.task_type = 'phone_missed_call' and x.related_table = 'phone_threads' and x.created_at > p_from
                   order by x.related_id, x.created_at desc)
     and t.status = 'cancelled' and t.completed_by is null and t.completion_note like 'Staff already called or texted back%: closed by itself'
     and not exists (select 1 from phone_activity x left join phone_outbox o on o.id = x.outbox_id
                      where x.thread_id = t.related_id and x.created_at > t.created_at
                        and ((x.direction = 'out' and x.sms_kind is null and ((x.outbox_id is null and not app.quo_fixed_text(x.body)) or o.kind = 'staff'))
                             or (x.direction = 'in' and x.kind = 'call' and x.answered_at is not null)));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.missed_call_todos_reopen(timestamptz) from public, anon, authenticated;
grant execute on function app.missed_call_todos_reopen(timestamptz) to service_role;

select app.missed_call_todos_reopen(now() - interval '2 days');
