-- 6403 (REQ-877): a staff member earns the free rental day after time at work and closed sales.
-- The owner, Dec 8: "Staff shouldn't start off with a free rental day. They should earn one after some time of working and
-- closing some sales. And some staff seem to have 2 free rental days already, which is too much to give them and too soon."
-- Found: 3261 gave one free day for each 100 rental days booked (Sales) or 100 handovers (Field) from the first sync, so one
-- long booking, or a few, paid a day in the first week, and every missing day was given at once (two or more together).
-- Now (Program settings, staff_perk_*):
--   * the first day waits for staff_perk_min_days (30) days since the perks switched on and staff_perk_min_sales (5) closed
--     sales (Sales) or staff_perk_min_handovers (20) handovers (Field);
--   * one earned day is open at a time: the next one is given when the last is used or has ended.
-- Days already given that do not meet this are held back (not deleted): their end date is set to now, a note says why, and the
-- row's seq is prefixed "held-" so the person earns the day again when ready. An Admin's own adjustment (source adjust) and
-- Gold or top seller days are not touched. Used days stay used.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6403: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table program_settings
  add column if not exists staff_perk_min_days integer not null default 30 check (staff_perk_min_days between 0 and 3650),
  add column if not exists staff_perk_min_sales integer not null default 5 check (staff_perk_min_sales between 0 and 100000),
  add column if not exists staff_perk_min_handovers integer not null default 20 check (staff_perk_min_handovers between 0 and 100000);
comment on column program_settings.staff_perk_min_days is 'Staff rewards (6403): days since the perks switched on before the first free rental day.';
comment on column program_settings.staff_perk_min_sales is 'Staff rewards (6403): closed sales (Sales) before the first free rental day.';
comment on column program_settings.staff_perk_min_handovers is 'Staff rewards (6403): handovers (Field) before the first free rental day.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- closed sales: confirmed bookings this person sold, counted from the same date as the rental days
create function app.staff_perk_sales_count(p_user uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(*)::integer from bookings b
   where b.sales_staff_id = p_user and b.confirmed_at is not null and b.test_at is null
     and b.status::text not in ('cancelled', 'declined', 'expired', 'no_show', 'requested', 'offered', 'tentative')
     and app.local_date(b.confirmed_at) >= (app.settings()).staff_perk_count_from
$$;

-- p_kind sales_days or handovers: has the person worked long enough and closed enough?
create function app.staff_perk_ready(p_user uuid, p_kind text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select sp.perks_unlocked_at <= now() - make_interval(days => s.staff_perk_min_days) from staff_profiles sp where sp.user_id = p_user), false)
     and case p_kind when 'sales_days' then app.staff_perk_sales_count(p_user) >= s.staff_perk_min_sales
                     else app.staff_perk_total_handovers(p_user) >= s.staff_perk_min_handovers end
    from app.settings() s
$$;

-- an earned day still open (not all used, not ended)
create function app.staff_perk_open_day(p_user uuid, p_source text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from staff_free_days d where d.user_id = p_user and d.source = p_source and d.used_days < d.days and d.expires_at > now())
$$;
revoke all on function app.staff_perk_sales_count(uuid), app.staff_perk_ready(uuid, text), app.staff_perk_open_day(uuid, text) from public, anon, authenticated;
grant execute on function app.staff_perk_sales_count(uuid), app.staff_perk_ready(uuid, text), app.staff_perk_open_day(uuid, text) to service_role;

select pg_temp.patch_fn('app.staff_perk_sync(uuid, timestamptz)'::regprocedure,
  '    v_n := app.staff_perk_total_days(p_user) / s.staff_perk_days_per_free_day;
    select count(*) into v_have from staff_free_days where user_id = p_user and source = ''sales_days'';
    for i in v_have + 1 .. v_n loop',
  '    v_n := app.staff_perk_total_days(p_user) / s.staff_perk_days_per_free_day;
    select count(*) into v_have from staff_free_days where user_id = p_user and source = ''sales_days'' and seq ~ ''^[0-9]+$'';
    -- 6403 (REQ-877): earned after time and closed sales, one open day at a time
    v_n := case when app.staff_perk_ready(p_user, ''sales_days'') and not app.staff_perk_open_day(p_user, ''sales_days'') then least(v_n, v_have + 1) else v_have end;
    for i in v_have + 1 .. v_n loop');
select pg_temp.patch_fn('app.staff_perk_sync(uuid, timestamptz)'::regprocedure,
  '    v_n := app.staff_perk_total_handovers(p_user) / s.staff_perk_handovers_per_free_day;
    select count(*) into v_have from staff_free_days where user_id = p_user and source = ''handovers'';
    for i in v_have + 1 .. v_n loop',
  '    v_n := app.staff_perk_total_handovers(p_user) / s.staff_perk_handovers_per_free_day;
    select count(*) into v_have from staff_free_days where user_id = p_user and source = ''handovers'' and seq ~ ''^[0-9]+$'';
    v_n := case when app.staff_perk_ready(p_user, ''handovers'') and not app.staff_perk_open_day(p_user, ''handovers'') then least(v_n, v_have + 1) else v_have end;
    for i in v_have + 1 .. v_n loop');

-- days already given: hold back what is not earned (not ready, or a second open day)
update staff_free_days d
   set seq = 'held-' || d.seq, expires_at = now(), note = left(coalesce(d.note || ' | ', '') || 'Held back: not earned yet (REQ-877)', 300)
 where d.source in ('sales_days', 'handovers') and d.seq ~ '^[0-9]+$' and d.used_days < d.days and d.expires_at > now()
   and (not app.staff_perk_ready(d.user_id, d.source)
        or exists (select 1 from staff_free_days e where e.user_id = d.user_id and e.source = d.source and e.seq ~ '^[0-9]+$' and e.used_days < e.days and e.expires_at > now()
                    and (e.earned_at, e.id) < (d.earned_at, d.id)));
