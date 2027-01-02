-- REQ-1568 (owner Jan 2 2027: "I'm still getting a ton of alerts that are, revolving errors that you can definitely be fixing.")
--   1. Self-healing rings an Admin only for money, an outage or a spike of page errors. A page Google reports missing, a busy or
--      slow answer to a crawler, a failed job and a data check still file the bug report and the tech To do, with no alert.
--   2. A /cars/make/model page that Google reports missing is put back for inspection: the redirect fix only knows one-part paths.
--   3. A machine's text (a sign-in notice, a shop receipt) and "Respect" wait for no answer.
--   4. The two To dos that report the agents' own faults go to the tech queue.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '8057: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1
select pg_temp.patch_fn('app.heal_escalate_pre5102(uuid,text,timestamptz)'::regprocedure,
  $q$  perform app.staff_alert('self_heal_escalated',$q$,
  $q$  if i.money or not (i.source in ('gsc', 'cron', 'data_health') or i.key like 'crawler\_%') then   -- 8057
  perform app.staff_alert('self_heal_escalated',$q$);
select pg_temp.patch_fn('app.heal_escalate_pre5102(uuid,text,timestamptz)'::regprocedure,
  $q$jsonb_build_object('path_admin', '/admin/self-healing#incident-' || i.number));$q$,
  $q$jsonb_build_object('path_admin', '/admin/self-healing#incident-' || i.number));
  end if;$q$);

-- 2
select pg_temp.patch_fn('app.heal_run_action_pre5102(text,jsonb,public.heal_incidents,timestamptz)'::regprocedure,
  $q$    return jsonb_build_object('redirects', v_n, 'note', $q$,
  $q$    -- 8057: a make, model or year page is the site's own: Google is asked to look again
    update app.gsc_url_inspection g set next_ping_at = p_now
     where rtrim(lower(g.path), '/') in (select lower(rtrim(x, '/')) from jsonb_array_elements_text(coalesce(i.evidence -> 'paths', '[]'::jsonb)) x)
       and rtrim(g.path, '/') ~* '^/cars/[a-z0-9-]+(/[a-z0-9-]+){1,2}$';
    return jsonb_build_object('redirects', v_n, 'note', $q$);

-- 3
select pg_temp.patch_fn('app.sender_is_automated(text,text)'::regprocedure,
  $q$    or (btrim(coalesce(p_body, '')) <> '' and ($q$,
  $q$    or coalesce(p_body, '') ~* '^\s*(\[[a-z0-9 ]{2,20}\]\s+we noticed\M|receipt for order #)'   -- 8057
    or (btrim(coalesce(p_body, '')) <> '' and ($q$);
select pg_temp.patch_fn('app.msg_closer(text)'::regprocedure, '|appreciate it|', '|appreciate it|respect|');
select pg_temp.patch_fn('app.message_is_closing(text)'::regprocedure, $q$will do|bye|$q$, $q$will do|bye|respect|$q$);
select pg_temp.patch_fn('app.unanswered_rows(timestamptz)'::regprocedure,
  $q$and not (a.kind = 'text' and a.started_at > app.waits_from() and app.msg_closer(a.body))$q$,
  $q$and not (a.kind = 'text' and a.started_at > app.waits_from() and app.msg_closer(a.body))
                     and not (a.kind = 'text' and t.renter_id is null and app.sender_is_automated(t.number, a.body))   -- 8057$q$);

-- 4
update task_rules set queue = 'tech', admin_only = false where task_type in ('follow_ups_late', 'agent_over_person');
update tasks set queue = 'tech' where task_type in ('follow_ups_late', 'agent_over_person') and status in ('open', 'in_progress', 'waiting') and queue = 'admin';

-- 5. Owner Jan 2 2027 1:14 pm: "there's no actionable button". A question about money or safety had no answers, only a To do with
--    nothing to press. It has the answers now. An answer is a decision the agent acts on: the To do stays, and money out is
--    still only prepared for an Admin to approve.
select pg_temp.patch_fn('app.agent_question_open(public.agent_escalations,text,text,jsonb,uuid)'::regprocedure,
  $q$case when p_task is not null then '[]'::jsonb else app.agent_question_options(a -> 'options') end$q$, $q$app.agent_question_options(a -> 'options') /* 8057 */$q$);
select pg_temp.patch_fn('app.agent_question_open(public.agent_escalations,text,text,jsonb,uuid)'::regprocedure, $q$p_task is null, v_soon$q$, $q$true, v_soon$q$);
select pg_temp.patch_fn('app.agent_question_answer(uuid,uuid,text,text,text)'::regprocedure,
  $q$  if q.money_task_id is not null then raise exception 'Open the To do: this is approved there, not with an answer' using errcode = '22023'; end if;$q$, '');
update agent_questions set options = app.agent_question_options(null), allow_text = true where status = 'open' and jsonb_array_length(options) = 0;

-- 6. A job that is not confirmed is the field person's and the fleet's, not an Admin's
update staff_alert_rules set who = '{assigned,fn:fleet}' where rule = 'field_job_not_covered';
