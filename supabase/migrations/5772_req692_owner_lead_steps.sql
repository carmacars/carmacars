-- 5772: owner leads show clear actions for Sales (REQ-692).
-- The owner, Dec 1: "Owner leads should have clear CTA's for salespeople such as booking a meeting or getting the car dropped off
-- or getting them to pick a method for the ownership transfer." Dec 4: both ways (Sales asks the owner, or Sales enters it while
-- on the call).
--   lead_owner_step {lead, step: meeting | dropoff | transfer, mode: ask | enter, at, place, method}  (ops_do, va_do)
--     ask:   a text to the owner's number (queued; it names no phone number or email address) asking for the day and time, the
--            day, time and place, or the choice of method; the step shows "Asked" on the lead until it is entered.
--     enter: Sales enter what was agreed on the call: the meeting time (the lead becomes Call booked and a To do is due at that
--            time), the drop-off time and place (a To do for Fleet at that time) or the transfer method (Transfer, Co-Registrant,
--            Lease with an existing corporation or Lease with a new owner corporation).
--   Only an owner lead; the person must hold its claim (REQ-562). Each step is logged on the lead and extends the claim. The
--   lead page reads the steps as owner_steps.
-- No applied migration is edited: app.door and app.sales_lead are wrapped.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into task_rules (task_type, queue, title, priority, description)
values ('owner_lead_step', 'sales', 'Owner lead step', 'normal', 'A meeting with an owner, or a car drop-off, that Sales set on an owner lead. The lead page has the details.')
on conflict (task_type) do nothing;

create or replace function app.lead_owner_step(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_step text := p ->> 'step';
  v_mode text := p ->> 'mode';
  v_at timestamptz;
  v_place text := nullif(btrim(coalesce(p ->> 'place', '')), '');
  v_method text := p ->> 'method';
  v_body text;
  v_first text;
  v_rep text;
  v_note text;
  v_entry jsonb;
  v_task_queue text;
  v_phone text;
  t phone_threads;
begin
  perform app.sl_expire();
  l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, true);
  if app.sl_type(l) <> 'owner' then raise exception 'These steps are for owner leads' using errcode = '22023'; end if;
  if v_step is null or v_step not in ('meeting', 'dropoff', 'transfer') then raise exception 'Choose the meeting, the drop-off or the transfer method' using errcode = '22023'; end if;
  if v_mode is null or v_mode not in ('ask', 'enter') then raise exception 'Choose ask or enter' using errcode = '22023'; end if;
  if l.handled_at is not null or l.status in ('converted', 'closed') then raise exception 'This lead is closed' using errcode = '23514'; end if;
  perform app.lead_hold_guard(p_by, l.id);
  perform app.lead_claim_guard(p_by, l.id);
  v_first := coalesce(nullif(split_part(btrim(coalesce(l.name, '')), ' ', 1), ''), 'there');
  v_rep := coalesce(nullif(split_part(btrim(coalesce(app.sl_name(p_by), '')), ' ', 1), ''), 'the CarmaCars team');

  if v_mode = 'ask' then
    v_phone := app.phone_e164(app.sl_phone(l));
    if v_phone is null then raise exception 'This lead has no phone number to text' using errcode = '22023'; end if;
    t := app.phone_thread_for(v_phone);
    if t.opted_out_at is not null then raise exception 'This number opted out of texts' using errcode = '23514'; end if;
    if not (app.settings()).phone_enabled then raise exception 'Phone and texts are off in Program settings' using errcode = '23514'; end if;
    v_body := case v_step
      when 'meeting' then format('Hi %s, it is %s from CarmaCars. What day and time suits you for a short meeting about listing your car? Reply here and I will book it.', v_first, v_rep)
      when 'dropoff' then format('Hi %s, it is %s from CarmaCars. When and where can you drop your car off? Reply with the day, the time and the address, and I will set it up.', v_first, v_rep)
      else format('Hi %s, it is %s from CarmaCars. To list your car we set up how it is registered: transfer, co-registrant, or a lease through a corporation. Reply here and I will explain each one and help you pick.', v_first, v_rep) end;
    perform app.phone_outbox_put(v_phone, v_body, 'staff', null, null, null, null, null, now(), 'queued', p_by);
    v_entry := jsonb_build_object('asked_at', now(), 'asked_by', p_by);
    v_note := 'Asked the owner by text: ' || case v_step when 'meeting' then 'a meeting time' when 'dropoff' then 'the car drop-off' else 'the transfer method' end;
    update leads set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('owner_steps', coalesce(payload -> 'owner_steps', '{}'::jsonb)
             || jsonb_build_object(v_step, coalesce(payload #> array['owner_steps', v_step], '{}'::jsonb) || v_entry)), updated_at = now() where id = l.id;
    perform app.lead_contact(p_by, jsonb_build_object('lead', l.id, 'channel', 'text', 'note', v_note));
    return jsonb_build_object('lead', l.id, 'step', v_step, 'mode', v_mode);
  end if;

  -- enter: what was agreed
  if v_step in ('meeting', 'dropoff') then
    begin
      v_at := (p ->> 'at')::timestamptz;
    exception when others then
      raise exception 'Enter the day and time' using errcode = '22023';
    end;
    if v_at is null then raise exception 'Enter the day and time' using errcode = '22023'; end if;
    if v_at < now() - interval '1 hour' then raise exception 'That time has passed' using errcode = '22023'; end if;
  end if;
  if v_step = 'dropoff' and (v_place is null or length(v_place) > 200) then raise exception 'Enter the place for the drop-off (up to 200 characters)' using errcode = '22023'; end if;
  if v_step = 'transfer' and (v_method is null or v_method not in ('transfer', 'co_registrant', 'lease_existing_corporation', 'lease_new_owner_corporation')) then
    raise exception 'Choose the transfer method' using errcode = '22023';
  end if;
  v_entry := case v_step when 'meeting' then jsonb_build_object('at', v_at)
                         when 'dropoff' then jsonb_build_object('at', v_at, 'place', v_place)
                         else jsonb_build_object('method', v_method) end
             || jsonb_build_object('entered_at', now(), 'entered_by', p_by);
  update leads set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object('owner_steps', coalesce(payload -> 'owner_steps', '{}'::jsonb)
             || jsonb_build_object(v_step, coalesce(payload #> array['owner_steps', v_step], '{}'::jsonb) || v_entry)), updated_at = now() where id = l.id;
  v_note := case v_step
    when 'meeting' then 'Meeting booked for ' || to_char(v_at at time zone 'America/Toronto', 'Mon FMDD, HH12:MI am')
    when 'dropoff' then 'Car drop-off set for ' || to_char(v_at at time zone 'America/Toronto', 'Mon FMDD, HH12:MI am') || ' at ' || v_place
    else 'Transfer method chosen: ' || replace(v_method, '_', ' ') end;
  perform app.lead_contact(p_by, jsonb_build_object('lead', l.id, 'channel', 'note', 'note', v_note));
  if v_step = 'meeting' then
    perform app.lead_outcome(p_by, jsonb_build_object('lead', l.id, 'outcome', 'call_booked'));
  end if;
  if v_step in ('meeting', 'dropoff') then
    v_task_queue := case v_step when 'dropoff' then 'fleet' else 'sales' end;
    perform app.raise_task(p_type => 'owner_lead_step', p_queue => v_task_queue,
                           p_title => left(case v_step when 'meeting' then format('Meeting with %s', coalesce(nullif(btrim(l.name), ''), 'the owner'))
                                                       else format('Receive the car of %s', coalesce(nullif(btrim(l.name), ''), 'the owner')) end, 200),
                           p_detail => v_note || '. The lead page has the owner''s details.', p_related_table => 'leads', p_related_id => l.id, p_due_at => v_at,
                           p_dedupe => 'owner_lead_step:' || l.id || ':' || v_step || ':' || v_at::text);
  end if;
  return jsonb_build_object('lead', l.id, 'step', v_step, 'mode', v_mode);
end $$;

-- the lead page reads the steps
alter function app.sales_lead(uuid, jsonb) rename to sales_lead_pre5772;
create function app.sales_lead(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.sales_lead_pre5772(p_by, p);
begin
  if v is null or not (v ? 'id') then return v; end if;
  return v || jsonb_build_object('owner_steps', coalesce((select payload -> 'owner_steps' from leads where id = (v ->> 'id')::uuid), '{}'::jsonb));
end $$;
select pg_temp.copy_grants('app.sales_lead(uuid, jsonb)'::regprocedure, 'app.sales_lead_pre5772(uuid, jsonb)'::regprocedure);

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5772;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'va_do', 'admin_do') and p_name = 'lead_owner_step' then
    perform app.door_begin(p_user, p_aal);
    return app.lead_owner_step(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5772(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5772(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.lead_owner_step(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.lead_owner_step(uuid, jsonb) to service_role;
