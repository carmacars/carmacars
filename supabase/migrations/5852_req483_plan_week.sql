-- 5852 (REQ-483): what the planner of 5675 and 5676 leaves open. No applied migration is edited; each function is patched
-- from its live definition or wrapped.
--   1. Fleet plans too: an Admin, or a staff member who runs Fleet (the schedule rights of field_slot_publish, 0880), reads
--      and changes the plan (shift_plan_assert; door calls ops_read shift_plan, ops_do shift_plan_add, shift_plan_assign,
--      shift_plan_unassign, shift_plan_publish).
--   2. Publish books the publisher too: it books through field_shift_book_pre5672 (no 5672 self-booking guard; Publish has
--      published the slots first). It catches only check_violation, unique_violation and no_data_found, and keeps a skipped
--      person staged with the reason (field_shift_plan_drafts.skipped_why, skipped_at), which the planner shows.
--   3. Calendar feeds: the "all" feed shows a draft slot only while its owner plans shifts; the "mine" feed reads published
--      slots only.
--   4. The notice shift_plan_published is a Fleet staff notice (pref_type staff_fleet).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5852: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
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

-- ================================================================ 1. who plans
create function app.shift_plan_assert(p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not app.user_runs_fleet(p_by) then raise exception 'Only an Admin or Fleet plans field shifts' using errcode = '42501'; end if;
end $$;
revoke all on function app.shift_plan_assert(uuid) from public, anon, authenticated;
grant execute on function app.shift_plan_assert(uuid) to service_role;

select pg_temp.patch_fn('app.shift_plan_read(uuid, jsonb)'::regprocedure, 'perform app.assert_admin(p_by);', 'perform app.shift_plan_assert(p_by);');
select pg_temp.patch_fn('app.shift_plan_add(uuid, jsonb)'::regprocedure, 'perform app.assert_admin(p_by);', 'perform app.shift_plan_assert(p_by);');
select pg_temp.patch_fn('app.shift_plan_assign(uuid, jsonb)'::regprocedure, 'perform app.assert_admin(p_by);', 'perform app.shift_plan_assert(p_by);');
select pg_temp.patch_fn('app.shift_plan_unassign(uuid, jsonb)'::regprocedure, 'perform app.assert_admin(p_by);', 'perform app.shift_plan_assert(p_by);');
select pg_temp.patch_fn('app.shift_plan_publish(uuid, jsonb)'::regprocedure, 'perform app.assert_admin(p_by);', 'perform app.shift_plan_assert(p_by);');

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5852;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call = 'ops_read' and p_name = 'shift_plan')
     or (p_call = 'ops_do' and p_name in ('shift_plan_add', 'shift_plan_assign', 'shift_plan_unassign', 'shift_plan_publish')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'shift_plan' then app.shift_plan_read(p_user, p_) when 'shift_plan_add' then app.shift_plan_add(p_user, p_)
                       when 'shift_plan_assign' then app.shift_plan_assign(p_user, p_) when 'shift_plan_unassign' then app.shift_plan_unassign(p_user, p_)
                       else app.shift_plan_publish(p_user, p_) end;
  end if;
  return app.door_pre5852(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5852(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5852(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5852(uuid, text, text, text, jsonb) to service_role;

-- ================================================================ 2. Publish
alter table field_shift_plan_drafts add column skipped_why text, add column skipped_at timestamptz;
comment on column field_shift_plan_drafts.skipped_why is 'REQ-483 (5852): why the last Publish could not book this person (the planner shows it); the row stays staged.';

select pg_temp.patch_fn('app.shift_plan_publish(uuid, jsonb)'::regprocedure,
  'perform app.field_shift_book(r.staff_id, r.slot_id, p_by);', 'perform app.field_shift_book_pre5672(r.staff_id, r.slot_id, p_by);');
select pg_temp.patch_fn('app.shift_plan_publish(uuid, jsonb)'::regprocedure,
  $o$    exception when others then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('slot_id', r.slot_id, 'staff', app.staff_display_name(r.staff_id), 'why', sqlerrm));$o$,
  $n$    exception when check_violation or unique_violation or no_data_found then
      update field_shift_plan_drafts set skipped_why = sqlerrm, skipped_at = now() where id = r.id;
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('slot_id', r.slot_id, 'staff_id', r.staff_id, 'staff', app.staff_display_name(r.staff_id), 'why', sqlerrm));$n$);

select pg_temp.patch_fn('app.shift_plan_read(uuid, jsonb)'::regprocedure,
  $o$'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', t.staff_id, 'name', app.staff_display_name(t.staff_id), 'draft', t.draft) order by t.draft, t.name)$o$,
  $n$'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', t.staff_id, 'name', t.name, 'draft', t.draft, 'skipped_why', t.why) order by t.draft, t.name)$n$);
select pg_temp.patch_fn('app.shift_plan_read(uuid, jsonb)'::regprocedure,
  $o$select x.staff_id, false as draft, app.staff_display_name(x.staff_id) as name from field_shift_plans x$o$,
  $n$select x.staff_id, false as draft, app.staff_display_name(x.staff_id) as name, null::text as why from field_shift_plans x$n$);
select pg_temp.patch_fn('app.shift_plan_read(uuid, jsonb)'::regprocedure,
  $o$select d.staff_id, true, app.staff_display_name(d.staff_id) from field_shift_plan_drafts d$o$,
  $n$select d.staff_id, true, app.staff_display_name(d.staff_id), d.skipped_why from field_shift_plan_drafts d$n$);

-- ================================================================ 3. calendar feeds: no draft slot outside the planners
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $$where f.scope = 'all' and s.cancelled_at is null and s.ends_at >= v_from$$,
  $$where f.scope = 'all' and s.cancelled_at is null and (s.published_at is not null or app.user_runs_fleet(f.user_id)) and s.ends_at >= v_from$$);
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $$where f.scope = 'mine' and pl.staff_id = f.user_id and pl.cancelled_at is null and s.cancelled_at is null$$,
  $$where f.scope = 'mine' and pl.staff_id = f.user_id and pl.cancelled_at is null and s.cancelled_at is null and s.published_at is not null$$);

-- ================================================================ 4. the notice
update staff_alert_rules set pref_type = 'staff_fleet' where rule = 'shift_plan_published';
