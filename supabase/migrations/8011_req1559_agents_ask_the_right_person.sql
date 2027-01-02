-- 8011 (REQ-1559, the owner, Jan 1 2027): "the agents should just be contacting me or Jamal through either WhatsApp or through the app". An agent that needs
-- a person used to leave a To do "An agent needs a person": a paragraph to work out, which rang nobody. Now it asks one short question with its advice and two to
-- four answers to tap. An Admin answers about customers, prices, money and owners; the field person only about cars, handovers and field work. The answer goes
-- straight back to that agent, which finishes the job. One question for one matter; the first answer counts.
--   Never here: money out. The To do that an Admin approves stays as it is, and the question only points to it. A safety matter keeps its urgent To do too.
--   The channel is not fixed: the app and the website call server_agent_question_answer, WhatsApp (REQ-1555) calls the same function.
-- The screens are 8012 (REQ-1560): this file never goes live without them, or nobody could answer.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8011: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table agent_questions (
  id uuid primary key default gen_random_uuid(),
  escalation_id uuid not null references agent_escalations (id) on delete cascade,
  agent_role text not null,
  audience text not null check (audience in ('admin', 'field')),
  field_user uuid references users (id),            -- the field person it was asked of
  matter text not null,                             -- one open question for each
  booking_id uuid references bookings (id) on delete cascade,
  convo text,
  entity text not null,                             -- the exact record it opens
  entity_id uuid not null,
  who text,
  title text not null,
  body text,
  advice text,
  options jsonb not null default '[]'::jsonb,       -- [{key, label, note?, recommended?}]
  allow_text boolean not null default true,
  urgent boolean not null default false,
  asked_at timestamptz not null default now(),
  needed_by timestamptz,
  passed_up_at timestamptz,                         -- the field person did not answer in time: the Admins were asked as well
  status text not null default 'open' check (status in ('open', 'answered', 'ended')),
  answered_by uuid references users (id),
  answered_at timestamptz,
  answer_via text check (answer_via in ('app', 'web', 'whatsapp')),
  answer_key text,
  answer_text text,
  ended_why text,
  ends_with_booking boolean not null default false,  -- asked while the booking was live: when it ends, nobody needs the answer
  money_task_id uuid references tasks (id) on delete set null
);
comment on table agent_questions is 'REQ-1559: what an agent asks a person. Read and answered only through server_agent_questions and server_agent_question_answer.';
create unique index agent_questions_one_open on agent_questions (matter) where status = 'open';
create index agent_questions_booking on agent_questions (booking_id) where booking_id is not null;
create index agent_questions_escalation on agent_questions (escalation_id);
create index agent_questions_field_user on agent_questions (field_user) where field_user is not null;
create index agent_questions_money_task on agent_questions (money_task_id) where money_task_id is not null;
alter table agent_questions enable row level security;
create policy admin_all on agent_questions for all to authenticated using (app.is_admin()) with check (app.is_admin());   -- with no grant below, so only the functions write
revoke all on agent_questions from public, anon, authenticated;
create trigger audit_agent_questions after insert or update or delete on agent_questions for each row execute function app.audit_row('redact');

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort, pref_type, over_when, repeats) values
  ('agent_question', 'An agent asks an Admin', 'Agents', '{admin}', 'normal', 'requests', true, true,
   '8011 (REQ-1559): a decision an agent needs, with answers to tap.', 30, 'staff_system', 'never', 'each'),
  ('agent_question_field', 'An agent asks the field person', 'Agents', '{assigned}', 'normal', 'handovers', true, true,
   '8011 (REQ-1559): about a car, a handover or a field job.', 31, 'staff_jobs', 'never', 'each');

-- a field person never gets prices, money, or what is between us and an owner
create function app.agent_field_may_see(p_text text) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_text, '') !~* '(\$ ?[0-9]|[0-9] ?(dollars|bucks|cad)\M|\mcad ?[0-9]|\m(price[sd]?|pricing|refund|deposit|payout|paid|unpaid|payments?|pays?|owners?|insur[a-z]*|discount|waive[a-z]*|rates?|costs?|cash|money|amounts?|quote[sd]?|e-?transfer[a-z]*|owes?|owed|owing|balance|invoice[sd]?|commission|charge[sd]?|fees?|dispute[sd]?|chargeback|police|lawyer|legal)\M)'
$$;
-- what the field person reads has the first name only, and no phone number or email
create function app.agent_field_words(p_text text, p_name text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(
    case when p_name ~ ' ' then regexp_replace(p_text, '\m' || regexp_replace(regexp_replace(btrim(p_name), '^\S+\s+', ''), '([][\\.^$*+?(){}|])', '\\\1', 'g') || '\M', '', 'gi') else p_text end,
    '[^\s@]+@[^\s@]+\.[a-z]{2,}', '', 'gi'), '(\+?1[ .-]?)?\(?[0-9]{3}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{4}\M', '', 'g'), ' {2,}', ' ', 'g'))
$$;
-- 7962 knows money out from a hand-back's own words; an agent can ask for it in others ("give them back the 200?"). Wider on purpose: too much only means
-- that an Admin opens the To do in place of a tap.
create function app.agent_asks_money_out(p_block text, p_text text) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select app.agent_money_out(p_block, p_text) or coalesce(p_text, '') ~* ('(\m(giv(e|ing)|pay|paying|send|sending|transfer|put)\M[^.;,?]{0,40}\mback\M|\mpay (them|him|her|the (owner|renter|customer))\M|\m(send|give|transfer|e-?transfer) (them|him|her|it to|the (owner|renter|customer))\M ?(\$ ?|cad ?)?[0-9]'
    || '|\mreturn(ing)?\M (their |the |his |her )?\$ ?[0-9]|\mcredit(s|ed|ing)?\M(?! ?cards?)|\mcompensat|\mgoodwill|\m(release|let go of|drop|lift)\M[^.;,?]{0,30}\mhold\M)')
$$;
-- safety and money out, in the hand-back or in the question itself: its To do stays
create function app.agent_keeps_todo(p_args jsonb) returns boolean language sql stable set search_path = public, app, pg_temp as $$
  select app.agent_safety_words(t.v) or app.agent_asks_money_out(p_args ->> 'block', t.v)
    from (select concat_ws('. ', p_args ->> 'summary', a ->> 'question', a ->> 'about', a ->> 'advice',
                   (select string_agg(concat_ws('. ', o ->> 'label', o ->> 'note'), '. ') from jsonb_array_elements(case when jsonb_typeof(a -> 'options') = 'array' then a -> 'options' else '[]'::jsonb end) o where jsonb_typeof(o) = 'object')) as v
            from (select case when jsonb_typeof(p_args -> 'ask') = 'object' then p_args -> 'ask' else '{}'::jsonb end as a) x) t
$$;
-- the booking a question is about. A number that stands only in the customer's own words counts only when that booking is theirs.
create function app.agent_question_booking(e agent_escalations, p_words text) returns uuid language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v uuid := app.agent_item_booking(e.source, e.source_ref, concat_ws(' ', p_words, e.title)); v_convo text := lower(split_part(coalesce(e.source_ref, ''), '@', 1));
begin
  if v is not null then return v; end if;
  v := app.agent_item_booking(e.source, e.source_ref, e.detail);
  if v is null or e.source not in ('inbox', 'chat', 'auto_reply') then return v; end if;
  if e.source = 'chat' then v_convo := 'c:' || v_convo; end if;
  return (select b.id from bookings b where b.id = v and ('r:' || b.renter_id = v_convo or app.convo_person('r:' || b.renter_id) && app.convo_person(v_convo)));
end $$;
-- an agent's account is an Admin account: it never answers a question
create function app.agent_question_may_answer(p_user uuid, q agent_questions) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select not exists (select 1 from agent_roles r where r.user_id = p_user)
     and (app.user_is_admin(p_user) or q.audience = 'field' and q.field_user = p_user and app.is_field_person(p_user))
$$;
create function app.agent_question_first(p_user uuid) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select nullif(split_part(btrim(u.full_name), ' ', 1), '') from users u where u.id = p_user), 'Somebody')
$$;
create function app.agent_question_close_alerts(p_id uuid) returns void language sql security definer set search_path = public, app, pg_temp as $$
  update notifications set read_at = now() where entity = 'agent_questions' and entity_id = p_id and read_at is null
$$;
create function app.agent_question_alert(p_id uuid, p_rule text) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q agent_questions; v_label text;
begin
  select * into q from agent_questions where id = p_id;
  if q.id is null or app.booking_is_test(q.booking_id) then return; end if;
  select label into v_label from agent_roles where role = q.agent_role;
  perform app.staff_alert(p_rule, 'agent_questions', q.id, q.id || ':' || case when q.passed_up_at is null then '1' else '2' end, q.title,
    concat_ws(' ', nullif(q.who, '') || '.', case when q.advice is not null then 'Advice: ' || q.advice else v_label || ' asks.' end),
    jsonb_strip_nulls(jsonb_build_object('subject', q.id, 'assigned_to', case when p_rule = 'agent_question_field' then q.field_user end,
      'path_admin', '/admin/ask?q=' || q.id, 'path_staff', '/staff/ask?q=' || q.id, 'topic', case when q.urgent then 'alerts' end)));
end $$;

-- several questions in a row each ring: one that waits silently is a customer who waits
select pg_temp.patch_fn('app.staff_alert_pre5051(text,text,uuid,text,text,text,jsonb)'::regprocedure, '''interview_reminder''])', '''interview_reminder'', ''agent_question'', ''agent_question_field''])');

-- what the agent sent as "ask", made safe; nothing usable: two plain answers
create function app.agent_question_options(p jsonb) returns jsonb language plpgsql immutable set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', 'o' || n, 'label', l, 'note', nt, 'recommended', case when n = 1 then true end)) order by n) into v
    from (select row_number() over (order by rec desc, ord) as n, l, nt
            from (select x.ord, left(btrim(regexp_replace(x.o ->> 'label', '\s+', ' ', 'g')), 60) as l, left(nullif(btrim(x.o ->> 'note'), ''), 80) as nt, coalesce(x.o ->> 'recommended', '') = 'true' as rec
                    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality x(o, ord)
                   where jsonb_typeof(x.o) = 'object' and btrim(coalesce(x.o ->> 'label', '')) <> '' order by x.ord limit 3) a) b;
  if coalesce(jsonb_array_length(v), 0) < 2 then
    v := '[{"key":"go","label":"Yes, go ahead","recommended":true},{"key":"no","label":"No, don''t do it"}]'::jsonb;
  end if;
  return v || '[{"key":"own","label":"I''ll handle it"}]'::jsonb;
end $$;

-- asks, or adds to the open question about the same matter. Returns its id.
create function app.agent_question_open(e agent_escalations, p_summary text, p_block text, p_ask jsonb default null, p_task uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_ask) = 'object' then p_ask else '{}'::jsonb end;
  q agent_questions; b bookings; v_convo text; v_booking uuid; v_block text := app.agent_block_code(p_block, p_summary);
  v_title text; v_body text; v_advice text; v_field uuid; v_aud text := 'admin'; v_ref text := lower(split_part(coalesce(e.source_ref, ''), '@', 1)); v_opts jsonb; v_who text; v_by timestamptz; v_safety boolean := app.agent_safety_words(p_summary); v_name text; v_matter text; v_soon boolean;
begin
  v_booking := app.agent_question_booking(e, concat_ws(' ', a ->> 'question', p_summary));
  select * into b from bookings where id = v_booking;
  v_convo := case when e.source = 'inbox' then v_ref when e.source = 'chat' then 'c:' || v_ref end;
  if v_convo !~ '^[rolpce]:[0-9a-f-]{36}$' then v_convo := null; end if;
  v_title := left(regexp_replace(coalesce(nullif(btrim(a ->> 'question'), ''), regexp_replace(e.title, '^((Passed on|To do|The help is in): )+', '')), '\s+', ' ', 'g'), 140);
  v_body := left(coalesce(nullif(btrim(a ->> 'about'), ''), btrim(p_summary)), 900);
  v_advice := left(nullif(btrim(a ->> 'advice'), ''), 300);
  v_opts := case when p_task is not null then '[]'::jsonb else app.agent_question_options(a -> 'options') end;
  select r.legal_name into v_name from renters r where r.id = b.renter_id;
  if a ->> 'for' = 'field' and p_task is null and not v_safety and app.agent_field_may_see(concat_ws(' ', v_title, v_body, v_advice, v_opts::text)) then
    v_field := app.field_default_person();
    if v_field is not null then
      v_aud := 'field'; v_title := app.agent_field_words(v_title, v_name); v_body := app.agent_field_words(v_body, v_name); v_advice := app.agent_field_words(v_advice, v_name);
      v_opts := (select jsonb_agg(x.o || jsonb_strip_nulls(jsonb_build_object('label', app.agent_field_words(x.o ->> 'label', v_name), 'note', app.agent_field_words(x.o ->> 'note', v_name))) order by x.n) from jsonb_array_elements(v_opts) with ordinality x(o, n));
    end if;
  end if;
  v_who := left(concat_ws(', ', b.booking_number, case when v_aud = 'field' then split_part(btrim(v_name), ' ', 1) else v_name end, app.vehicle_name(b.vehicle_id)), 160);
  -- when it starts or ends within a day, the answer is needed an hour before that
  v_by := case when b.status in ('offered', 'tentative', 'pending_payment', 'confirmed') and b.pickup_at between now() and now() + interval '1 day' then greatest(b.pickup_at - interval '1 hour', now() + interval '10 minutes')
               when b.status = 'on_rent' and b.return_at between now() and now() + interval '1 day' then greatest(b.return_at - interval '1 hour', now() + interval '10 minutes') end;
  v_soon := v_safety or coalesce(v_by <= now() + interval '4 hours', false);   -- before the three hours of the field person: those ring nobody at night
  if v_aud = 'field' then v_by := least(v_by, now() + interval '3 hours'); end if;
  v_matter := case when p_task is not null then 'task:' || p_task else e.role || ':' || coalesce(v_booking::text, v_convo, nullif(app.agent_subject(e.source, e.source_ref), e.source || ':'), e.id::text) || ':' || v_block || ':' || v_aud end;   -- another agent's question is its own: each does its own work with the answer
  for i in 1..3 loop
  insert into agent_questions (escalation_id, agent_role, audience, field_user, matter, booking_id, convo, entity, entity_id, who, title, body, advice, options, allow_text, urgent, needed_by, money_task_id, ends_with_booking)
  values (e.id, e.role, v_aud, v_field, v_matter,
          v_booking, v_convo, case when p_task is not null then 'task' when v_booking is not null then 'booking' else 'agent_escalation' end, coalesce(p_task, v_booking, e.id),
          nullif(v_who, ''), v_title, v_body, v_advice, v_opts, p_task is null, v_soon, v_by, p_task, coalesce(b.status not in ('cancelled', 'declined', 'expired', 'no_show'), false))
  on conflict (matter) where status = 'open' do nothing returning * into q;
  exit when q.id is not null;
  if q.id is null then   -- asked already: what is new is added, nobody is rung again
    update agent_questions x set body = case when position(v_title in concat_ws(' ', x.title, x.body)) > 0 then x.body else left(concat_ws(E'\n', x.body, 'Also asked: ' || v_title || case when a ->> 'question' is null then '. ' || left(v_body, 400) else '' end), 1800) end
     where x.matter = v_matter and x.status = 'open' returning * into q;
    if q.id is not null then return q.id; end if;   -- none: it was answered this very moment, ask again
  end if;
  end loop;
  if q.id is null then return null; end if;
  perform app.agent_question_alert(q.id, case v_aud when 'field' then 'agent_question_field' else 'agent_question' end);
  return q.id;
end $$;

-- an agent's hand-back becomes the question. Null: this one stays a To do as before.
create function app.agent_ask_person(e agent_escalations, p_hash text, p_args jsonb, p_client text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare chk jsonb; v_actions jsonb; v_text text := left(coalesce(nullif(btrim(p_args ->> 'summary'), ''), 'No summary given.'), 4000); v_block text := app.agent_block_code(p_args ->> 'block', p_args ->> 'summary'); v_q uuid;
begin
  -- an answer never gets lost: a run that failed or met a pause is tried again, and after that the answer stands in the To do
  if e.title like 'The help is in: %' and e.waits < 5 and (p_args ->> 'result' = 'failed' and e.waits < 2 or v_text like 'Agents are paused%') then
    chk := app.api_key_check(p_hash, 'admin:write', 'agent_finish', p_args - 'summary' - 'ask', p_client);
    if not (chk ->> 'ok')::boolean then return chk; end if;
    update agent_escalations set status = 'queued', claimed_by = null, attempts = 0, waits = waits + 1, not_before = now() + case when v_text like 'Agents are paused%' then interval '1 hour' else interval '15 minutes' end, outcome = v_text where id = e.id;
    return jsonb_build_object('ok', true, 'number', e.number, 'status', 'queued', 'actions', 0, 'todo', null);
  end if;
  if v_text like 'Agents are paused%' then return null; end if;   -- nothing to decide: the site gives it back to the agent (7817)
  if p_args ->> 'result' <> 'hand_back' or e.source not in ('inbox', 'chat', 'auto_reply', 'todo', 'staff') then return null; end if;
  if app.agent_keeps_todo(p_args) then return null; end if;            -- its To do, and a question that points to it
  if p_args ->> 'to' in ('cs', 'sales', 'fleet', 'finance') and p_args ->> 'to' <> e.role and e.title not like 'Passed on: %' then return null; end if;
  if jsonb_typeof(p_args -> 'ask') is distinct from 'object' and (v_block = 'car_not_recorded' or v_block in ('tool_missing', 'records_differ', 'texts_off') and e.source in ('todo', 'staff')) then return null; end if;   -- work at the car, or ours to build
  chk := app.api_key_check(p_hash, 'admin:write', 'agent_finish', p_args - 'summary' - 'ask', p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'tool', c.tool, 'target', c.target, 'ok', c.ok, 'error', c.error, 'before', c.before, 'after', c.after, 'args', c.args) order by c.created_at), '[]'::jsonb)
    into v_actions from (select * from api_calls where user_id = p_user and created_at >= e.claimed_at and tool not like 'agent\_%' and tool <> 'whoami' order by created_at limit 150) c;
  v_q := app.agent_question_open(e, v_text, p_args ->> 'block', p_args -> 'ask');
  if v_q is null then return null; end if;
  update agent_escalations set status = 'handed_back', finished_at = now(), outcome = v_text, block = v_block, actions = actions || v_actions, question_id = v_q where id = e.id;
  if e.source = 'todo' then
    update agent_escalations set task_id = app.agent_note_todo(e.source_ref, e.number, (select label from agent_roles where role = e.role), 'Asked: "' || (select title from agent_questions where id = v_q) || '" ' || v_text) where id = e.id;
  end if;
  return jsonb_build_object('ok', true, 'number', e.number, 'status', 'hand_back', 'actions', jsonb_array_length(v_actions), 'todo', null, 'question', v_q);
end $$;

-- what people already decided about this booking or person goes with the work: nobody is asked twice
create function app.agent_known_answers(p_out jsonb) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_booking uuid; v_ref text; v text;
begin
  if jsonb_typeof(p_out -> 'item') is distinct from 'object' then return p_out; end if;
  select * into e from agent_escalations where id = (p_out #>> '{item,id}')::uuid;
  v_booking := app.agent_question_booking(e, null); v_ref := lower(split_part(coalesce(e.source_ref, ''), '@', 1));
  select string_agg(x.line, E'\n' order by x.at) into v from (
    select q.asked_at as at, case when q.status = 'open' then format('- Asked %s and still open: "%s". Do not ask it again; do the rest.', to_char(q.asked_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), q.title)
      else format('- "%s" %s answered %s: %s', q.title, case when app.user_is_admin(q.answered_by) then 'An Admin' else 'The field person' end, to_char(q.answered_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), left(q.answer_text, 400)) end as line
      from agent_questions q where (q.booking_id = v_booking or q.convo = case when e.source = 'chat' then 'c:' || v_ref else v_ref end)
       and (q.status = 'open' or q.status = 'answered' and q.answered_at > now() - interval '30 days') order by q.asked_at desc limit 5) x;
  if v is null then return p_out; end if;
  return jsonb_set(p_out, '{item,detail}', to_jsonb(concat_ws(E'\n\n', e.detail, E'WHAT WE ASKED A PERSON ABOUT THIS (for you, never quoted to a customer):\n' || v)));
exception when others then
  raise warning 'agent_known_answers: %', sqlerrm; return p_out;
end $$;

select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, 'if e.id is null then return app.agent_op_pre7962(p_hash, p_op, p_args, p_client); end if;',
  'if e.id is null then
    r := app.agent_op_pre7962(p_hash, p_op, p_args, p_client);
    return case when p_op = ''next'' then app.agent_known_answers(r) else r end;   -- 8011
  end if;');
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, '  r := app.agent_op_pre7962(p_hash, p_op, p_args, p_client);
  v_task := ', '  r := app.agent_ask_person(e, p_hash, p_args, p_client, v_user);   -- 8011
  if r is not null then return r; end if;
  if e.title like ''The help is in: %'' and p_args ->> ''result'' in (''failed'', ''hand_back'') then
    p_args := p_args || jsonb_build_object(''summary'', left(concat_ws(E''\n'', v_text, substring(e.detail from ''You asked: [^\n]*''), substring(e.detail from ''The answer: [^\n]*'')), 4000));
  end if;
  r := app.agent_op_pre7962(p_hash, p_op, p_args, p_client);
  v_task := ');
-- safety and money out: their To do stays, and a question rings and opens it
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, '  if v_task is null then return r; end if;
  if app.agent_safety_words(v_text) then', '  if v_task is null then return r; end if;
  if p_args ->> ''result'' = ''hand_back'' and e.source in (''inbox'', ''chat'', ''auto_reply'', ''staff'') and app.agent_keeps_todo(p_args) then   -- 8011
    update agent_escalations set question_id = app.agent_question_open(e, v_text, v_block, p_args -> ''ask'', v_task) where id = e.id;
  end if;
  if app.agent_safety_words(v_text) then');

-- the link of a question is its exact record, for whoever looks
do $p$
declare f regprocedure := 'app.alert_target(uuid,boolean,boolean,text,uuid,text,jsonb)'::regprocedure;
  v_at text := case when pg_get_functiondef(f) like '%if p_id is null or p_field_only or v_path%' then '  if p_id is null or p_field_only or v_path' else '  if p_id is null or p_field_only then' end;   -- with and without 8005
begin
  perform pg_temp.patch_fn(f, v_at, '  if p_entity = ''agent_questions'' then   -- 8011
    return (select app.alert_target(p_user, p_admin, p_field_only, q.entity, q.entity_id, p_rule, p_payload) from agent_questions q where q.id = p_id);
  end if;
' || v_at);
end $p$;

create function app.agent_questions_for(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_admin boolean := app.user_is_admin(p_user);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'agent_role', q.agent_role, 'agent', r.label, 'agent_name', r.name, 'audience', q.audience, 'entity', q.entity, 'entity_id', q.entity_id,
      'url', app.alert_target(p_user, v_admin, not v_admin, 'agent_questions', q.id), 'who', q.who, 'title', q.title, 'body', q.body, 'advice', q.advice, 'options', q.options, 'allow_text', q.allow_text, 'urgent', q.urgent,
      'asked_at', q.asked_at, 'needed_by', q.needed_by, 'status', q.status, 'answered_by', case when q.answered_by is not null then app.agent_question_first(q.answered_by) end, 'answered_at', q.answered_at, 'answer_via', q.answer_via,
      'answer_key', q.answer_key, 'answer_text', q.answer_text, 'ended_why', q.ended_why, 'money_task_id', case when v_admin then q.money_task_id end)
      order by q.status <> 'open', case when q.status = 'open' then not q.urgent end, case when q.status = 'open' then q.asked_at end, q.asked_at desc)
    from agent_questions q join agent_roles r on r.role = q.agent_role
   where app.agent_question_may_answer(p_user, q) and (q.status = 'open' or q.asked_at > now() - interval '7 days')), '[]'::jsonb);
end $$;

create function app.agent_question_answer(p_user uuid, p_id uuid, p_key text, p_text text, p_via text) returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q agent_questions; e agent_escalations; v_opt jsonb; v_text text := left(nullif(btrim(p_text), ''), 1000); v_run uuid; v_admin boolean; v_source text; v_ref text; v_num text; v_detail text; v_task uuid;
begin
  select * into q from agent_questions where id = p_id for update;
  if q.id is null or not app.agent_question_may_answer(p_user, q) then raise exception 'This question is not yours to answer' using errcode = '42501'; end if;
  if q.status <> 'open' then
    return jsonb_build_object('ok', true, 'already', true, 'status', q.status, 'answered_by', case when q.answered_by is not null then app.agent_question_first(q.answered_by) end, 'answer_text', coalesce(q.answer_text, q.ended_why));
  end if;
  if q.money_task_id is not null then raise exception 'Open the To do: this is approved there, not with an answer' using errcode = '22023'; end if;
  if p_via is null or p_via not in ('app', 'web', 'whatsapp') then raise exception 'Unknown way to answer' using errcode = '22023'; end if;
  select o into v_opt from jsonb_array_elements(q.options) o where o ->> 'key' = p_key;
  if p_key is not null and v_opt is null then raise exception 'Pick one of the answers' using errcode = '22023'; end if;
  if v_opt is null and v_text is null then raise exception 'Pick an answer or write one' using errcode = '22023'; end if;
  v_text := concat_ws(': ', v_opt ->> 'label', v_text); v_admin := app.user_is_admin(p_user);
  update agent_questions set status = 'answered', answered_by = p_user, answered_at = now(), answer_via = p_via, answer_key = p_key, answer_text = v_text where id = q.id;
  perform app.agent_question_close_alerts(q.id);
  select * into e from agent_escalations where id = q.escalation_id;
  select b.booking_number into v_num from bookings b where b.id = q.booking_id;

  if p_key is distinct from 'own' then
    -- an Admin's answer about a booking is an Admin's task, as if typed on the Agent desk; a field person's is only a fact
    if q.convo is not null and (q.booking_id is null or not v_admin) and not app.convo_person_only(q.convo) then
      v_source := 'inbox'; v_ref := q.convo || '@' || floor(extract(epoch from now()))::bigint;
    else v_source := 'staff'; v_ref := null; end if;
    v_detail := concat_ws(E'\n',
      format('%s answered what you asked%s.', case when v_admin then 'An Admin' else 'The field person' end, coalesce(' about ' || v_num, '')),
      'You asked: "' || q.title || '"', 'The answer: "' || v_text || '"',
      case when p_key = 'go' or v_opt ->> 'recommended' = 'true' then 'Your advice was: ' || q.advice end,
      'What you had found: ' || left(coalesce(e.outcome, ''), 1200),
      (select 'It was for To do ' || string_agg(x.source_ref, ', ') || ': close it with complete_todo when it is done.' from agent_escalations x where x.question_id = q.id and x.source = 'todo'),
      (select 'These conversations wait for it, look at each with message_thread: ' || string_agg('(convo ' || x.c || ')', ', ') from (select distinct case when x.source = 'chat' then 'c:' || lower(split_part(x.source_ref, '@', 1)) else lower(split_part(x.source_ref, '@', 1)) end as c
         from agent_escalations x where x.question_id = q.id and x.source in ('inbox', 'chat') and x.source_ref is not null) x),
      case when v_admin then 'This decides this one case, nothing else. Do it now with your tools and finish the job, and tell the customer the outcome in plain words when they wait for one.'
           else 'This is a fact about the car or the job, not a decision on a price or money. Use it, finish the job, and tell the customer the outcome when they wait for one.' end,
      'Check the records first: when it changed since, or our last message already told them, do only what is left. Never quote the answer and never say who gave it. Money out is only prepared for an Admin.',
      case when q.body like '%Also asked: %' then 'You also asked: ' || left(split_part(q.body, 'Also asked: ', 2), 300) || ' The answer may not cover that: ask again only if you still need it.' end);
    v_run := app.agent_enqueue(q.agent_role, v_source, v_ref, left('The help is in: ' || q.title || case when v_num is not null and position(v_num in q.title) = 0 then ' (' || v_num || ')' else '' end, 200), left(v_detail, 4000), p_user, 2);
  end if;
  if v_run is null and e.source = 'todo' then   -- the To do it was for is that list
    update tasks set assigned_to = p_user, detail = left(concat_ws(E'\n\n', detail, 'Answer: ' || v_text), 6000) where id::text = e.source_ref and status in ('open', 'in_progress', 'waiting') returning id into v_task;
  end if;
  if v_run is null and v_task is null then   -- they take it themselves, or that agent is switched off: it stays on a list until it is done
    v_task := app.raise_task(p_type => 'agent_handback', p_title => left(case when p_key = 'own' then 'You took this: ' else 'Answered, and the agent is off: ' end || q.title, 200),
      p_detail => left(concat_ws(E'\n', q.body, 'Answer: ' || v_text), 4000), p_related_table => 'agent_escalations', p_related_id => e.id, p_dedupe => 'agent_question:' || q.id, p_queue => case when v_admin then 'admin' else 'fleet' end);
    update tasks set assigned_to = p_user where id = v_task and assigned_to is null;
    update agent_escalations set task_id = v_task where id = e.id;
  end if;
  return jsonb_build_object('ok', true, 'already', false, 'status', 'answered', 'answered_by', app.agent_question_first(p_user), 'answer_text', v_text);
end $$;

create function app.agent_question_end(p_id uuid, p_why text) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update agent_questions set status = 'ended', ended_why = p_why where id = p_id and status = 'open';
  if found then perform app.agent_question_close_alerts(p_id); end if;
end $$;

-- a question nobody needs any more goes away by itself; the field person's goes to the Admins as well when it is late
create function app.agent_questions_sweep(p_now timestamptz default now()) returns integer language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q record; v_why text; n integer := 0;
begin
  for q in select x.*, b.status::text as b_status, m.status as m_status, e.source, e.source_ref, e.block from agent_questions x join agent_escalations e on e.id = x.escalation_id
             left join bookings b on b.id = x.booking_id left join tasks m on m.id = x.money_task_id where x.status = 'open' order by x.asked_at loop
    v_why := case
      when q.money_task_id is not null then case when q.m_status in ('done', 'cancelled') then 'The To do is closed' end
      when q.ends_with_booking and q.b_status in ('cancelled', 'declined', 'expired', 'no_show') then 'The booking ended'
      when q.source = 'todo' and exists (select 1 from tasks t where t.id::text = q.source_ref and t.status in ('done', 'cancelled')) then 'The To do is closed'
      when q.convo is not null and q.convo not like 'e:%' and not app.agent_never_waits(q.block, q.body) and app.convo_person_answer(q.convo, q.asked_at) then 'A person answered the customer' end;
    if v_why is not null then perform app.agent_question_end(q.id, v_why); n := n + 1;
    elsif q.audience = 'field' and q.passed_up_at is null and q.needed_by <= p_now then
      update agent_questions set passed_up_at = p_now where id = q.id;
      perform app.agent_question_alert(q.id, 'agent_question'); n := n + 1;
    end if;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, '  -- 3c. the daily round of each role, from 9 am Toronto', '  -- 8011 (REQ-1559)
  begin
    perform app.agent_questions_sweep(p_now);
  exception when others then raise warning ''agent_questions_sweep: %'', sqlerrm;
  end;

  -- 3c. the daily round of each role, from 9 am Toronto');

-- what a person took or decided stays on their list until it is done: it never expires
select pg_temp.patch_fn('app.job_todo_sweep_pre7310(timestamptz)'::regprocedure, '     and not (t.task_type in (''agent_handback'', ''agent_failed'')   -- 7598', '     and not (t.task_type = ''agent_handback'' and t.title ~ ''^(You took this|Answered, and the agent is off): '')   -- 8011
     and not (t.task_type in (''agent_handback'', ''agent_failed'')   -- 7598');

-- the daily count of what reached a person, and the Agent desk
select pg_temp.patch_fn('app.agent_alerts_count(timestamptz)'::regprocedure, '  select count(*)::integer from tasks t', '  select (select count(*) from agent_questions q where q.money_task_id is null and q.asked_at >= ((p_now at time zone ''America/Toronto'')::date)::timestamp at time zone ''America/Toronto'' and q.asked_at <= p_now)::integer   -- 8011
       + count(*)::integer from tasks t');
select pg_temp.patch_fn('app.agent_alerts_line(timestamptz)'::regprocedure, 'and t.status in (''open'', ''in_progress'', ''waiting''))', 'and t.status in (''open'', ''in_progress'', ''waiting'')
                union all select concat_ws('': '', nullif(split_part(coalesce(q.who, ''''), '','', 1), ''''), q.title), case when q.urgent then ''urgent'' else ''high'' end, q.asked_at from agent_questions q where q.status = ''open'' and q.money_task_id is null)   -- 8011');
select pg_temp.patch_fn('app.agent_overview_pre7294(uuid)'::regprocedure, '''task_id'', e.task_id, ', '''task_id'', e.task_id, ''question'', (select jsonb_build_object(''title'', q.title, ''status'', q.status, ''answer'', coalesce(q.answer_text, q.ended_why), ''by'', case when q.answered_by is not null then app.agent_question_first(q.answered_by) end) from agent_questions q where q.id = e.question_id and v_admin) /* 8011 */, ');

create function public.server_agent_questions(p_user uuid) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$ select app.agent_questions_for(p_user) $$;
create function public.server_agent_question_answer(p_user uuid, p_id uuid, p_key text default null, p_text text default null, p_via text default 'web') returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_question_answer(p_user, p_id, p_key, p_text, p_via) $$;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('public', 'server_agent_questions'), ('public', 'server_agent_question_answer'), ('app', 'agent_questions_for'),
      ('app', 'agent_question_answer'), ('app', 'agent_question_end'), ('app', 'agent_questions_sweep'), ('app', 'agent_question_open'), ('app', 'agent_ask_person'), ('app', 'agent_known_answers'), ('app', 'agent_question_alert'),
      ('app', 'agent_question_close_alerts'), ('app', 'agent_question_may_answer'), ('app', 'agent_question_first'), ('app', 'agent_question_options'), ('app', 'agent_field_may_see'), ('app', 'agent_field_words'), ('app', 'agent_asks_money_out'), ('app', 'agent_keeps_todo'), ('app', 'agent_question_booking')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- last: a change of an existing table after every other statement
alter table agent_escalations add column question_id uuid references agent_questions (id) on delete set null;
create index agent_escalations_question on agent_escalations (question_id) where question_id is not null;
