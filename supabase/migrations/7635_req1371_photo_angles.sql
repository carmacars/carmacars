-- REQ-1371 (Abbas Dec 25): "it should just be all photos and then u sort it into angles so that fleet staff / agent can
-- compare images for check in and check out for damages". A photo that arrives without an angle is sorted by the vision
-- model (purpose handover_sort, within the AI allowance); staff may move any photo to another angle.

alter function app.ai_purposes() rename to ai_purposes_pre7635;
create function app.ai_purposes() returns text[] language sql immutable set search_path to 'public', 'app', 'pg_temp' as
  $$ select app.ai_purposes_pre7635() || array['handover_sort'] $$;
alter function app.ai_kind(text) rename to ai_kind_pre7635;
create function app.ai_kind(p_purpose text) returns text language sql immutable set search_path to 'public', 'app', 'pg_temp' as
  $$ select case when p_purpose = 'handover_sort' then 'vision' else app.ai_kind_pre7635(p_purpose) end $$;
revoke all on function app.ai_purposes(), app.ai_kind(text) from public;
grant execute on function app.ai_purposes(), app.ai_kind(text) to service_role;

-- the unsorted photos of a booking's check-in and check-out, with the model to ask (none when the AI is off)
create function public.server_handover_unsorted(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_on boolean;
begin
  v_on := coalesce((app.ai_vision_budget(now()) ->> 'enabled')::boolean, false)
          and coalesce((app.ai_allow('handover_sort', 150, now()) ->> 'ok')::boolean, false);
  return jsonb_build_object('model', case when v_on then (app.settings()).ai_vision_model end,
    'fallback_model', (app.settings()).ai_vision_fallback_model,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('bucket', x.storage_bucket, 'path', x.storage_path) order by x.seq)
      from (select p.storage_bucket, p.storage_path, p.seq from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
             where c.booking_id = p_booking and c.kind in ('pickup', 'return', 'swap_out', 'swap_in') and p.angle is null and p.shot = 'other'
             order by c.performed_at, p.seq limit 60) x), '[]'::jsonb));
end $$;

-- the model's answer: only for a photo nobody has filed yet
create function public.server_handover_angle(p_path text, p_angle text) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update condition_report_photos set angle = p_angle, shot = case p_angle when 'dashboard' then 'instrument_cluster' else app.angle_shot(p_angle) end
   where storage_path = p_path and angle is null and shot = 'other';
$$;

-- staff move a photo to another angle
create function public.server_handover_angle_move(p_by uuid, p_path text, p_angle text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not app.user_may_handover(p_by) then raise exception 'Only staff may move a photo' using errcode = '42501'; end if;
  update condition_report_photos set angle = p_angle, shot = case p_angle when 'dashboard' then 'instrument_cluster' else app.angle_shot(p_angle) end
   where storage_path = p_path and shot <> 'damage_closeup';
end $$;

-- the allowance above caps nothing by itself (5910), so these calls have their own daily limit
create table public.handover_ai_use (day date primary key, n integer not null default 0);
alter table public.handover_ai_use enable row level security;
create policy admin_all on public.handover_ai_use for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.handover_ai_use from public, anon, authenticated;
create function public.server_handover_ai_take() returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_n integer;
begin
  insert into handover_ai_use as u (day, n) values ((now() at time zone 'America/Toronto')::date, 1)
    on conflict (day) do update set n = u.n + 1 returning n into v_n;
  return v_n <= 600;
end $$;
revoke all on function public.server_handover_ai_take() from public, anon, authenticated;
grant execute on function public.server_handover_ai_take() to service_role;

revoke all on function public.server_handover_unsorted(uuid), public.server_handover_angle(text, text), public.server_handover_angle_move(uuid, text, text) from public, anon, authenticated;
grant execute on function public.server_handover_unsorted(uuid), public.server_handover_angle(text, text), public.server_handover_angle_move(uuid, text, text) to service_role;
