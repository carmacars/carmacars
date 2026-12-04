-- 5620 (REQ-733, REQ-734, REQ-735; Dec 4): an Admin override passes the owner's Schedule A gate; a paid Protection Plan confirms coverage.
-- Owner, Dec 4 (queue doc section 0, A to D): the Jetta DJLJ176 and the Sonata DKVZ853 were rented while their owners'
-- Schedule A was not signed. "Override the Jetta DJLJ176 Schedule A block ... Owner said yes to all."
-- Before:
--   * app.vehicles_sign_gate_trg (3800) refused every move of an owner's car from onboarding or ready to list to
--     available or on rent while app.owner_sign_gate said a signature (or CarmaCars' own step) was missing. A pickup, a
--     past trip or a return recorded with an Admin override (0770) moves the car that way, so the override failed with
--     "<car> waits for the owner's signature", and the override's list of checks never named it.
--   * The Protection Plan (option 3) bought and paid stayed "not confirmed" until staff pressed its confirmation
--     (app.confirm_protection_plan, 0071), so the pickup was refused with "No car is released until a Coverage Option is
--     confirmed" (CC-10137, CC-10139, CC-10080).
-- Now:
--   1. handover_blockers lists owner_sign (a pickup or a past trip on a car whose owner sign-first gate is closed), with
--      the gate's own words. The Admin "Override and record" (and staff's ask, approved by an Admin) lists and passes it,
--      logged with the reason as every override is (booking history, audit log, the Admins' alert).
--   2. The car gate lets the car move only inside such an override, for that car only (app.override_skips_vehicle).
--      Nothing else changes: a car is still not published or delivered while its owner has not signed.
--   3. The connector: override_handover (kind pickup or return) runs the same override, previewed then confirmed.
--      record_past_trip already runs it.
--   4. A Protection Plan on a confirmed booking with its Protection Plan line is confirmed by itself (the same proof row
--      app.confirm_protection_plan writes; activation_ref 'paid'), when the booking is confirmed, when its coverage
--      becomes the plan, or when the line is added. The bookings waiting now are confirmed below.
-- No applied migration is edited: functions are wrapped (_pre5620) or patched in place. SCHEMA_MARKER 5620.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5620: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the check and its words
alter function app.override_label(text) rename to override_label_pre5620;
create function app.override_label(p_code text) returns text
language sql immutable as $$
  select case p_code when 'owner_sign' then 'The owner has not signed the car''s agreement or its Schedule A entry'
    else app.override_label_pre5620(p_code) end
$$;
select pg_temp.copy_grants('app.override_label(text)'::regprocedure, 'app.override_label_pre5620(text)'::regprocedure);

alter function app.handover_blockers(uuid, uuid, text, jsonb) rename to handover_blockers_pre5620;
create function app.handover_blockers(p_by uuid, p_booking uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.handover_blockers_pre5620(p_by, p_booking, p_kind, p);
  v_why text;
begin
  if p_kind in ('pickup', 'past_trip') then
    v_why := app.owner_sign_gate((select vehicle_id from bookings where id = p_booking));
    if v_why is not null then
      v := v || jsonb_build_array(jsonb_build_object('code', 'owner_sign', 'label', v_why));
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.handover_blockers(uuid, uuid, text, jsonb)'::regprocedure, 'app.handover_blockers_pre5620(uuid, uuid, text, jsonb)'::regprocedure);

-- ================================================================ 2. the car gate passes inside that override only
-- The override applied now (0770: app.booking_override, status applying) is for a booking of this car and lists the check.
create function app.override_skips_vehicle(p_vehicle uuid, p_code text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v text := coalesce(current_setting('app.booking_override', true), '');
begin
  if v !~ '^[0-9a-f-]{36}$' or p_vehicle is null then return false; end if;
  return exists (select 1 from booking_overrides o join bookings b on b.id = o.booking_id
                  where o.id = v::uuid and o.status = 'applying' and b.vehicle_id = p_vehicle and p_code = any (o.checks));
end $$;

select pg_temp.patch_fn('app.vehicles_sign_gate_trg()'::regprocedure,
  $o$if v_why is not null then raise exception '%', v_why using errcode = '23514'; end if;$o$,
  $n$if v_why is not null and not app.override_skips_vehicle(new.id, 'owner_sign') then raise exception '%', v_why using errcode = '23514'; end if;$n$);

-- ================================================================ 3. the connector: a pickup or a return with an override
alter function app.api_action(text) rename to api_action_pre5620;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'override_handover' then '{"call":"ops_do","name":"handover_override","target":"booking"}'::jsonb
    else app.api_action_pre5620(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre5620(text)'::regprocedure);

-- ================================================================ 4. a paid Protection Plan confirms the coverage
-- The conditions of app.confirm_protection_plan (0071): option 3, a confirmed booking, a Protection Plan line not voided.
create function app.protection_plan_autoconfirm(p_booking uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.coverage_option is distinct from 3 or b.coverage_confirmed_at is not null or b.status <> 'confirmed'
     or b.booking_type = 'owner'
     or not exists (select 1 from booking_line_items li where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null) then
    return false;
  end if;
  if not exists (select 1 from coverage_proofs c where c.booking_id = b.id and c.coverage_option = 3 and c.status = 'confirmed') then
    insert into coverage_proofs (booking_id, coverage_option, status, terms_sent_at, activation_ref, activated_at, confirmed_at,
                                 covers_vehicle_and_drivers, submitted_at)
    values (b.id, 3, 'confirmed', b.confirmed_at, 'paid', now(), now(), true, now());
  end if;
  update bookings set coverage_confirmed_at = now() where id = b.id;
  perform app.resolve_tasks(array['coverage_review', 'protection_plan_request'], b.id, null, 'The Protection Plan is paid: confirmed by itself');
  perform app.log_booking_event(b.id, 'verification', b.status::text, b.status::text, null, 'Protection Plan confirmed: bought and paid with the booking',
    null, 'system', jsonb_build_object('kind', 'protection_plan', 'decision', 'approved', 'auto', true));
  return true;
end $$;
comment on function app.protection_plan_autoconfirm(uuid) is '5620 (REQ-734): a Protection Plan bought and paid with a confirmed booking confirms its coverage, without a staff step.';

create function app.protection_plan_autoconfirm_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.protection_plan_autoconfirm((case tg_table_name when 'bookings' then to_jsonb(new) ->> 'id' else to_jsonb(new) ->> 'booking_id' end)::uuid);
  return null;
end $$;
create trigger bookings_plan_autoconfirm after insert or update of status, coverage_option, coverage_confirmed_at on bookings
  for each row when (new.coverage_option = 3 and new.coverage_confirmed_at is null and new.status = 'confirmed')
  execute function app.protection_plan_autoconfirm_trg();
create trigger line_items_plan_autoconfirm after insert or update of voided_at on booking_line_items
  for each row when (new.charge_type = 'coverage_sold' and new.voided_at is null)
  execute function app.protection_plan_autoconfirm_trg();

-- Staff may still confirm the plan with the provider's activation reference: it replaces the 'paid' mark of the automatic
-- confirmation (0071 returned at once when the proof was already confirmed).
select pg_temp.patch_fn('app.confirm_protection_plan(uuid, uuid, text)'::regprocedure,
  $o$    return app.booking_readiness(b.id);
  end if;$o$,
  $n$    update coverage_proofs set activation_ref = coalesce(nullif(left(btrim(coalesce(p_ref, '')), 120), ''), activation_ref)
     where booking_id = b.id and coverage_option = 3 and status = 'confirmed' and activation_ref = 'paid' and nullif(btrim(coalesce(p_ref, '')), '') is not null;
    return app.booking_readiness(b.id);
  end if;$n$);

-- the bookings waiting now
do $$
declare r record;
begin
  for r in select id from bookings where coverage_option = 3 and coverage_confirmed_at is null and status = 'confirmed' loop
    perform app.protection_plan_autoconfirm(r.id);
  end loop;
end $$;

-- ================================================================ privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('override_skips_vehicle', 'protection_plan_autoconfirm', 'protection_plan_autoconfirm_trg',
                                                      'override_label_pre5620', 'handover_blockers_pre5620', 'api_action_pre5620') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
