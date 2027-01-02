-- 8024 (REQ-1555 with REQ-1559, the owner, Jan 1 2027: "the agents should just be contacting me or Jamal through either WhatsApp or through the app"):
-- a question of an agent (8011) reaches WhatsApp as well, and the answer given there is the answer.
--   1. App first: it goes to WhatsApp only when it is still open and was not opened in the app after 5 minutes (urgent) or 10. Nobody is written to
--      in their quiet hours, except when it is urgent. Never a text: the app and WhatsApp are the two ways the owner named.
--   2. Each answer has a number, and no two questions on one phone have the same numbers, so "5" is always one answer to one question. Own words
--      have a number too. A message without such a number is never taken as an answer.
--   3. Only the person the question was sent to can answer, from that number, and 8011 checks their right again. Money out has no numbers: a link.
--   4. It replaces the message "AG-... needs a person" of the same item.
-- It goes by the phone linked to the server (agent_wa_outbox), which asks for its messages by itself. This migration sends nothing.
set local check_function_bodies = off;

create table agent_question_whatsapp (
  question_id uuid not null references agent_questions (id) on delete cascade,
  phone text not null check (phone ~ '^\+[0-9]{10,15}$'),
  user_id uuid references users (id),      -- null: an owner's number that is nobody's sign-in: they get the link, not the numbers
  first_no integer,                         -- the number of the first answer; null: nothing to answer here
  slots integer not null default 0,         -- how many numbers it has, own words included
  created_at timestamptz not null default now(),
  primary key (question_id, phone)
);
comment on table agent_question_whatsapp is 'REQ-1555: which question went to which WhatsApp number, and which numbers answer it';
create index agent_question_whatsapp_phone on agent_question_whatsapp (phone, created_at desc);
create index agent_question_whatsapp_user on agent_question_whatsapp (user_id) where user_id is not null;
alter table agent_question_whatsapp enable row level security;
revoke all on agent_question_whatsapp from public, anon, authenticated;
create policy admin_all on agent_question_whatsapp for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_agent_question_whatsapp after insert or update or delete on agent_question_whatsapp for each row execute function app.audit_row('redact');

-- writes the questions that are due; called when the linked phone asks for its messages
create function app.agent_questions_to_whatsapp(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_rule text; v_from timestamptz; v_first integer; v_slots integer; v_head text; v_tail text; n integer := 0;
begin
  for r in
    select q.*, a.name as agent_name, a.label as agent_label, p.phone, p.uid
      from agent_questions q join agent_roles a on a.role = q.agent_role
      cross join lateral (select distinct on (d.phone) d.phone, d.uid from (
        select k.phone, (select u.id from users u where app.phone_e164(u.phone) = k.phone and app.user_is_admin(u.id)
                            and not exists (select 1 from agent_roles x where x.user_id = u.id) order by u.created_at limit 1) as uid
          from agent_wa_contacts k where k.active and (q.audience = 'admin' or q.passed_up_at is not null)
        union
        select app.phone_e164(u.phone), u.id from users u where q.audience = 'field' and u.id = q.field_user and u.status = 'active' and app.phone_e164(u.phone) is not null
      ) d order by d.phone, d.uid nulls last) p
     where q.status = 'open' and greatest(q.asked_at, q.passed_up_at) > p_now - interval '1 day' and not app.booking_is_test(q.booking_id)
       and not exists (select 1 from agent_question_whatsapp w where w.question_id = q.id and w.phone = p.phone)
     order by q.urgent desc, q.asked_at
  loop
   begin   -- one that fails never holds up the others
    v_rule := case when r.audience = 'field' and r.uid = r.field_user then 'agent_question_field' else 'agent_question' end;
    v_from := case when v_rule = 'agent_question' then greatest(r.asked_at, r.passed_up_at) else r.asked_at end;
    if r.uid is not null then
      if app.staff_text_device(r.uid, v_rule) and p_now < v_from + app.staff_text_wait(v_rule, r.urgent) then continue; end if;
      if exists (select 1 from notifications x where x.entity = 'agent_questions' and x.entity_id = r.id and x.user_id = r.uid and x.read_at is not null) then continue; end if;
    end if;
    if not r.urgent and app.alert_quiet_end(r.uid, p_now) > p_now then continue; end if;
    v_first := null; v_slots := 0;
    if r.uid is not null and r.money_task_id is null then
      v_slots := jsonb_array_length(r.options) + r.allow_text::integer;
      -- the lowest numbers that no question of the last day, and none still open, has on this phone; used before: the longest ago. None: the link.
      select c into v_first from generate_series(1, 100 - v_slots) c
        left join lateral (select max(w.created_at) as at, bool_or(q.status = 'open' or w.created_at > p_now - interval '1 day') as busy from agent_question_whatsapp w join agent_questions q on q.id = w.question_id
                            where w.phone = r.phone and w.first_no < c + v_slots and w.first_no + w.slots > c) u on true
       where not coalesce(u.busy, false) order by case when u.at > p_now - interval '7 days' then u.at end nulls first, c limit 1;
    end if;
    v_head := concat_ws(E'\n', format('%s%s asks: %s', case when r.urgent then 'Urgent. ' end, coalesce(r.agent_name || ' (' || r.agent_label || ')', r.agent_label), r.title), r.who);
    v_tail := concat_ws(E'\n', 'Advice: ' || r.advice,
      case when v_first is not null then (select string_agg(format('%s. %s%s', v_first + o.n - 1, o.v ->> 'label', coalesce(' (' || (o.v ->> 'note') || ')', '')), E'\n' order by o.n) from jsonb_array_elements(r.options) with ordinality o(v, n)) end,
      case when v_first is not null and r.allow_text then format('%s. Something else: send %s: and your words', v_first + v_slots - 1, v_first + v_slots - 1) end,
      case when v_first is not null then 'Answer with the number.' else 'Answer it here:' end,
      'https://carmacars.ca' || coalesce(app.alert_target(r.uid, v_rule = 'agent_question', v_rule <> 'agent_question', 'agent_questions', r.id), '/admin/agents'));
    insert into agent_question_whatsapp (question_id, phone, user_id, first_no, slots, created_at) values (r.id, r.phone, r.uid, v_first, v_slots, p_now);
    -- what it found is cut before an answer is
    perform app.agent_wa_put(r.phone, concat_ws(E'\n', v_head, nullif(left(r.body, greatest(0, 1480 - length(v_head) - length(v_tail))), ''), v_tail), 'q:' || r.id || ':' || r.phone, r.escalation_id);
    n := n + 1;
   exception when others then raise warning 'question % to WhatsApp: %', r.id, sqlerrm;
   end;
  end loop;
  return n;
end $$;

-- the phone asks for its messages: what nobody needs any more goes first, then what is due
create function app.agent_questions_wa_turn(p_now timestamptz) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update agent_wa_outbox o set failed_at = p_now, last_error = 'the question is answered or not needed' from agent_question_whatsapp w join agent_questions q on q.id = w.question_id
   where o.ref = 'q:' || w.question_id || ':' || w.phone and o.sent_at is null and o.failed_at is null and q.status <> 'open';
  update agent_wa_outbox o set failed_at = p_now, last_error = 'its question goes instead' from agent_escalations e
   where o.ref like 'hb:%' and o.sent_at is null and o.failed_at is null and e.id = o.escalation_id and e.question_id is not null;
  perform app.agent_questions_to_whatsapp(p_now);
exception when others then raise warning 'agent_questions_wa_turn: %', sqlerrm;   -- the agents' other messages still go
end $$;

do $$
declare d text := pg_get_functiondef('app.agent_wa_pending(timestamptz)'::regprocedure); o text := '  perform app.agent_wa_digest(p_now);';
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '8024: agent_wa_pending changed'; end if;
  execute replace(d, o, o || E'\n  perform app.agent_questions_wa_turn(p_now);   -- 8024');
end $$;

-- a WhatsApp message that may be the answer. {handled: false}: it is not, and goes on as any other message of theirs.
create function app.agent_question_reply(p_phone text, p_text text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_phone text := app.phone_e164(p_phone);
  v_text text := btrim(translate(coalesce(p_text, ''), chr(65039) || chr(8419), ''));   -- the number emoji
  m text[]; v_no integer; v_rest text; w agent_question_whatsapp; q agent_questions; v_name text; v_key text; v_free integer; r jsonb;
  v_no_answer constant jsonb := '{"handled": false, "reply": null}';
begin
  if v_phone is null or v_text = '' or not exists (select 1 from agent_question_whatsapp x where x.phone = v_phone and x.first_no is not null) then return v_no_answer; end if;
  m := regexp_match(v_text, '^[\s(#*"]*([0-9]{1,2})(?:\s*([.,:;)])(?!\s*[0-9])\s*|\s+|$)(.*)$');   -- "1-2 days", "4-door" and "10:30 works" are sentences
  if m is null then m := regexp_match(v_text, '^([0-9]{1,2})\s*(,|&|\+)\s*([0-9]{1,2})$'); end if;   -- "1, 2": told to send one
  if m is null then
    -- a plain yes or no, while a question waits for its number
    if v_text !~* '^\W*(yes|yeah|yep|no|nope|ok|okay|sure|go ahead|do it)( please)?\W*$' then return v_no_answer; end if;
    select x.* into w from agent_question_whatsapp x join agent_questions y on y.id = x.question_id
     where x.phone = v_phone and x.first_no is not null and y.status = 'open' and x.created_at > now() - interval '12 hours' order by x.created_at desc limit 1;
    if w.question_id is null then return v_no_answer; end if;
    select * into q from agent_questions where id = w.question_id;
    return jsonb_build_object('handled', true, 'reply', format('Nothing is decided yet. For "%s", send the number of the answer: %s to %s.', q.title, w.first_no, w.first_no + w.slots - 1));
  end if;
  v_no := m[1]::integer; v_rest := case when m[3] ~ '[[:alnum:]]' then btrim(m[3]) else '' end;
  select x.* into w from agent_question_whatsapp x where x.phone = v_phone and v_no between x.first_no and x.first_no + x.slots - 1 and x.created_at > now() - interval '7 days' order by x.created_at desc limit 1;
  -- the person it was sent to, and the number is still theirs
  if w.question_id is null or not exists (select 1 from users u where u.id = w.user_id and u.status = 'active' and app.phone_e164(u.phone) = v_phone) then return v_no_answer; end if;
  select * into q from agent_questions where id = w.question_id;
  select coalesce(name, label) into v_name from agent_roles where role = q.agent_role;
  v_free := case when q.allow_text then w.first_no + w.slots - 1 end;
  if q.status <> 'open' and v_rest <> '' and m[2] is distinct from ':' then return v_no_answer; end if;   -- a sentence, and nothing waits
  if q.status = 'ended' then return jsonb_build_object('handled', true, 'reply', format('"%s" needs no answer any more: %s.', q.title, lower(coalesce(q.ended_why, 'it is closed')))); end if;
  if q.status = 'open' then
    if v_rest ~ '^[^[:alnum:]]*[0-9]{1,2}[^[:alnum:]]*$' then
      return jsonb_build_object('handled', true, 'reply', 'One number in each message, please. Nothing is decided yet.');
    end if;
    if v_no = v_free and length(v_rest) < 2 then
      return jsonb_build_object('handled', true, 'reply', format('Send %s: and your answer in the same message.', v_no));
    end if;
    -- an answer is the number alone. Words count only after "4:", where 4 is "Something else": "2 cars need a wash" and "1, maybe, let me call first" decide nothing
    if v_rest <> '' and not (v_no is not distinct from v_free and m[2] is not distinct from ':') then
      return jsonb_build_object('handled', true, 'reply', concat(format('Nothing is decided yet. For "%s", send only the number', q.title), case when v_free is not null then format(', or %s: and your words', v_free) end, '. Was it something new? Send it again, starting with a word.'));
    end if;
    if v_no is distinct from v_free then v_key := q.options -> (v_no - w.first_no) ->> 'key'; end if;
  end if;
  begin
    r := app.agent_question_answer(w.user_id, q.id, v_key, nullif(v_rest, ''), 'whatsapp');
  exception when insufficient_privilege or invalid_parameter_value then
    return jsonb_build_object('handled', true, 'reply', 'That could not be answered here. Open it in the app, please.');
  end;
  return jsonb_build_object('handled', true, 'reply', case
    when (r ->> 'already')::boolean then format('"%s" was answered already, by %s: %s', q.title, r ->> 'answered_by', r ->> 'answer_text')
    when v_key = 'own' then format('It is yours: "%s" is in your To do list.', q.title)
    else format('%s has your answer to "%s": %s', v_name, q.title, r ->> 'answer_text') end);
end $$;
create function public.server_agent_question_reply(p_phone text, p_text text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_question_reply(p_phone, p_text) $$;

revoke all on function app.agent_questions_to_whatsapp(timestamptz), app.agent_questions_wa_turn(timestamptz), app.agent_question_reply(text, text), public.server_agent_question_reply(text, text) from public, anon, authenticated;
grant execute on function app.agent_questions_to_whatsapp(timestamptz), app.agent_questions_wa_turn(timestamptz), app.agent_question_reply(text, text), public.server_agent_question_reply(text, text) to service_role;
