-- REQ-1370, REQ-1371 (Abbas Dec 25): check-in and check-out photos go in one pick, not 19 numbered boxes. A report of a
-- pickup, a return or a car swap needs at least one photo of the car, no longer one per named shot; the site sorts the
-- photos into angles afterwards. Other reports (baseline, exit, ready) keep their shot lists.

create or replace function app.condition_report_problems(p_report uuid) returns text[]
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  c condition_reports;
  v_class vehicle_class;
  v_problems text[] := '{}';
  v_want text[];
  v_got text[];
begin
  select * into c from condition_reports where id = p_report;
  if c.id is null then raise exception 'Condition Report % not found', p_report; end if;
  select class into v_class from vehicles where id = c.vehicle_id;

  if c.kind in ('pickup', 'return', 'swap_out', 'swap_in') then
    if not exists (select 1 from condition_report_photos p where p.condition_report_id = p_report and p.shot not in ('licence', 'damage_closeup')) then
      v_problems := array['add the photos of the car'];
    end if;
  else
    select coalesce(array_agg('missing photo: ' || r.shot order by r.seq), '{}') into v_problems
      from app.required_shots_for(c.kind, v_class) r
     where not exists (select 1 from condition_report_photos p where p.condition_report_id = p_report and p.shot = r.shot);

    if cardinality(v_problems) = 0 then
      -- same order as the list: compare the required shots by the first photo of each
      select array_agg(r.shot order by r.seq) into v_want from app.required_shots_for(c.kind, v_class) r;
      select array_agg(x.shot order by x.first_seq) into v_got
        from (select p.shot, min(p.seq) as first_seq from condition_report_photos p
               where p.condition_report_id = p_report and p.shot = any (coalesce(v_want, '{}'))
               group by p.shot) x;
      if v_want is distinct from v_got then
        v_problems := v_problems || 'the photo set is not in the fixed order'::text;
      end if;
    end if;
  end if;

  select v_problems || coalesce(array_agg('damage ' || d.label || ' has no close-up photo' order by d.label), '{}') into v_problems
    from condition_report_damages d
   where d.condition_report_id = p_report
     and not exists (select 1 from condition_report_photos p where p.damage_id = d.id);
  return v_problems;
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

-- 'add_photo': one more photo on the job's report, after the last one. Several arrive at once, so the place is taken here
-- under a lock, and the same file sent twice is kept once.
alter function app.field_do(uuid, text, jsonb) rename to field_do_pre7634;
create function app.field_do(p_user uuid, p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_seq integer;
  ph jsonb := p -> 'photo';
begin
  if p_action <> 'add_photo' then return app.field_do_pre7634(p_user, p_action, p); end if;
  perform pg_advisory_xact_lock(hashtextextended('field_add_photo:' || (p ->> 'job'), 0));
  select coalesce((select x.seq from condition_report_photos x join condition_reports r on r.id = x.condition_report_id
                    where r.field_job_id = (p ->> 'job')::uuid and x.storage_path = ph ->> 'storage_path' limit 1),
                  (select greatest(coalesce(max(x.seq), 0), 99) + 1 from condition_report_photos x join condition_reports r on r.id = x.condition_report_id
                    where r.field_job_id = (p ->> 'job')::uuid))
    into v_seq;
  return app.field_do_pre7634(p_user, 'save_report', jsonb_build_object('job', p ->> 'job',
    'report', jsonb_build_object('photos', jsonb_build_array(ph || jsonb_build_object('seq', v_seq, 'shot', 'other')))));
end $$;
select pg_temp.copy_grants('app.field_do(uuid, text, jsonb)'::regprocedure, 'app.field_do_pre7634(uuid, text, jsonb)'::regprocedure);

-- a queued save that is sent again (its answer was lost) is recognised by its key
create table public.handover_saves (
  key text primary key check (length(key) between 8 and 60), user_id uuid not null, result jsonb not null, at timestamptz not null default now()
);
alter table public.handover_saves enable row level security;
create policy admin_all on public.handover_saves for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.handover_saves from public, anon, authenticated;
grant select, insert on public.handover_saves to service_role;
create function public.server_save_seen(p_user uuid, p_key text) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as
  $$ select jsonb_build_object('result', result) from handover_saves where key = p_key and user_id = p_user $$;
create function public.server_save_record(p_user uuid, p_key text, p_result jsonb) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as
  $$ insert into handover_saves (key, user_id, result) values (p_key, p_user, p_result) on conflict (key) do nothing $$;

-- review photos sent in batches add up (up to 6); set checks that the person is the renter
create function public.server_review_photos_add(p_booking uuid, p_by uuid, p_photos jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('path', path) order by first), '[]'::jsonb) into v
    from (select path, min(n) as first from (
            select x ->> 'path' as path, n from jsonb_array_elements(
              coalesce((select photos from reviews where booking_id = p_booking order by created_at desc limit 1), '[]'::jsonb) || coalesce(p_photos, '[]'::jsonb)
            ) with ordinality as t(x, n)) y group by path order by min(n) limit 6) z;
  return public.server_review_photos_set(p_booking, p_by, v);
end $$;
revoke all on function public.server_save_seen(uuid, text), public.server_save_record(uuid, text, jsonb), public.server_review_photos_add(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_save_seen(uuid, text), public.server_save_record(uuid, text, jsonb), public.server_review_photos_add(uuid, uuid, jsonb) to service_role;
