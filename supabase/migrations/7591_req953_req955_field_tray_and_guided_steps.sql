-- 7591 (REQ-953, REQ-955, co-owner doc 2 edits 9 and 35).
-- REQ-953: a photo taken on the Camera tab with no booking chosen waits in the Unsorted tray. Field staff, Fleet and Admins see the
-- tray and put a photo on a booking, as its check-in or its check-out, with what it shows. The file is private storage
-- (condition-photos, field-tray/<id>); the server copies it under the booking before it is assigned, so the report's own check of
-- each photo's address (app.report_add_photos) holds. The report done already: the photo joins it at once. Not done yet: the
-- one-screen check-in or check-out opens with it, and whatever way the report is completed, a waiting photo joins it then.
-- REQ-955: the steps of the guided check-in are a Program setting (empty: the standard list, web features/handover/steps.ts).
-- SCHEMA_MARKER 7591.

create table field_tray_photos (
  id             uuid primary key default gen_random_uuid(),
  client_key     uuid not null,
  storage_path   text not null unique check (storage_path ~ '^field-tray/[0-9a-f-]{36}\.(jpg|png)$'),
  taken_by       uuid not null references users (id),
  taken_at       timestamptz not null default now(),
  angle          text check (angle ~ '^[a-z_]{2,30}$'),
  booking_id     uuid references bookings (id) on delete cascade,
  kind           text check (kind in ('pickup', 'return')),
  assigned_path  text,
  assigned_by    uuid references users (id),
  assigned_at    timestamptz,
  attached_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (taken_by, client_key),
  check ((booking_id is null) = (kind is null) and (booking_id is null) = (assigned_path is null) and (booking_id is null) = (assigned_at is null)),
  check (assigned_path is null or assigned_path ~ ('^bookings/' || booking_id || '/one-screen/[0-9a-f-]{36}\.(jpg|png)$'))
);
create index field_tray_photos_open_idx on field_tray_photos (taken_at) where booking_id is null;
create index field_tray_photos_booking_idx on field_tray_photos (booking_id, kind);
create index field_tray_photos_assigned_by_fk on field_tray_photos (assigned_by);
comment on table field_tray_photos is 'REQ-953 (7591): photos taken on the Camera tab with no booking chosen (the Unsorted tray) and where each one went. Read and written only by the app.field_tray_ functions.';
alter table field_tray_photos enable row level security;
create policy admin_all on field_tray_photos for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_field_tray_photos after insert or update or delete on field_tray_photos for each row execute function app.audit_row();
revoke all on field_tray_photos from public, anon, authenticated;
grant all on field_tray_photos to service_role;

create function app.field_tray_check(p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not (app.user_is_field(p_by) or app.user_runs_fleet(p_by)) then
    raise exception 'Only field staff, Fleet or an Admin use the unsorted photos' using errcode = '42501';
  end if;
end $$;

-- the photos with no booking, oldest first (path: for the server, which hands out a short-lived link; never the browser)
create function app.field_tray_list(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.field_tray_check(p_by);
  return jsonb_build_object('total', (select count(*) from field_tray_photos where booking_id is null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'path', x.storage_path, 'at', x.taken_at, 'by', x.full_name, 'angle', x.angle) order by x.taken_at)
      from (select t.*, u.full_name from field_tray_photos t join users u on u.id = t.taken_by where t.booking_id is null order by t.taken_at limit 60) x), '[]'::jsonb));
end $$;

-- one photo uploaded with no booking; the same shot sent twice (a lost answer on a weak signal) is kept once
create function app.field_tray_add(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid;
begin
  perform app.field_tray_check(p_by);
  insert into field_tray_photos (client_key, storage_path, taken_by, taken_at, angle)
  values ((p ->> 'key')::uuid, p ->> 'path', p_by, least(coalesce(nullif(p ->> 'taken_at', '')::timestamptz, now()), now()), nullif(p ->> 'angle', ''))
  on conflict (taken_by, client_key) do nothing returning id into v_id;
  return jsonb_build_object('duplicate', v_id is null);
end $$;

-- before the server copies the file: the photo is in the tray and the booking can take it
create function app.field_tray_gate(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare t field_tray_photos; b bookings;
begin
  perform app.field_tray_check(p_by);
  select * into t from field_tray_photos where id = (p ->> 'id')::uuid;
  if t.id is null or t.booking_id is not null then raise exception 'That photo is not in the unsorted photos any more' using errcode = 'P0002'; end if;
  select * into b from bookings where booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'kind', '') not in ('pickup', 'return') then raise exception 'Choose check-in or check-out' using errcode = '22023'; end if;
  if b.status not in ('confirmed', 'on_rent', 'returned', 'closed') then
    raise exception 'Booking % is %: photos go on a confirmed booking or a trip', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  return jsonb_build_object('path', t.storage_path, 'booking_id', b.id);
end $$;

create function app.field_tray_assign(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_gate jsonb; v_booking uuid; v_report uuid; t field_tray_photos;
begin
  perform app.field_tray_check(p_by);
  perform 1 from field_tray_photos where id = (p ->> 'id')::uuid for update;
  v_gate := app.field_tray_gate(p_by, p);
  v_booking := (v_gate ->> 'booking_id')::uuid;
  update field_tray_photos set booking_id = v_booking, kind = p ->> 'kind', angle = coalesce(nullif(p ->> 'angle', ''), angle),
         assigned_path = p ->> 'path', assigned_by = p_by, assigned_at = now()
   where id = (p ->> 'id')::uuid returning * into t;
  select id into v_report from condition_reports where booking_id = v_booking and kind = t.kind and completed_at is not null;
  if v_report is not null then perform app.field_tray_attach(v_report, v_booking, t.kind); end if;
  return jsonb_build_object('on_report', v_report is not null);
end $$;

-- the photos given to a booking whose report is not done: the one-screen check-in or check-out opens with them
create function app.field_tray_waiting(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.field_tray_check(p_by);
  return coalesce((select jsonb_agg(jsonb_build_object('path', t.assigned_path, 'angle', t.angle) order by t.taken_at)
    from field_tray_photos t where t.booking_id = (p ->> 'booking')::uuid and t.kind = p ->> 'kind' and t.attached_at is null), '[]'::jsonb);
end $$;

create function app.field_tray_attach(p_report uuid, p_booking uuid, p_kind text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t field_tray_photos;
begin
  for t in select * from field_tray_photos where booking_id = p_booking and kind = p_kind and attached_at is null order by taken_at for update loop
    perform app.report_add_photos(p_report, p_booking, jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', t.assigned_path, 'angle', t.angle)), t.taken_by);
    update field_tray_photos set attached_at = now() where id = t.id;
  end loop;
end $$;

create function app.field_tray_on_report() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.field_tray_attach(new.id, new.booking_id, new.kind);
  return null;
end $$;

-- the guided steps: each {key, label, how, outline}; the key tags the photo, so it is unique and has the shape of an angle
create function app.guided_steps_ok(p jsonb) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select case when jsonb_typeof(p) <> 'array' then false else
    jsonb_array_length(p) between 1 and 30
    and not exists (select 1 from jsonb_array_elements(p) x where jsonb_typeof(x) <> 'object'
      or coalesce(x ->> 'key', '') !~ '^[a-z_]{2,30}$' or char_length(btrim(coalesce(x ->> 'label', ''))) not between 1 and 60
      or char_length(coalesce(x ->> 'how', '')) > 200
      or coalesce(x ->> 'outline', '') not in ('', 'front', 'left', 'rear', 'right', 'wheel', 'interior_front', 'interior_rear', 'dashboard', 'trunk'))
    and (select count(distinct x ->> 'key') = count(*) from jsonb_array_elements(p) x) end
$$;
-- read by the server for the renter's check-in page
create function public.server_guided_steps() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$ begin return (app.settings()).guided_photo_steps; end $$;

do $$
declare f text;
begin
  foreach f in array array['app.field_tray_check(uuid)', 'app.field_tray_list(uuid)', 'app.field_tray_add(uuid, jsonb)', 'app.field_tray_gate(uuid, jsonb)',
    'app.field_tray_assign(uuid, jsonb)', 'app.field_tray_waiting(uuid, jsonb)', 'app.field_tray_attach(uuid, uuid, text)', 'app.field_tray_on_report()',
    'app.guided_steps_ok(jsonb)', 'public.server_guided_steps()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
-- a check of the table: whoever may write program_settings (an Admin's own session too) must be able to run it; it reads no data
grant execute on function app.guided_steps_ok(jsonb) to authenticated;

-- the door is patched at its start (7377's way)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if (p_call = 'ops_read' and p_name in ('field_tray', 'field_tray_gate', 'field_tray_waiting')) or (p_call = 'ops_do' and p_name in ('field_tray_add', 'field_tray_assign')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'field_tray' then app.field_tray_list(p_user) when 'field_tray_gate' then app.field_tray_gate(p_user, coalesce(p, '{}'::jsonb))
      when 'field_tray_waiting' then app.field_tray_waiting(p_user, coalesce(p, '{}'::jsonb)) when 'field_tray_add' then app.field_tray_add(p_user, coalesce(p, '{}'::jsonb))
      else app.field_tray_assign(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
$b$);

-- last: these lock condition_reports and program_settings
create trigger field_tray_on_report after insert or update of completed_at on condition_reports
  for each row when (new.completed_at is not null and new.booking_id is not null and new.kind in ('pickup', 'return')) execute function app.field_tray_on_report();
alter table program_settings add column guided_photo_steps jsonb constraint program_settings_guided_steps_check check (guided_photo_steps is null or app.guided_steps_ok(guided_photo_steps));
comment on column program_settings.guided_photo_steps is 'REQ-955 (7591): the steps of the renter''s guided check-in, in order: key, label, how (the instruction), outline. Empty: the standard list.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);
