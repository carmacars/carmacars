-- 5672 (REQ-483, first part). No applied migration is edited.
--   program_settings.field_shifts_manual (default on): while it is on, nothing makes a field shift by itself.
--   - the hourly plan job (job_field_shift_plan) publishes no template or covering slot, makes no standing weekly claim and
--     sends no unclaimed or minimum-shift alert; it only routes open jobs to the people already on shifts (5173, REQ-054);
--   - job_field_shift_offers offers no given-up shift to other staff;
--   - a field person cannot take a slot for themselves (field_shift_book with the person as the booker): an Admin or Fleet
--     puts people on shifts.
--   Not in this migration: the Admin's "Plan next week's shifts" screen, the call deck step and the Publish step.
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

alter table program_settings add column if not exists field_shifts_manual boolean not null default true;
comment on column program_settings.field_shifts_manual is 'REQ-483 (5672): on, no field shift, slot, claim, offer or shift reminder is made by itself; an Admin plans the week by hand.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

alter function app.job_field_shift_plan(timestamptz) rename to job_field_shift_plan_pre5672;
create function app.job_field_shift_plan(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then
    return 'manual shifts: ' || app.field_route_run(p_now);
  end if;
  return app.job_field_shift_plan_pre5672(p_now);
end $$;
select pg_temp.copy_grants('app.job_field_shift_plan(timestamptz)'::regprocedure, 'app.job_field_shift_plan_pre5672(timestamptz)'::regprocedure);
revoke all on function app.job_field_shift_plan_pre5672(timestamptz) from public, anon, authenticated;
grant execute on function app.job_field_shift_plan_pre5672(timestamptz) to service_role;

alter function app.job_field_shift_offers(timestamptz) rename to job_field_shift_offers_pre5672;
create function app.job_field_shift_offers(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual then return 'manual shifts: no offers'; end if;
  return app.job_field_shift_offers_pre5672(p_now);
end $$;
select pg_temp.copy_grants('app.job_field_shift_offers(timestamptz)'::regprocedure, 'app.job_field_shift_offers_pre5672(timestamptz)'::regprocedure);
revoke all on function app.job_field_shift_offers_pre5672(timestamptz) from public, anon, authenticated;
grant execute on function app.job_field_shift_offers_pre5672(timestamptz) to service_role;

alter function app.field_shift_book(uuid, uuid, uuid) rename to field_shift_book_pre5672;
create function app.field_shift_book(p_staff uuid, p_slot uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).field_shifts_manual and p_staff = p_by then
    raise exception 'Shifts are planned by an Admin: you cannot take one yourself' using errcode = '42501';
  end if;
  return app.field_shift_book_pre5672(p_staff, p_slot, p_by);
end $$;
select pg_temp.copy_grants('app.field_shift_book(uuid, uuid, uuid)'::regprocedure, 'app.field_shift_book_pre5672(uuid, uuid, uuid)'::regprocedure);
revoke all on function app.field_shift_book_pre5672(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app.field_shift_book_pre5672(uuid, uuid, uuid) to service_role;
