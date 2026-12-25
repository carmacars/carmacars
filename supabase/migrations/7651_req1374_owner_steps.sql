-- 7651 (REQ-1374; the owner, Dec 25 2026): car owners get through onboarding without a salesperson.
-- "Car owners shouldn't need so much salespeople involvement. Ai agents and very clear emails and pages should help guide
-- them through what they need to do and all of their questions"
-- Seen live Dec 25: an owner got up to three "next step" cards that counted differently (2 of 6, 5 of 9); after the first
-- email about a step nothing reminded them (only staff could press Nudge); an application waited weeks for its terms with no
-- alert past the first To do, and a Turo-only car had no alert at all; people who only list a car got renter sale emails.
--   1. one list        owner_stage_defs says each step to the owner as a thing to do (owner_label) and why (owner_why);
--                      app.owner_stage_track gives both, the sign-first step as "meanwhile" while we approve the terms,
--                      the next step after this one, and whether we are past the time we promised (late)
--   2. one next step   app.owner_stage_next picks the one thing to do now, for the page, the emails and the agents
--   3. reminders       app.owner_step_remind: the owner is reminded by itself on owner_step_reminder_days (2, 5 and 10) of a
--                      step that waits on them, one email a day at most, 9 to 6; never someone who asked us to stop
--   4. our own delays  a step that waits on CarmaCars alerts after its promise (promise_days); one that waits on the owner
--                      reaches a person only after the reminders, with what is done and what was sent
--   5. questions       server_msg_owner auto_answer and server_owner_email_answer: the site's own answer (web
--                      features/owner-help) or the owner's next step; anything else goes to a person as before
--   6. marketing       app.owner_only_email: who lists a car and never rented gets no renter marketing
--   7. connector       owner_next_step (read only)
-- The steps already waiting when this is applied start their reminder clock then: applying it writes to nobody.
-- No applied migration is edited. SCHEMA_MARKER 7654 stays the highest.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7651: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the steps in the owner's words
update owner_stage_defs d set owner_label = x.l, owner_why = x.w, promise_days = x.p
  from (values
    ('application', 'Finish your application', 'We need your details and the car''s to check it can join.', 1),
    ('terms', 'We check your car and set its terms', 'You see the exact fees and your share before you agree to anything for this car.', 1),
    ('incorporate', 'Set up your corporation', 'On this route the car is leased to CarmaCars by a corporation you own.', 3),
    ('agreements', 'Sign your agreements', 'They set out the fees, your share and who is responsible for what. The car cannot join before they are signed.', 1),
    ('documents', 'Upload your documents', 'ServiceOntario and the insurer ask for them.', 1),
    ('transfer', 'Go to ServiceOntario', 'The registration has to change before the car can go on our commercial insurance.', 3),
    ('registration', 'Upload the new ownership permit', 'It proves the change is done, so we can insure the car.', 1),
    ('fleet_policy', 'We add your car to our insurance', 'Keep your own insurance until we confirm in writing.', 2),
    ('inspection', 'We inspect and photograph your car', 'Renters see these photos, and they record the car''s condition before its first trip.', 3),
    ('listed', 'We put your car on the website', 'After this, bookings can start.', 1)) x(c, l, w, p)
 where d.code = x.c;
update owner_stage_defs set where_text = 'At the CarmaCars office, {{company_address}}.',
       owner_action = 'We contact you to book a time. Bring the car, clean inside, with both keys.' where code = 'inspection';

update owner_pipeline set turn_since = stage_since;

-- ================================================================ 2. the track says it to the owner, and one next step
-- While we set the terms, the owner can already complete the profile and sign the main agreement (sign first, 3800).
create function app.owner_stage_meanwhile(p_sign jsonb, p_code text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_code = 'terms' and (app.settings()).owner_sign_first then (
    select case when x ->> 'code' = 'profile'
             then jsonb_build_object('code', 'profile', 'label', 'Complete your profile', 'href', '/owner/account', 'expected', 'About 3 minutes',
                    'why', 'Your main agreement is filled in from it. ' || (x ->> 'label') || '.')
             else jsonb_build_object('code', 'sign', 'label', 'Read and sign your main agreement', 'href', '/owner/sign', 'expected', 'About 10 minutes, on screen',
                    'why', 'You can do it now, while we check your car. It does not set this car''s fees: those come on the car''s own schedule, which you confirm after you see them.') end
      from jsonb_array_elements(coalesce(p_sign, '[]'::jsonb)) with ordinality y(x, n)
     where x ->> 'who' = 'owner' and x ->> 'code' in ('profile', 'master', 'title_holding') order by n limit 1) end
$$;
-- past the time we promised, in business days
create function app.owner_stage_late(p_since timestamptz, p_code text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.today() > app.add_business_days(app.local_date(p_since), (select promise_days from owner_stage_defs where code = p_code)), false)
$$;
select pg_temp.patch_fn('app.owner_stage_track(uuid)'::regprocedure,
  $o$'owner_text', d.owner_action, 'staff_text', d.staff_action);$o$,
  $n$'owner_text', d.owner_action, 'staff_text', d.staff_action, 'owner_label', coalesce(d.owner_label, d.label), 'owner_why', d.owner_why);$n$);
select pg_temp.patch_fn('app.owner_stage_track(uuid)'::regprocedure,
  $o$then d.where_text end$o$, $n$then replace(d.where_text, '{{company_address}}', coalesce(st.company_address, 'Toronto')) end$n$);
select pg_temp.patch_fn('app.owner_stage_track(uuid)'::regprocedure,
  $o$    'stage_since', pl.stage_since,$o$,
  $n$    'meanwhile', app.owner_stage_meanwhile(v_sign, v_current ->> 'code'),
    'after', (select x ->> 'owner_label' from jsonb_array_elements(v_stages) with ordinality y(x, n) where x ->> 'state' = 'todo' order by n limit 1),
    'late', v_current ->> 'actor' <> 'owner' and pl.stage = v_current ->> 'code' and app.owner_stage_late(coalesce(pl.turn_since, pl.stage_since), pl.stage),
    'reminders', coalesce(pl.reminders, 0), 'last_reminder_at', pl.last_reminder_at,
    'turn_since', coalesce(pl.turn_since, pl.stage_since),
    'stage_since', pl.stage_since,$n$);
-- the witnessed forms are signed on the Documents page, not with the agreements
select pg_temp.patch_fn('app.owner_stage_track(uuid)'::regprocedure,
  $o$then '/owner/sign/forms/' || v.id else '/owner/sign' end),$o$,
  $n$then '/owner/sign/forms/' || v.id
                         when jsonb_array_length(v_sign) = 0 and coalesce(v_ck ->> 'signatures', '') <> 'open' and coalesce(v_ck ->> 'witnessed_forms', '') = 'open' then '/owner/documents#ow-wit'
                         else '/owner/sign' end),$n$);
-- the clock of whose turn it is starts again when the step passes from one to the other, and so does its alert
select pg_temp.patch_fn('app.owner_stage_refresh(uuid, boolean)'::regprocedure,
  $o$             stalled_stage = case when pl.stage is distinct from v_stage then null else stalled_stage end,$o$,
  $n$             turn_since = case when v_moved then now() else coalesce(turn_since, stage_since) end,
             stalled_stage = case when v_moved then null else stalled_stage end,$n$);

-- The one thing to do now for a car: the owner's current step, else what they can do meanwhile, else what we are doing.
create function app.owner_stage_next(t jsonb) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when t is null or t ->> 'stage' is null then null
    when t ->> 'actor' = 'owner' then jsonb_build_object('who', 'owner', 'step', t ->> 'stage', 'label', t #>> '{current,owner_label}',
      'action', coalesce(t #>> '{current,action,owner,label}', t #>> '{current,owner_text}'), 'why', t #>> '{current,owner_why}',
      'expected', t #>> '{current,expected}', 'bring', t #>> '{current,bring}', 'where', t #>> '{current,where}',
      -- an appointment or a visit is recorded on the car's page; everything else opens its own page
      'path', case when coalesce(t #>> '{current,action,owner,href}', '') ~ '^/' then t #>> '{current,action,owner,href}'
                   else '/owner/vehicles/' || (t ->> 'vehicle_id') || '#stages' end)
    when jsonb_typeof(t -> 'meanwhile') = 'object' then jsonb_build_object('who', 'owner', 'step', 'meanwhile:' || (t #>> '{meanwhile,code}'),
      'label', t #>> '{meanwhile,label}', 'action', t #>> '{meanwhile,label}', 'why', t #>> '{meanwhile,why}',
      'expected', t #>> '{meanwhile,expected}', 'bring', null, 'where', null, 'path', t #>> '{meanwhile,href}')
    else jsonb_build_object('who', 'carmacars', 'step', t ->> 'stage', 'label', t #>> '{current,owner_label}', 'action', t #>> '{current,owner_text}',
      'why', t #>> '{current,owner_why}', 'expected', t #>> '{current,expected}', 'bring', null, 'where', null,
      'path', '/owner/vehicles/' || (t ->> 'vehicle_id') || '#stages') end
$$;

create or replace function app.owner_stage_payload(t jsonb, o owners, p_base text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('owner_id', o.id, 'vehicle_id', t ->> 'vehicle_id', 'first_name', app.owner_stage_first_name(o), 'vehicle_name', t ->> 'name',
    'stage_label', n ->> 'label', 'step_number', ((t ->> 'done')::integer + 1)::text, 'step_total', t ->> 'total',
    'action_text', n ->> 'action', 'why_text', coalesce(n ->> 'why', ''),
    'has_bring', coalesce(n ->> 'bring', '') <> '', 'bring_text', coalesce(n ->> 'bring', ''),
    'has_where', coalesce(n ->> 'where', '') <> '', 'where_text', coalesce(n ->> 'where', ''),
    'has_after', coalesce(t ->> 'after', '') <> '' and n ->> 'step' = t ->> 'stage', 'after_text', coalesce(t ->> 'after', ''),
    'expected', coalesce(n ->> 'expected', ''),
    'blockers_text', coalesce((select string_agg(x #>> '{}', E'\n') from jsonb_array_elements(t #> '{current,blockers}') x), ''),
    'has_blockers', t ->> 'actor' = 'owner' and jsonb_array_length(coalesce(t #> '{current,blockers}', '[]'::jsonb)) > 0,
    'stage_url', p_base || case when n ->> 'step' like 'meanwhile:%' then n ->> 'path' else '/owner/vehicles/' || (t ->> 'vehicle_id') || '#stages' end)
  from app.owner_stage_next(t) n
$$;
-- Nudge never tells an owner to act on a step that waits on us
select pg_temp.patch_fn('app.owner_stage_do(uuid, jsonb)'::regprocedure,
  $o$    if t ->> 'stage' is null then raise exception 'Nothing is left to do for this car' using errcode = '23514'; end if;$o$,
  $n$    if t ->> 'stage' is null then raise exception 'Nothing is left to do for this car' using errcode = '23514'; end if;
    if app.owner_stage_next(t) ->> 'who' <> 'owner' then raise exception 'This step waits on CarmaCars, not on the owner: %', t #>> '{current,staff_text}' using errcode = '23514'; end if;$n$);

-- ================================================================ 3. reminders by themselves
-- An owner nothing automatic is sent to about their steps: they asked us to stop, their lead was closed, or no way to reach them.
create function app.owner_steps_quiet(o owners) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select o.user_id is null or nullif(btrim(coalesce(o.email, '')), '') is null or app.email_suppressed(o.email, false)
      or exists (select 1 from leads l where (l.owner_id = o.id or lower(btrim(l.email)) = lower(btrim(o.email))
                                              or (app.phone_key(o.phone) is not null and app.phone_key(l.phone) = app.phone_key(o.phone)))
                   and (l.do_not_contact_at is not null or (l.merged_into is null and coalesce(l.closed_reason, '') not like 'The form was sent%' and l.kind in ('owner_program', 'owner_recruit') and l.status in ('closed', 'spam') and coalesce(l.updated_at, l.created_at) >= o.created_at - interval '1 day')))
$$;

create function app.owner_step_remind(p_vehicle uuid, p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pl owner_pipeline;
  o owners;
  t jsonb;
  n jsonb;
  st program_settings := app.settings();
begin
  select * into pl from owner_pipeline where vehicle_id = p_vehicle and finished_at is null for update;
  if pl.vehicle_id is null then return 'none'; end if;
  t := app.owner_stage_track(p_vehicle);
  n := app.owner_stage_next(t);
  if n is null or n ->> 'who' <> 'owner' then
    if pl.remind_step is not null then update owner_pipeline set remind_step = null, remind_since = null, reminders = 0 where vehicle_id = p_vehicle; end if;
    return 'not theirs';
  end if;
  if coalesce(pl.turn_since, pl.stage_since) < st.owner_step_reminders_from then return 'old'; end if;
  if pl.remind_step is distinct from n ->> 'step' then
    update owner_pipeline set remind_step = n ->> 'step', remind_since = p_now, reminders = 0 where vehicle_id = p_vehicle;
    return 'started';
  end if;
  if not st.owner_stage_enabled or pl.reminders >= cardinality(st.owner_step_reminder_days) then return 'done'; end if;
  if app.local_date(p_now) - app.local_date(pl.remind_since) < st.owner_step_reminder_days[pl.reminders + 1] then return 'not due'; end if;
  -- a visit is booked: nothing to remind them of before its day is over
  if (t ->> 'appointment_at')::timestamptz >= p_now - interval '1 day' then return 'booked'; end if;
  -- each reminder keeps its distance from the one before, also when it had to wait: a car's first one from the owner's last, whichever car that was for
  if app.local_date(p_now) - app.local_date((select max(x.last_reminder_at) from owner_pipeline x where x.owner_id = pl.owner_id and (pl.reminders = 0 or x.vehicle_id = pl.vehicle_id)))
     < st.owner_step_reminder_days[pl.reminders + 1] - (case when pl.reminders = 0 then 0 else st.owner_step_reminder_days[pl.reminders] end) then return 'not due'; end if;
  -- one set of reminders for a step, on one of the owner's cars: another car gets its own only when its step began after that set
  if exists (select 1 from owner_pipeline x where x.owner_id = pl.owner_id and x.vehicle_id <> pl.vehicle_id and x.finished_at is null and x.remind_step = pl.remind_step
              and case when x.reminders >= cardinality(st.owner_step_reminder_days) then pl.remind_since <= x.last_reminder_at
                       else x.reminders > pl.reminders or (x.reminders = pl.reminders and x.vehicle_id < pl.vehicle_id) end
              -- a car whose visit is booked gets none now, so it does not hold up the others
              and coalesce((app.owner_stage_track(x.vehicle_id) ->> 'appointment_at')::timestamptz, '-infinity') < p_now - interval '1 day') then return 'shared'; end if;
  if extract(hour from p_now at time zone 'America/Toronto') not between 9 and 17 then return 'hours'; end if;
  -- one email a day to an owner, however many cars; and never on top of a person's own nudge
  if exists (select 1 from owner_pipeline x where x.owner_id = pl.owner_id and greatest(x.last_reminder_at, x.last_nudge_at) > p_now - interval '23 hours') then return 'today'; end if;
  select * into o from owners where id = pl.owner_id;
  if app.owner_steps_quiet(o) then return 'quiet'; end if;
  perform app.ntf_emit('owner_stage_nudge', 'owner', o.id, 'r' || p_vehicle || ':' || (n ->> 'step') || ':' || extract(epoch from pl.remind_since)::bigint || ':' || (pl.reminders + 1),
    app.owner_stage_payload(t, o, rtrim(coalesce(st.notify_base_url, 'https://carmacars.ca'), '/')) || jsonb_build_object('agent', 'CarmaCars'));
  update owner_pipeline set reminders = reminders + 1, last_reminder_at = p_now where vehicle_id = p_vehicle;
  return 'sent';
end $$;

-- ================================================================ 4. the sweep: reminders first, a person after them; our own delays at once
create function app.owner_stage_record(t jsonb) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select format('Done so far: %s. Reminders sent: %s%s.',
    coalesce((select string_agg(x ->> 'label', ', ') from jsonb_array_elements(t -> 'stages') x where x ->> 'state' = 'done'), 'nothing yet'),
    coalesce(t ->> 'reminders', '0'), coalesce(' (last ' || app.fmt_date((t ->> 'last_reminder_at')::timestamptz) || ')', ''))
$$;
create or replace function app.owner_stage_sweep() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  st program_settings := app.settings();
  n integer := 0;
  v_stalled integer := 0;
  v_reminded integer := 0;
  t jsonb;
  x jsonb;
  o owners;
  v_task uuid;
  v_sales uuid;
  v_mine boolean;
begin
  for r in select v.id from vehicles v join vehicle_onboardings ob on ob.vehicle_id = v.id
            where v.status in ('onboarding', 'ready_to_list') and ob.status not in ('declined', 'withdrawn', 'enrolled')
              and not exists (select 1 from owner_pipeline p where p.vehicle_id = v.id)
           union
           select p.vehicle_id from owner_pipeline p where p.finished_at is null loop
    begin
      perform app.owner_stage_refresh(r.id);
      if app.owner_step_remind(r.id) = 'sent' then v_reminded := v_reminded + 1; end if;
      n := n + 1;
    exception when others then
      insert into audit_log (action, entity_table, entity_id, after) values ('owner_stage_refresh_failed', 'vehicles', r.id::text, jsonb_build_object('error', left(sqlerrm, 300)));
    end;
  end loop;
  if not st.owner_stage_enabled then return jsonb_build_object('cars', n, 'stalled', 0, 'reminded', 0); end if;
  for r in select p.* from owner_pipeline p where p.finished_at is null and p.stalled_stage is distinct from p.stage loop
    t := app.owner_stage_track(r.vehicle_id);
    continue when t is null or t ->> 'stage' is null;
    x := app.owner_stage_next(t);
    v_mine := t ->> 'actor' <> 'owner';
    select * into o from owners where id = r.owner_id;
    if v_mine then
      -- ours: the moment we are past what we promised
      continue when not coalesce((t ->> 'late')::boolean, false);
    else
      -- theirs: a person steps in only once every reminder went and the stall days passed after the last one
      -- (or, for an owner nothing automatic goes to, after the stall days)
      continue when (t ->> 'appointment_at')::timestamptz >= now() - interval '1 day';
      continue when not ((app.owner_steps_quiet(o) or coalesce(r.turn_since, r.stage_since) < st.owner_step_reminders_from) and app.today() - app.local_date(coalesce(r.turn_since, r.stage_since)) >= st.owner_stage_stall_days)
        and not (r.reminders >= cardinality(st.owner_step_reminder_days) and app.today() - app.local_date(r.last_reminder_at) >= st.owner_stage_stall_days);
    end if;
    perform app.ntf_emit('staff_owner_stage_stalled', 'owner', o.id, 'stall:' || r.vehicle_id || ':' || r.stage, jsonb_build_object('owner_id', o.id, 'vehicle_id', r.vehicle_id,
      'owner_name', t ->> 'owner_name', 'vehicle_name', t ->> 'name', 'stage_label', t #>> '{current,label}', 'days', (app.today() - app.local_date(coalesce(r.turn_since, r.stage_since)))::text,
      'waits_on', case t ->> 'actor' when 'owner' then 'the owner' when 'sales' then 'Sales' when 'fleet' then 'Fleet' else 'an Admin' end,
      'next_step', coalesce(t #>> '{current,staff_text}', ''),
      'salesperson', coalesce((select u.full_name from users u where u.id = o.recruited_by), 'nobody (CarmaCars)')));
    v_sales := case when not v_mine and app.user_va_has(o.recruited_by, 'sales') then o.recruited_by end;
    v_task := app.raise_task(p_type => 'owner_stage_stalled',
      p_title => format(case when v_mine then 'We are late, %s days: %s, %s' else 'Stalled %s days: %s, %s' end, app.today() - app.local_date(coalesce(r.turn_since, r.stage_since)), t #>> '{current,label}', t ->> 'name'),
      p_detail => case when v_mine
        then format('%s has waited on CarmaCars in "%s" since %s. Next: %s. %s', t ->> 'owner_name', t #>> '{current,label}', app.fmt_date(coalesce(r.turn_since, r.stage_since)), t #>> '{current,staff_text}', app.owner_stage_record(t))
        else format('%s has not done "%s" since %s. %s Do not ask them for anything already done.%s', t ->> 'owner_name', x ->> 'action', app.fmt_date(coalesce(r.turn_since, r.stage_since)), app.owner_stage_record(t),
                    case when app.owner_steps_quiet(o) then ' Nothing automatic is sent to them (they asked us to stop, their lead was closed, or they have no sign-in): read their history before any contact.'
                         else ' Read their messages first, then call with the step''s call script on the Owner pipeline.' end) end,
      p_vehicle => r.vehicle_id, p_owner => o.id, p_related_table => 'owner_pipeline',
      p_queue => case when v_sales is not null then 'sales' when t ->> 'actor' = 'fleet' then 'fleet' else 'admin' end,
      p_priority => 'high', p_dedupe => 'owner_stage_stalled:' || r.vehicle_id || ':' || r.stage);
    if v_sales is not null then update tasks set assigned_to = v_sales where id = v_task and assigned_to is null; end if;
    update owner_pipeline set stalled_stage = r.stage, stalled_at = now() where vehicle_id = r.vehicle_id;
    v_stalled := v_stalled + 1;
  end loop;
  -- an application the tracker does not follow (a Turo-only car) that waits for its terms past 1 business day
  update tasks k set status = 'done', completed_at = now(), completion_note = 'Closed by itself: the application was answered'
   where k.task_type = 'owner_stage_stalled' and k.dedupe_key = 'owner_stage_stalled:' || k.vehicle_id || ':intake' and k.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from vehicle_onboardings ob where ob.vehicle_id = k.vehicle_id and ob.status = 'intake');
  for r in select v.id, v.owner_id, ob.created_at, ow.legal_name, ow.corporation_name from vehicles v
             join vehicle_onboardings ob on ob.vehicle_id = v.id join owners ow on ow.id = v.owner_id
            where ob.status = 'intake' and v.status = 'onboarding' and not coalesce(v.is_sample, false) and not coalesce(ow.is_test, false)
              and coalesce(ow.kind, 'program') = 'program' and coalesce(v.supply_type::text, 'program_owner') = 'program_owner' and not app.owner_stage_applies(v.id)
              and app.owner_stage_late(ob.created_at, 'terms')
              and not exists (select 1 from tasks k where k.dedupe_key = 'owner_stage_stalled:' || v.id || ':intake' and k.created_at > now() - interval '7 days') loop
    perform app.raise_task(p_type => 'owner_stage_stalled', p_title => format('We are late, %s days: terms of the %s', app.today() - app.local_date(r.created_at), app.vehicle_name(r.id)),
      p_detail => format('%s applied on %s and was told 1 business day. Approve or decline the car on the owner''s page.', coalesce(r.corporation_name, r.legal_name), app.fmt_date(r.created_at)),
      p_vehicle => r.id, p_owner => r.owner_id, p_related_table => 'vehicle_onboardings', p_queue => 'admin', p_priority => 'high',
      p_dedupe => 'owner_stage_stalled:' || r.id || ':intake');
    v_stalled := v_stalled + 1;
  end loop;
  return jsonb_build_object('cars', n, 'stalled', v_stalled, 'reminded', v_reminded);
end $$;
update task_rules set description = 'A step of an owner''s car waits too long (4511, REQ-1374): on CarmaCars past what we promised (do it now), or on the owner after every automatic reminder (call them, with what is already done). Closed by itself when the step moves.'
 where task_type = 'owner_stage_stalled';

-- ================================================================ 5. where an owner is, for the answers and the agents
create function app.owner_next_step(p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare o owners;
begin
  select * into o from owners where id = p_owner;
  if o.id is null then raise exception 'Owner not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('owner_id', o.id, 'first_name', app.owner_stage_first_name(o), 'has_sign_in', o.user_id is not null,
    'automatic_reminders', not app.owner_steps_quiet(o),
    'cars', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'car', app.vehicle_name(v.id),
        'step', (t ->> 'done')::integer + 1, 'steps', (t ->> 'total')::integer,
        'waits_on', case when t ->> 'actor' = 'owner' then 'owner' else 'carmacars' end, 'since', t ->> 'turn_since', 'late', coalesce((t ->> 'late')::boolean, false),
        'next', app.owner_stage_next(t), 'after', t ->> 'after',
        'done', (select coalesce(jsonb_agg(x ->> 'label'), '[]'::jsonb) from jsonb_array_elements(t -> 'stages') x where x ->> 'state' = 'done'),
        'blockers', coalesce(t #> '{current,blockers}', '[]'::jsonb), 'reminders', t -> 'reminders', 'last_reminder_at', t -> 'last_reminder_at')
        order by (app.owner_stage_next(t) ->> 'who' = 'owner') desc, v.created_at)
      from vehicles v cross join lateral app.owner_stage_track(v.id) t
     where v.owner_id = o.id and app.owner_stage_applies(v.id) and t ->> 'stage' is not null
       and not exists (select 1 from owner_pipeline p where p.vehicle_id = v.id and p.finished_at is not null)), '[]'::jsonb),
    -- applications the tracker does not follow (Turo-only): only that they wait on us
    'waiting_for_terms', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'car', app.vehicle_name(v.id), 'since', ob.created_at, 'late', app.owner_stage_late(ob.created_at, 'terms')) order by v.created_at)
      from vehicles v join vehicle_onboardings ob on ob.vehicle_id = v.id
     where v.owner_id = o.id and ob.status = 'intake' and v.status = 'onboarding' and not app.owner_stage_applies(v.id)), '[]'::jsonb),
    'live_cars', (select count(*) from vehicles v where v.owner_id = o.id and v.status in ('available', 'on_rent', 'cleaning', 'ready_to_list')));
end $$;

-- The same in a few plain sentences: no amounts, no promise, one link.
create function app.owner_next_words(p_owner uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  d jsonb := app.owner_next_step(p_owner);
  c jsonb := d #> '{cars,0}';
  n jsonb := d #> '{cars,0,next}';
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  if n is null then
    if jsonb_array_length(d -> 'waiting_for_terms') > 0 then
      return format('Your %s is with our team: we are checking it and setting its terms. There is nothing for you to do now. We email you when they are ready.', d #>> '{waiting_for_terms,0,car}')
             || case when (d #>> '{waiting_for_terms,0,late}')::boolean then ' It is taking longer than we said, and the team has been alerted.' else '' end;
    end if;
    return null;
  end if;
  if n ->> 'who' = 'owner' then
    return format(E'Your next step for the %s (step %s of %s): %s. %s\nIt takes: %s.%s\nOpen it here: %s%s', c ->> 'car', c ->> 'step', c ->> 'steps', rtrim(n ->> 'action', '.'), coalesce(n ->> 'why', ''),
      lower(left(n ->> 'expected', 1)) || substr(n ->> 'expected', 2), coalesce(E'\nBring: ' || nullif(n ->> 'bring', ''), ''), v_base, n ->> 'path');
  end if;
  return format('Your %s is at step %s of %s: %s. There is nothing for you to do now. We email you as soon as it is your turn.', c ->> 'car', c ->> 'step', c ->> 'steps', lower(left(n ->> 'label', 1)) || substr(n ->> 'label', 2))
         || case when (c ->> 'late')::boolean then ' It is taking longer than we said, and the team has been alerted.' else '' end;
end $$;

-- An automatic answer in the owner's Messages: the site's own answer, or their next step. Never over a person who is talking
-- with them, five a day at most; a question with no sure answer stays unanswered here and goes to a person, as before.
select pg_temp.patch_fn('public.server_msg_owner(uuid, text, jsonb)'::regprocedure,
  $o$  elsif p_call = 'typing' then$o$,
  $n$  elsif p_call = 'auto_answer' then
    v_body := app.owner_auto_answer(o.id, p);
    if v_body is null then return jsonb_build_object('answered', false); end if;
    insert into messages (direction, channel, subject, body, to_address, user_id, owner_id, status)
    values ('outbound', 'portal', 'An automatic answer from CarmaCars', v_body, o.email, o.user_id, o.id, 'delivered');
    return jsonb_build_object('answered', true);
  elsif p_call = 'typing' then$n$);
create function app.owner_auto_answer(p_owner uuid, p jsonb) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v text;
begin
  if exists (select 1 from messages m where m.owner_id = p_owner and m.renter_id is null and m.direction = 'outbound' and m.sent_by is not null and m.occurred_at > now() - interval '2 hours')
     or (select count(*) from messages m where m.owner_id = p_owner and m.direction = 'outbound' and m.channel = 'portal' and m.sent_by is null
          and m.subject = 'An automatic answer from CarmaCars' and m.occurred_at > now() - interval '1 day') >= 5 then return null; end if;
  -- an earlier message still waits for a person: an answer to this one would take it off the staff's waiting list
  if (select count(*) > 1 or min(i.at) < now() - interval '10 minutes' from app.msg_items_raw('o:' || p_owner, 60) i
       where i.dir = 'in' and i.at > coalesce((select max(x.at) from app.msg_items_raw('o:' || p_owner, 60) x where x.dir = 'out'), '-infinity'::timestamptz)) then return null; end if;
  v := case when coalesce((p ->> 'next')::boolean, false) then app.owner_next_words(p_owner) else nullif(btrim(left(p ->> 'answer', 1500)), '') end;
  return v || E'\n\nThis is an automatic answer. If it is not what you need, write back and a person will help you.';
end $$;
-- The same by email, to the owner's own address on file only.
create function app.owner_email_answer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  v text;
begin
  select * into o from owners x where lower(btrim(x.email)) = lower(btrim(coalesce(p ->> 'email', ''))) and coalesce(x.kind, 'program') = 'program'
    and x.user_id is not null order by x.created_at limit 1;
  if o.id is null then return jsonb_build_object('owner', false, 'answered', false); end if;
  if not (coalesce((p ->> 'next')::boolean, false) or nullif(btrim(coalesce(p ->> 'answer', '')), '') is not null) or app.email_suppressed(o.email, false) then
    return jsonb_build_object('owner', true, 'answered', false);
  end if;
  -- a reply: only to one of our onboarding emails, never to what a person wrote or a subject of their own
  if nullif(btrim(coalesce(p ->> 're', '')), '') is not null and not exists (select 1 from messages m where m.direction = 'outbound' and m.channel = 'email' and m.sent_by is null
       and m.template_code in ('owner_account_created', 'owner_agreement_ready', 'owner_agreement_signed', 'owner_agreement_to_sign', 'owner_application_approved', 'owner_application_info_requested',
         'owner_application_received', 'owner_form_approved', 'owner_master_agreement_ready', 'owner_onboarding_steps', 'owner_sign_reminder', 'owner_stage_nudge', 'owner_stage_your_turn')
       and lower(btrim(m.to_address)) = lower(btrim(o.email)) and lower(btrim(m.subject)) = lower(btrim(p ->> 're'))) then
    return jsonb_build_object('owner', true, 'answered', false);
  end if;
  -- one answer an email: it can reach us by both inboxes
  if exists (select 1 from app_events e where e.dedupe_key = 'renter_auto_reply_email:' || md5('auto-reply-email:' || lower(btrim(o.email)) || ':' || left(coalesce(nullif(btrim(p ->> 'ref'), ''), ''), 300))::uuid) then
    return jsonb_build_object('owner', true, 'answered', true);
  end if;
  v := app.owner_auto_answer(o.id, p);
  if v is null then return jsonb_build_object('owner', true, 'answered', false); end if;
  insert into messages (direction, channel, subject, body, to_address, user_id, owner_id, status)
  values ('outbound', 'portal', 'An automatic answer from CarmaCars', v, o.email, o.user_id, o.id, 'delivered');
  perform app.auto_reply_email_send(jsonb_build_object('to', lower(btrim(o.email)), 'subject', p ->> 'subject', 'answer', v, 'ref', p ->> 'ref', 'for_owner', true));
  return jsonb_build_object('owner', true, 'answered', true);
end $$;
-- the email itself: an owner's has their portal's button, never "see our cars"
select pg_temp.patch_fn('app.auto_reply_email_send(jsonb)'::regprocedure,
  $o$'answer', left(p ->> 'answer', 4000)),$o$, $n$'answer', left(p ->> 'answer', 4000), 'for_owner', coalesce((p ->> 'for_owner')::boolean, false)),$n$);
select pg_temp.patch_fn('app.ntf_payload_pre5846(text, app_events, jsonb)'::regprocedure,
  $o$'answer_text', p_event.payload ->> 'answer');$o$, $n$'answer_text', p_event.payload ->> 'answer', 'for_owner', coalesce((p_event.payload ->> 'for_owner')::boolean, false));$n$);
create function public.server_owner_email_answer(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.owner_email_answer(p) $$;

-- ================================================================ 6. people who only list a car get no renter marketing
create function app.owner_only_email(p_email text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (exists (select 1 from owners o where lower(btrim(o.email)) = lower(btrim(p_email)))
          or exists (select 1 from users u join user_roles ur on ur.user_id = u.id where lower(u.email) = lower(btrim(p_email)) and ur.role::text = 'owner')
          or exists (select 1 from leads l where lower(btrim(l.email)) = lower(btrim(p_email)) and l.kind in ('owner_program', 'owner_recruit') and l.status <> 'spam'))
     and not exists (select 1 from renters r left join users u on u.id = r.user_id join bookings b on b.renter_id = r.id
                      where lower(btrim(p_email)) in (lower(btrim(r.email)), lower(btrim(u.email)))
                        and coalesce(b.booking_type::text, 'standard') <> 'owner' and b.status::text not in ('declined', 'cancelled', 'expired'))
$$;
select pg_temp.patch_fn('app.marketing_audience_refresh(timestamptz)'::regprocedure,
  $o$and not app.email_is_test(email)$o$, $n$and not app.email_is_test(email) and not app.owner_only_email(email)$n$);
select pg_temp.patch_fn('app.marketing_can_email(text)'::regprocedure,
  $o$     and not app.marketing_hold_renter(p_email)$o$, $n$     and not app.marketing_hold_renter(p_email)
     and not app.owner_only_email(p_email)$n$);

-- ================================================================ 7. the connector's read
-- api_call is wrapped by later migrations (api_call_pre7564): the change goes to the one that names the tools
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname like 'api\_call%' and p.prosrc like '%p_tool not in (''ai_answers'', ''web\_presence'')%';
  if f is null then raise exception '7651: no api_call names web_presence'; end if;
  perform pg_temp.patch_fn(f, $o$p_tool not in ('ai_answers', 'web_presence')$o$, $n$p_tool not in ('ai_answers', 'web_presence', 'owner_next_step')$n$);
  perform pg_temp.patch_fn(f, $o$    v_result := case when p_tool = 'web_presence'$o$,
    $n$    v_result := case when p_tool = 'owner_next_step' then app.owner_next_step(nullif(regexp_replace(btrim(coalesce(a ->> 'owner', '')), '^o:', ''), '')::uuid)
                     when p_tool = 'web_presence'$n$);
end $$;

-- ================================================================ 8. no tracker line in an email when the car has no tracker fee
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'ntf_payload_base';
  perform pg_temp.patch_fn(f, $o$      'tracker_fee', coalesce(app.fmt_money(sched.tracker_fee_cents), 'As agreed'),$o$,
    $n$      'tracker_fee', coalesce(app.fmt_money(sched.tracker_fee_cents), 'As agreed'), 'has_tracker_fee', coalesce(sched.tracker_fee_cents, 1) > 0,$n$);
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('owner_stage_meanwhile', 'owner_stage_late', 'owner_stage_next', 'owner_steps_quiet', 'owner_step_remind', 'owner_stage_record',
                     'owner_next_step', 'owner_next_words', 'owner_auto_answer', 'owner_email_answer', 'owner_only_email'))
               or (n.nspname = 'public' and p.proname = 'server_owner_email_answer') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update sms_templates set body = 'CarmaCars: your {{vehicle_name}} is waiting on one step from you: {{action_text}} ({{expected}}). Open: {{link}}' where code = 'owner_stage_nudge';
