-- REQ-1480 (the agent audit of Dec 29 2026). Two causes of customers left with no answer:
-- 1. A question the site's assistant could not answer reached an agent with no conversation: "Could not find the sms ... auto reply <id>".
-- 2. A customer's money question went to the Finance agent, which has no tool that answers anybody.
-- So the hand-over now names the conversation, and a customer's words go to customer service where they would go to Finance.

create or replace function app.agent_role_from(p_text text, p_customer boolean) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when not p_customer and app.agent_books(p_text) then 'sales'
              when p_customer and x.r = 'finance' then 'cs'
              when x.r = 'field' and (p_customer or not exists (select 1 from agent_roles a where a.role = 'field' and a.enabled and a.user_id is not null)) then 'fleet' else x.r end
    from (select app.agent_role_for(p_text) as r) x
$$;

-- the key message_thread takes, for who wrote to the assistant; null when nothing matches
create function app.agent_sender_convo(p_channel text, p_sender text, p_task uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when p_channel in ('whatsapp', 'messenger', 'instagram') then 's:' || p_task
    when p_channel = 'sms' then (select case when t.renter_id is not null then 'r:' || t.renter_id when t.owner_id is not null then 'o:' || t.owner_id
                                             when t.lead_id is not null then 'l:' || t.lead_id else 'p:' || t.id end
                                   from phone_threads t where t.number = app.phone_e164(p_sender))
    when p_channel = 'email' then coalesce(
      (select 'r:' || r.id from renters r where r.merged_into is null and app.person_email(r.email) = app.person_email(p_sender) order by r.created_at desc limit 1),
      (select 'l:' || l.id from leads l where l.merged_into is null and app.person_email(l.email) = app.person_email(p_sender) order by l.created_at desc limit 1))
  end
$$;
revoke all on function app.agent_sender_convo(text, text, uuid) from public, anon, authenticated;
grant execute on function app.agent_sender_convo(text, text, uuid) to service_role;

create or replace function app.agent_auto_reply_handoff() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_convo text;
begin
  v_convo := app.agent_sender_convo(new.channel, new.sender, new.task_id);
  perform app.agent_enqueue(app.agent_role_from(coalesce(new.question, ''), true), 'auto_reply', new.id::text,
    'A ' || new.channel || ' question needs a person',
    format('The site''s assistant could not answer a %s message (auto reply %s, reason: %s). The customer asked: %s. %s', new.channel, new.id,
           coalesce(new.reason, 'none'), coalesce(new.question, '(not kept)'),
           coalesce('Read the conversation (message_thread, convo ' || v_convo || ') and answer it.', 'Find the conversation with list_comms or list_chats, read it, and answer or hand it back.')));
  return null;
exception when others then
  raise warning 'agent queue: auto reply % not queued: %', new.id, sqlerrm;
  return null;
end $$;

-- 3. REQ-1482 (the owner, Dec 29: "It doesn't make sense to have an agent move somebody from an Escalade to a Malibu... move them to similar price
-- points or similar classes"). One definition of a comparable car. Seats are kept when the asked car has 7 or more; then the same class at 60% to
-- 150% of its daily price, or any class within 30% of it.
create function app.car_comparable(p_asked uuid, p_other uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with c as (
    select v.id, v.class::text as class, (select l.seats from vehicle_listings l where l.vehicle_id = v.id limit 1) as seats,
           (select r.daily_rate_cents from rate_cards r where r.vehicle_id = v.id and r.effective_from <= now() and (r.effective_to is null or r.effective_to > now())
             order by r.effective_from desc limit 1) as daily
      from vehicles v where v.id in (p_asked, p_other))
  select coalesce((select (coalesce(a.seats, 0) < 7 or coalesce(b.seats, 0) >= 7)
      and (a.class = b.class and b.daily between a.daily * 0.6 and a.daily * 1.5 or b.daily between a.daily * 0.7 and a.daily * 1.3)
    from c a, c b where a.id = p_asked and b.id = p_other), false)
$$;
revoke all on function app.car_comparable(uuid, uuid) from public, anon, authenticated;
grant execute on function app.car_comparable(uuid, uuid) to service_role;

-- 4. REQ-1484 (the owner, Dec 29: "make sure the agents in the future are requesting people way less"). An item that another agent can do is
-- passed on to that agent. No person is asked, and it is passed once: what comes back from the second agent is a real hand-back.
do $$
declare
  d text := pg_get_functiondef('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure);
  o text := $o$  if a ->> 'result' = 'hand_back' and e.source = 'todo' then$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7894: the hand-back step is not where it was'; end if;
  execute replace(d, o, $n$  if a ->> 'result' = 'hand_back' and a ->> 'to' in ('cs', 'sales', 'fleet') and a ->> 'to' <> e.role and e.source in ('inbox', 'chat', 'auto_reply')
     and e.title not like 'Passed on: %' then
    if app.agent_enqueue(a ->> 'to', e.source, e.source_ref, left('Passed on: ' || e.title, 200),
         left(format(E'%s\nThe %s agent passed this to you: %s', e.detail, r.label, v_out), 4000), e.asked_by, e.priority) is not null then
      update agent_escalations set status = 'done', finished_at = now(), outcome = v_out, actions = v_actions where id = e.id;
      return jsonb_build_object('ok', true, 'number', e.number, 'status', 'done', 'actions', jsonb_array_length(v_actions), 'todo', null);
    end if;
  end if;
$n$ || o);
end $$;

-- 5. REQ-1484: closing a hand-back with a note that nobody should write starts no new agent run (about 40 runs in one clear-up).
do $$
declare
  d text := pg_get_functiondef('app.agent_help_is_in()'::regprocedure);
  o text := $o$  select * into e from agent_escalations where id = new.related_id;$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7894: the help-is-in step is not where it was'; end if;
  execute replace(d, o, $n$  if new.completion_note ~* '(do not|don''t|no need to|nobody (should|needs to)|no one (should|needs to)) (write|reply|message|contact|text|answer)( back)?( to)?( (them|the customer|the renter|him|her)\y|[.,;]|$)|nothing (more )?(to (do|tell)|is needed|needed)' then return null; end if;
$n$ || o);
end $$;
