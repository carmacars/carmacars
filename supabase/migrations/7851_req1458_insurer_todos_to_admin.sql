-- 7851 (REQ-1458, owner Dec 26 2026: he and his partner make the insurance calls): a To do that needs a call to an insurer is on the Admin
-- list, not on customer service's: dates to settle, an end date reached, days that ran out, a renter who asks for an insurance rental, and a
-- missed call from an insurer's number (app.insurer_number, 7840). A bounced insurer email was meant for
-- the Admin list, but its rule sent it to customer service.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7851: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

update task_rules set queue = 'admin', admin_only = 'an Admin makes the calls to insurers'
 where task_type in ('insurer_provisional', 'insurer_end_reached', 'insurer_days_over', 'insurer_replacement_request', 'insurer_email_bounced');

-- every missed-call To do is made for customer service: this one is an Admin's
select pg_temp.patch_fn('app.task_route_admin()'::regprocedure,
  $q$begin
  if coalesce(new.dedupe_key$q$,
  $q$begin
  if new.task_type = 'phone_missed_call' and new.related_table = 'phone_threads' and app.convo_insurer('p:' || new.related_id) then   -- 7851
    new.queue := 'admin'; return new;
  end if;
  if coalesce(new.dedupe_key$q$);
-- and is not given to the person on duty there
select pg_temp.patch_fn('app.phone_missed(uuid)'::regprocedure,
  $q$where id = v_task and assigned_to is null;$q$, $q$where id = v_task and assigned_to is null and queue = v_queue;$q$);

-- the ones open now, with what an agent handed back about an insurer's calls
update tasks t set queue = 'admin', updated_at = now(),
       assigned_to = case when app.user_is_admin(t.assigned_to) then t.assigned_to end,
       status = case when t.status = 'in_progress' and not coalesce(app.user_is_admin(t.assigned_to), false) then 'open' else t.status end
 where t.status in ('open', 'in_progress', 'waiting') and t.queue = 'cs'
   and (t.task_type in ('insurer_provisional', 'insurer_end_reached', 'insurer_days_over', 'insurer_replacement_request', 'insurer_email_bounced')
     or (t.task_type = 'phone_missed_call' and t.related_table = 'phone_threads' and app.convo_insurer('p:' || t.related_id))
     or (t.task_type = 'agent_handback' and t.related_table = 'agent_escalations'
         and exists (select 1 from agent_escalations e where e.id = t.related_id and e.source = 'inbox' and e.source_ref like 'p:%' and app.convo_insurer(split_part(e.source_ref, '@', 1)))));
