-- 5850 (REQ-483, first part). No applied migration is edited.
--   program_settings.field_shifts_manual (default on): while it is on, nothing makes a field shift by itself.
--   - the hourly plan job (job_field_shift_plan) publishes no template or covering slot, makes no standing weekly claim and
--     sends no unclaimed or minimum-shift alert; it only routes open jobs to the people already on shifts (5173, REQ-054);
--   - job_field_shift_offers offers no given-up shift to other staff;
--   - a field person cannot take a slot for themselves (field_shift_book with the person as the booker), and cannot claim an
--     open slot or a given-up shift (shift_claim_make): an Admin or Fleet puts people on shifts;
--   - no standing weekly shift fills a slot by itself (fx_standing_fill makes nothing) and nobody sets a new standing shift
--     (fx_standing_add refuses);
--   - a shift a person gives up (fx_shift_cancel) is offered to nobody: no offer row, no alert or text to other staff. It
--     stays on the plan with nobody on it, and the Admins and Fleet on duty get one notice (rule field_shift_no_one).
--   Not in this migration: the Admin's "Plan next week's shifts" screen, the call deck step and the Publish step.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5850: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter table program_settings add column if not exists field_shifts_manual boolean not null default true;
comment on column program_settings.field_shifts_manual is 'REQ-483 (5850): on, no field shift, slot, claim, offer or shift reminder is made by itself; an Admin plans the week by hand.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

alter function app.job_field_shift_plan(timestamptz) rename to job_field_shift_plan_pre5850;
create function app.job_field_shift_plan(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then
    return 'manual shifts: ' || app.field_route_run(p_now);
  end if;
  return app.job_field_shift_plan_pre5850(p_now);
end $$;
select pg_temp.copy_grants('app.job_field_shift_plan(timestamptz)'::regprocedure, 'app.job_field_shift_plan_pre5850(timestamptz)'::regprocedure);
revoke all on function app.job_field_shift_plan_pre5850(timestamptz) from public, anon, authenticated;
grant execute on function app.job_field_shift_plan_pre5850(timestamptz) to service_role;

alter function app.job_field_shift_offers(timestamptz) rename to job_field_shift_offers_pre5850;
create function app.job_field_shift_offers(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then return 'manual shifts: no offers'; end if;
  return app.job_field_shift_offers_pre5850(p_now);
end $$;
select pg_temp.copy_grants('app.job_field_shift_offers(timestamptz)'::regprocedure, 'app.job_field_shift_offers_pre5850(timestamptz)'::regprocedure);
revoke all on function app.job_field_shift_offers_pre5850(timestamptz) from public, anon, authenticated;
grant execute on function app.job_field_shift_offers_pre5850(timestamptz) to service_role;

alter function app.field_shift_book(uuid, uuid, uuid) rename to field_shift_book_pre5850;
create function app.field_shift_book(p_staff uuid, p_slot uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual and p_staff = p_by then
    raise exception 'Shifts are planned by an Admin: you cannot take one yourself' using errcode = '42501';
  end if;
  return app.field_shift_book_pre5850(p_staff, p_slot, p_by);
end $$;
select pg_temp.copy_grants('app.field_shift_book(uuid, uuid, uuid)'::regprocedure, 'app.field_shift_book_pre5850(uuid, uuid, uuid)'::regprocedure);
revoke all on function app.field_shift_book_pre5850(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app.field_shift_book_pre5850(uuid, uuid, uuid) to service_role;

alter function app.shift_claim_make(uuid, text, jsonb) rename to shift_claim_make_pre5850;
create function app.shift_claim_make(p_user uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then
    raise exception 'Shifts are planned by an Admin: you cannot claim one' using errcode = '42501';
  end if;
  return app.shift_claim_make_pre5850(p_user, p_name, p);
end $$;
select pg_temp.copy_grants('app.shift_claim_make(uuid, text, jsonb)'::regprocedure, 'app.shift_claim_make_pre5850(uuid, text, jsonb)'::regprocedure);
revoke all on function app.shift_claim_make_pre5850(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.shift_claim_make_pre5850(uuid, text, jsonb) to service_role;

-- a given-up shift is offered to nobody while shifts are planned by hand
select pg_temp.patch_fn('app.fx_shift_cancel(uuid, jsonb)'::regprocedure,
  $o$  insert into field_shift_offers (kind, slot_id, plan_id, from_staff, reason, late, starts_at, ends_at)$o$,
  $n$  if (app.settings()).field_shifts_manual then
    perform app.staff_alert('field_shift_no_one', 'field_shift_plan', x.id, 'given_up', format('%s gave up a shift: %s', app.staff_display_name(p_user), app.fx_shift_words(x.starts_at, x.ends_at)),
      'Nobody is offered it. Put someone on it on Field jobs or in Plan next week''s shifts, if the work needs it. Reason: ' || left(v_reason, 300),
      jsonb_build_object('path_admin', '/admin/field-jobs/plan', 'path_staff', '/staff/fleet/plan'));
    return jsonb_build_object('id', x.id, 'offer', null, 'offered_to', 0, 'late', v_late);
  end if;
  insert into field_shift_offers (kind, slot_id, plan_id, from_staff, reason, late, starts_at, ends_at)$n$);

-- no standing weekly claims
alter function app.fx_standing_fill(uuid, uuid, timestamptz) rename to fx_standing_fill_pre5850;
create function app.fx_standing_fill(p_standing uuid default null, p_slot uuid default null, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then return 0; end if;
  return app.fx_standing_fill_pre5850(p_standing, p_slot, p_now);
end $$;
select pg_temp.copy_grants('app.fx_standing_fill(uuid, uuid, timestamptz)'::regprocedure, 'app.fx_standing_fill_pre5850(uuid, uuid, timestamptz)'::regprocedure);
revoke all on function app.fx_standing_fill_pre5850(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.fx_standing_fill_pre5850(uuid, uuid, timestamptz) to service_role;

alter function app.fx_standing_add(uuid, jsonb, boolean) rename to fx_standing_add_pre5850;
create function app.fx_standing_add(p_by uuid, p jsonb, p_fleet boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then
    raise exception 'Shifts are planned by hand each week: there are no standing weekly shifts' using errcode = '42501';
  end if;
  return app.fx_standing_add_pre5850(p_by, p, p_fleet);
end $$;
select pg_temp.copy_grants('app.fx_standing_add(uuid, jsonb, boolean)'::regprocedure, 'app.fx_standing_add_pre5850(uuid, jsonb, boolean)'::regprocedure);
revoke all on function app.fx_standing_add_pre5850(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function app.fx_standing_add_pre5850(uuid, jsonb, boolean) to service_role;
