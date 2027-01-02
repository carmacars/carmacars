-- 8023 (REQ-1564, the owner, Jan 1 2027, 9:13 pm: "Get rid of the field agent and give all those tasks to fleet agent. Admin agent is
-- unnecessary ... make sure each of the tasks it has are able to be completed by other agents"; 8:46 pm: "Make sure the sales agent closes it
-- and all other owners and don't make me instruct that ever again"; 9:02 pm: "they're talking to each other wherever relevant").
-- 1. Two agents go: agent_roles.gone_to (8022) names who has their work. The row stays, so the history keeps its name; it can't be switched on again.
-- 2. Work handed on is taken by the next agent, also from a daily round. Work handed on that waits an hour goes first and raises a fault.
-- 3. An agent that answers about one of our invoices (INV-) or chauffeur bookings (CH-) is told what the record says (Jan 1: a customer who had
--    paid was told twice that we can't find it).
-- 4. Sales follows up every car owner who stops before the last step, also those who stopped before the reminders existed (Dec 25).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8023: % does not hold the text once: %', p_sig, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- 1. five agents ----------------------------------------------------------------------------------------------------------------------------
create or replace function app.agent_role_for(p_text text) returns text language sql immutable as $$
  select case
    when p_text ~* '(field (job|staff|shift|person|people)|\mdetailers?\M|(schedule|book|assign) (a|the) detail\M|who is on shift|nobody on (the )?shift)' then 'fleet'
    when p_text ~* '(refund|deposit|payment|paid|charge|invoice|e-?transfer|billing|owe|\mtolls?\M|\m407\M|parking ticket)' then 'finance'
    when p_text ~* '(damage|accident|breakdown|broke|flat tire|tow|collision|crash|dashboard light|pickup|drop.?off|keys?)' then 'fleet'
    when p_text ~* '(quote|price|rate|offer|book|reserve|availab|how much|discount|promo)' then 'sales'
    else 'cs' end
$$;
create or replace function app.agent_role_from(p_text text, p_customer boolean) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when not p_customer and app.agent_books(p_text) then 'sales' when p_customer and x.r = 'finance' then 'cs' else x.r end
    from (select app.agent_role_for(p_text) as r) x
$$;
-- who has the work of this agent now: itself, or the one that took it over. An Admin task goes by its words.
create function app.agent_role_now(p_role text, p_title text default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when r.gone_to is null then p_role when p_role = 'admin' and btrim(coalesce(p_title, '')) <> '' then app.agent_role_from(p_title, false) else r.gone_to end
    from (select 1) one left join agent_roles r on r.role = p_role
$$;
select pg_temp.patch_fn('app.agent_todo_role(text,text)'::regprocedure, 'then ''field'' end)', 'then ''fleet'' end)');
select pg_temp.patch_fn('app.agent_enqueue(text,text,text,text,text,uuid,integer)'::regprocedure, 'begin
  select * into r', 'begin
  p_role := app.agent_role_now(p_role, p_title);   -- 8023
  select * into r');
select pg_temp.patch_fn('app.agent_ask(uuid,text,text,text,text,text)'::regprocedure, '  select * into r from agent_roles where role = p_role;', '  p_role := app.agent_role_now(p_role, p_title);   -- 8023
  select * into r from agent_roles where role = p_role;');
select pg_temp.patch_fn('app.agent_setup_make(uuid,jsonb)'::regprocedure, 'from agent_roles order by role loop', 'from agent_roles where gone_to is null order by role loop');
select pg_temp.patch_fn('app.agent_overview_pre7294(uuid)'::regprocedure, '''[]''::jsonb) from agent_roles r),', '''[]''::jsonb) from agent_roles r where r.gone_to is null),');
select pg_temp.patch_fn('app.agent_set_role(uuid,text,uuid,boolean,text,integer)'::regprocedure, '  perform app.assert_admin(p_admin);', '  perform app.assert_admin(p_admin);
  if exists (select 1 from agent_roles where role = p_role and gone_to is not null) then raise exception ''This agent is gone: another agent has its work'' using errcode = ''22023''; end if;   -- 8023');
select pg_temp.patch_fn('app.agent_set_name(uuid,text,text,boolean)'::regprocedure, '  perform app.assert_admin(p_admin);', '  perform app.assert_admin(p_admin);
  if exists (select 1 from agent_roles where role = p_role and gone_to is not null) then raise exception ''This agent is gone: another agent has its work'' using errcode = ''22023''; end if;   -- 8023');
-- the Fleet agent has two agents' To dos: twice the room
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, 'coalesce((v_waits ->> v_role)::integer, 0) >= 3 and', 'coalesce((v_waits ->> v_role)::integer, 0) >= (case v_role when ''fleet'' then 6 else 3 end) and');
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, 'group by e3.role having count(*) >= 20)', 'group by e3.role having count(*) >= case e3.role when ''fleet'' then 40 else 20 end)');
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, 'when v_role = ''field'' then app.agent_shift_lines', 'when v_role = ''fleet'' then app.agent_shift_lines');
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, 'when x.role = ''field'' then app.agent_shift_lines', 'when x.role = ''fleet'' then app.agent_shift_lines');

do $$
declare x record; v text;
begin
  update agent_roles f set max_per_hour = least(f.max_per_hour + g.max_per_hour, 120) from agent_roles g where f.role = 'fleet' and g.role = 'field';
  update agent_roles set enabled = false, gone_to = case role when 'field' then 'fleet' else 'cs' end, name = null, label = coalesce(job, label), name_shown = false, updated_at = now()
   where role in ('field', 'admin');
  -- what waits goes along; the same item may wait for the other agent already
  for x in select e.* from agent_escalations e where e.role in ('field', 'admin') and e.status in ('queued', 'running') order by e.created_at for update loop
    v := app.agent_role_now(x.role, x.title);
    if x.source = 'routine' and x.source_ref like x.role || ':%' then   -- their daily round: the next one is the round of Fleet
      update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'This agent is gone: the round of Fleet has it.' where id = x.id;
    elsif x.source_ref is not null and exists (select 1 from agent_escalations o where o.role = v and o.source = x.source and o.source_ref = x.source_ref and o.status in ('queued', 'running')) then
      update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'The same item waits for the agent that took this work over.' where id = x.id;
    else
      update agent_escalations set role = v, status = 'queued', claimed_by = null, claimed_at = null,
             detail = case when x.status = 'running' then left(coalesce(detail, ''), 3800) || E'\nAnother agent had begun this: look first at what was already sent or changed, and do only the rest.' else detail end where id = x.id;
    end if;
  end loop;
  update agent_questions set agent_role = app.agent_role_now(agent_role) where agent_role in ('field', 'admin');
  update agent_lessons set role = app.agent_role_now(role) where role in ('field', 'admin');
  update agent_findings set role = app.agent_role_now(role) where role in ('field', 'admin');
  delete from agent_blocks where role in ('field', 'admin');   -- only "told about this today"
  -- nobody signs in with these two accounts any more
  update api_keys k set revoked_at = now() from agent_roles r where r.role in ('field', 'admin') and k.user_id = r.user_id and k.revoked_at is null and k.name like 'office agent %';
end $$;

-- 2. handing on -----------------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_fn('app.agent_ask_person(agent_escalations,text,jsonb,text,uuid)'::regprocedure, '(''cs'', ''sales'', ''fleet'', ''finance'')', '(''cs'', ''sales'', ''fleet'', ''finance'', ''growth'')');
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure, 'a ->> ''to'' in (''cs'', ''sales'', ''fleet'', ''finance'') and a ->> ''to'' <> e.role and e.source in (''inbox'', ''chat'', ''auto_reply'', ''todo'', ''staff'')',
  'a ->> ''to'' in (''cs'', ''sales'', ''fleet'', ''finance'', ''growth'') and a ->> ''to'' <> e.role and e.source in (''inbox'', ''chat'', ''auto_reply'', ''todo'', ''staff'', ''routine'')');
-- of a daily round only what was found goes along: the next agent does not do the whole round of the first
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure, '    if app.agent_enqueue(a ->> ''to'', e.source, e.source_ref, left(''Passed on: '' || e.title, 200),
         left(format(E''%s\nThe %s agent passed this to you: %s'', e.detail, r.label, v_out), 4000), e.asked_by, e.priority) is not null then',
'    if (case when e.source = ''routine'' and e.source_ref like e.role || '':%''   -- 8023
            then app.agent_enqueue(a ->> ''to'', ''routine'', ''pass:'' || e.id, left(''Passed on: from the round of '' || r.label, 200), left(format(E''The %s agent found this on its round and passed it to you. Do it, and finish as done with what you did.\n%s'', r.label, v_out), 4000), null, 3)
            else app.agent_enqueue(a ->> ''to'', e.source, e.source_ref, left(''Passed on: '' || e.title, 200),
         left(format(E''%s\nThe %s agent passed this to you: %s'', e.detail, r.label, v_out), 4000), e.asked_by, e.priority) end) is not null then');

insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note, admin_only) values
  ('agent_handoff_late', 'tech', 'Work one agent gave another waits over an hour', 'high', 'none', 'REQ-1564: one agent handed work to another and nobody took it for an hour: see whether that agent runs.', 'expires', 'Closes by itself when nothing handed on waits an hour', null)
on conflict (task_type) do nothing;
create function app.agent_handoffs_check(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in
    select e.role, a.label, count(*) as c, min(e.created_at) as since, string_agg(e.number, ', ' order by e.created_at) as numbers, array_agg(e.id) as ids
      from agent_escalations e join agent_roles a on a.role = e.role
     where e.status = 'queued' and e.title like 'Passed on: %' and e.created_at < p_now - interval '1 hour' and coalesce(e.not_before, '-infinity') <= p_now and not app.agent_convo_rests(e.source, e.source_ref)
     group by e.role, a.label
  loop
    update agent_escalations set priority = 2 where id = any (r.ids) and priority > 2;
    perform app.raise_task(p_type => 'agent_handoff_late', p_title => format('Handed to %s and not taken: %s waiting', r.label, r.c),
      p_detail => format('Waiting since %s: %s. They now go first. If they still wait, the agent is off or its hour is full (Agent desk).', to_char(r.since at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), left(r.numbers, 400)),
      p_dedupe => 'agent_handoff_late:' || r.role, p_queue => 'tech', p_priority => 'high');
    n := n + 1;
  end loop;
  update tasks t set status = 'done', completed_at = now(), completion_note = 'Closed by itself: the agent took the work'
   where t.task_type = 'agent_handoff_late' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from agent_escalations e where e.role = split_part(t.dedupe_key, ':', 2) and e.status = 'queued' and e.title like 'Passed on: %' and e.created_at < p_now - interval '1 hour');
  return n;
end $$;

-- 3. what our invoice or chauffeur booking says ---------------------------------------------------------------------------------------------
create function app.agent_invoice_facts(p_out jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  e agent_escalations; v_text text; v_keys text[] := '{}'; v_rec text[]; v_convo text; v_lines text[] := '{}'; v_cents jsonb := '[]'; x record; v_mine boolean;
begin
  if jsonb_typeof(p_out -> 'item') is distinct from 'object' then return p_out; end if;
  select * into e from agent_escalations where id = (p_out #>> '{item,id}')::uuid;
  v_text := concat_ws(' ', e.title, e.detail);
  v_convo := coalesce(case when e.source = 'chat' then 'c:' || split_part(e.source_ref, '@', 1) end, substring(concat_ws(' ', e.source_ref, v_text) from '(?:^|[^a-z])([rolpce]:[0-9a-f]{8}-[0-9a-f-]{27})'));
  -- what a visitor types in a chat proves nothing: only the account they are signed in with counts
  if v_convo like 'c:%' then
    select array_remove(array['e:' || app.person_email(u.email)], null) into v_keys from chat_conversations c join users u on u.id = c.user_id where c.id = substr(v_convo, 3)::uuid;
    v_keys := coalesce(v_keys, '{}');
  elsif v_convo is not null then v_keys := app.convo_person(v_convo); end if;
  for x in
    select i.*, c.reference, c.status as c_status, c.service_date, c.start_time, c.hours, c.pickup_address, c.dropoff_address, c.passengers, cv.name as car,
           c.email as c_email, c.phone as c_phone, c.total_cents as c_total
      from (select * from partner_invoices where partner_id is null and kind = 'general' and status = 'sent') i full join chauffeur_requests c on c.invoice_id = i.id left join chauffeur_vehicles cv on cv.id = c.chauffeur_vehicle_id
     where (upper(v_text) ~ ('\m(' || coalesce(i.invoice_number, '-') || '|' || coalesce(c.reference, '-') || ')\M')
         or coalesce(i.created_at, c.created_at) > now() - interval '60 days'
            and array_remove(array['e:' || app.person_email(i.to_email), 't:' || app.person_phone(i.to_phone), 'e:' || app.person_email(c.email), 't:' || app.person_phone(c.phone)], null) && v_keys)
     order by coalesce(i.created_at, c.created_at) desc limit 3
  loop
    v_rec := array_remove(array['e:' || app.person_email(x.to_email), 't:' || app.person_phone(x.to_phone), 'e:' || app.person_email(x.c_email), 't:' || app.person_phone(x.c_phone)], null);
    -- theirs: an email or a phone is the same, and none of the other kind is somebody else's
    v_mine := v_rec && v_keys and not exists (select 1 from unnest(array['e:%', 't:%']) k(v) where exists (select 1 from unnest(v_rec) a where a like k.v) and exists (select 1 from unnest(v_keys) b where b like k.v)
                                                and not exists (select 1 from unnest(v_rec) a where a like k.v and a = any (v_keys)));
    -- only a task of our own staff that names no conversation may have it without that
    if not v_mine and not (v_convo is null and e.source in ('staff', 'todo')) then
      if upper(v_text) ~ ('\m(' || coalesce(x.invoice_number, '-') || '|' || coalesce(x.reference, '-') || ')\M') then
        v_lines := v_lines || format('- %s: nothing shows that the person who writes is the one it was made for. Tell them nothing about it, and ask them to write from the email address it was sent to.', coalesce(x.invoice_number, x.reference));
      end if;
      continue;
    end if;
    if x.invoice_number is not null then
      v_lines := v_lines || format('- Invoice %s is ours, to %s: %s, %s%s. Lines: %s.', x.invoice_number, x.to_name, app.money_text(x.total_cents),
        case when x.c_status in ('cancelled', 'declined') then app.money_text(x.paid_cents) || ' was paid and the booking did not go ahead: ask for no money, and a person decides on money back' when x.paid_cents >= x.total_cents then 'paid in full, nothing is owed' when x.paid_cents > 0 then app.money_text(x.paid_cents) || ' paid, ' || app.money_text(x.total_cents - x.paid_cents) || ' open' else 'not paid' end,
        case when x.paid_cents < x.total_cents and x.due_on is not null and coalesce(x.c_status, '') not in ('cancelled', 'declined') then ', due ' || to_char(x.due_on, 'FMMonth FMDD, YYYY') else '' end,
        left(coalesce((select string_agg(l.description, '; ' order by l.sort) from partner_invoice_lines l where l.invoice_id = x.id), 'none'), 500));
      v_cents := v_cents || jsonb_build_array(x.total_cents, x.paid_cents, x.total_cents - x.paid_cents)
                 || coalesce((select jsonb_agg(l.amount_cents) from partner_invoice_lines l where l.invoice_id = x.id), '[]'::jsonb);
    end if;
    if x.reference is not null then
      v_lines := v_lines || format('- Chauffeur booking %s, %s: %s with a driver, %s at %s, %s hours, %s passengers, from %s to %s.', x.reference, x.c_status, x.car, to_char(x.service_date, 'FMDay, FMMonth FMDD'),
        case when x.start_time < '05:00' then to_char(x.start_time, 'FMHH12:MI am') || format(' (the night of %s)', to_char(x.service_date - 1, 'FMDay')) else to_char(x.start_time, 'FMHH12:MI am') end,
        x.hours, x.passengers, coalesce(x.pickup_address, '?'), coalesce(x.dropoff_address, '?'));
      v_cents := v_cents || jsonb_build_array(x.c_total);
    end if;
  end loop;
  if cardinality(v_lines) = 0 then return p_out; end if;
  return jsonb_set(jsonb_set(p_out, '{item,detail}', to_jsonb(concat_ws(E'\n\n', p_out #>> '{item,detail}',
      E'OUR RECORDS OF THEIR INVOICE OR CHAUFFEUR BOOKING (read just now; no tool of yours shows them, so never say that we can''t find them):\n' || array_to_string(v_lines, E'\n')))),
      '{item,amounts}', (select coalesce(jsonb_agg(distinct a), '[]'::jsonb) from jsonb_array_elements(v_cents) a where jsonb_typeof(a) = 'number' and a::text::bigint > 0));
exception when others then
  raise warning 'agent_invoice_facts: %', sqlerrm; return p_out;
end $$;
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, 'app.agent_known_answers(r)', 'app.agent_invoice_facts(app.agent_known_answers(r))');

-- 4. every owner who stops is with Sales ----------------------------------------------------------------------------------------------------
-- nobody writes to this owner by itself. Unlike app.owner_steps_quiet, an owner with no sign-in, or with only a phone, is still followed up.
create function app.owner_chase_never(o owners) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_keys text[] := app.convo_person('o:' || o.id);
begin
  if cardinality(v_keys) = 0 or coalesce(o.is_test, false) or app.convo_person_only('o:' || o.id) or app.agent_leaves(v_keys) then return true; end if;
  o.user_id := coalesce(o.user_id, o.id); o.email := coalesce(nullif(btrim(o.email), ''), 'none@none.invalid');
  return app.owner_steps_quiet(o);
end $$;
-- the follow-ups this turn of the owner had: how many, and the last one
create function app.owner_chase_tries(p_owner uuid, p_since timestamptz, out n integer, out last_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(*)::integer, max(e.created_at) from agent_escalations e
   where e.source = 'routine' and e.source_ref like 'chase:o:' || p_owner || '@%' and e.status <> 'cancelled' and coalesce(e.outcome, '') not like 'Agents are paused%' and e.created_at >= p_since
$$;
create function app.owner_chase(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  st program_settings := app.settings(); v_days integer[] := st.owner_chase_days; r record; o owners; t jsonb; x jsonb; k record; n integer := 0; v_keys text[]; v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
  v_base timestamptz; v_gap integer; v_had uuid[] := '{}';
begin
  if v_hour < 9 or v_hour >= 20 or not st.owner_stage_enabled or cardinality(v_days) = 0 then return 0; end if;
  for r in select p.* from owner_pipeline p where p.finished_at is null order by coalesce(p.turn_since, p.stage_since), p.vehicle_id loop
    exit when n >= 3;   -- the rest in the next hours
    continue when r.owner_id = any (v_had);   -- one car of an owner at a time
    begin
      t := app.owner_stage_track(r.vehicle_id); x := app.owner_stage_next(t);
      continue when x is null or x ->> 'who' is distinct from 'owner' or (t ->> 'appointment_at')::timestamptz >= p_now - interval '1 day';
      select * into o from owners where id = r.owner_id;
      continue when app.owner_chase_never(o);
      v_had := v_had || r.owner_id;
      v_base := coalesce(r.turn_since, r.stage_since);
      select * into k from app.owner_chase_tries(o.id, v_base);
      continue when k.n >= cardinality(v_days);
      v_gap := v_days[k.n + 1] - case when k.n = 0 then 0 else v_days[k.n] end;
      continue when app.local_date(p_now) - app.local_date(coalesce(k.last_at, v_base)) < greatest(v_gap, 1);
      v_keys := app.convo_person('o:' || o.id);
      continue when app.agent_has_item(v_keys, p_now)
        or greatest(r.last_nudge_at, r.last_reminder_at) > p_now - interval '24 hours'
        or exists (select 1 from messages m where m.owner_id = o.id and m.created_at > p_now - interval '24 hours')
        or exists (select 1 from phone_threads h join phone_activity a on a.thread_id = h.id where 't:' || app.person_phone(h.number) = any (v_keys) and a.started_at > p_now - interval '24 hours');
      if app.agent_enqueue('sales', 'routine', 'chase:o:' || o.id || '@' || to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD'), 'Follow up a car owner: ' || (x ->> 'label'),
           concat_ws(E'\n', format('Do this as your brief says under CHASE, for an OWNER WHO STOPPED: they put their %s with us and one step of theirs is open. You close it.', t ->> 'name'),
             format('Conversation: o:%s (message_thread, reply_message). This is follow-up %s of %s%s.', o.id, k.n + 1, cardinality(v_days), case when k.n + 1 = cardinality(v_days) then ', the last one: ask for a yes or a no' else '' end),
             format('Their open step since %s: %s.%s%s', app.fmt_date(v_base), x ->> 'action', coalesce(' Why: ' || (x ->> 'why'), ''), coalesce(' To bring: ' || (x ->> 'bring'), '')),
             'Where they do it: carmacars.ca' || (x ->> 'path'),
             case when o.user_id is null then 'They have no sign-in yet: they cannot open that page. Ask for the email address they want to use.' end), null, 3) is not null then n := n + 1; end if;
    exception when others then raise warning 'owner_chase %: %', r.vehicle_id, sqlerrm;   -- one car never stops the others
    end;
  end loop;
  return n;
end $$;

-- a person hears of it when Sales used every follow-up, and then in the queue of Sales
select pg_temp.patch_fn('app.owner_stage_sweep()'::regprocedure, '  v_mine boolean;', '  v_mine boolean; v_sold boolean;');
select pg_temp.patch_fn('app.owner_stage_sweep()'::regprocedure, '      continue when (t ->> ''appointment_at'')::timestamptz >= now() - interval ''1 day'';',
'      continue when (t ->> ''appointment_at'')::timestamptz >= now() - interval ''1 day'';
      -- 8023: the Sales agent follows up first
      v_sold := not app.owner_chase_never(o);
      continue when v_sold and cardinality(st.owner_chase_days) > 0 and exists (select 1 from agent_roles g where g.role = ''sales'' and g.enabled and g.user_id is not null)
        and (select y.n < cardinality(st.owner_chase_days) or y.last_at > now() - make_interval(days => greatest(st.owner_stage_stall_days, 1)) from app.owner_chase_tries(o.id, coalesce(r.turn_since, r.stage_since)) y);');
select pg_temp.patch_fn('app.owner_stage_sweep()'::regprocedure, 'when v_sales is not null then ''sales'' when', 'when v_sales is not null or not v_mine and v_sold then ''sales'' when');

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, '  -- 8011 (REQ-1559)
  begin', '  -- 8023 (REQ-1564): once an hour the car owners who stopped; work handed on that nobody took
  begin
    v_id := app.job_claim(''owner-chase'', to_char(p_now at time zone ''America/Toronto'', ''YYYY-MM-DD HH24''));
    if v_id is not null then perform app.job_succeed(v_id, jsonb_build_object(''items'', app.owner_chase(p_now))); end if;
    perform app.agent_handoffs_check(p_now);
  exception when query_canceled or others then raise warning ''owner_chase: %'', sqlerrm;
  end;

  -- 8011 (REQ-1559)
  begin');

-- REQ-1558: a customer read "Agent wrote to you": the first word of an agent's account. Who wrote, for a customer: a person's first name; an agent's
-- own name once "Customers see this name" is ticked, and before that nobody in particular (the caller's own word for the team).
create function app.sender_for_customer(p_user uuid) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when lower(u.email) like 'agent-%@agents.invalid' then (select r.name from agent_roles r where r.user_id = u.id and r.name_shown order by r.role limit 1)
              else nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), '') end from users u where u.id = p_user $$;
select pg_temp.patch_fn('app.ntf_payload_0033(text,app_events,jsonb)'::regprocedure, $o$nullif(split_part(btrim(coalesce(app.sent_by_line(m.sent_by), '')), ' ', 1), '')$o$, 'app.sender_for_customer(m.sent_by)');
select pg_temp.patch_fn('app.ntf_payload_pre0193(text,app_events,jsonb)'::regprocedure, $o$nullif(split_part(btrim(coalesce((select u.full_name from users u where u.id = m.sent_by), '')), ' ', 1), '')$o$, 'app.sender_for_customer(m.sent_by)');
select pg_temp.patch_fn('app.booking_thread(uuid)'::regprocedure, $o$nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), '')$o$, 'app.sender_for_customer(m.sent_by)');

do $$
declare f regprocedure;
begin
  foreach f in array array['app.sender_for_customer(uuid)', 'app.agent_role_now(text,text)', 'app.agent_handoffs_check(timestamptz)', 'app.agent_invoice_facts(jsonb)', 'app.owner_chase_never(owners)', 'app.owner_chase_tries(uuid,timestamptz)', 'app.owner_chase(timestamptz)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
