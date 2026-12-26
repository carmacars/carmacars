-- 7863 (REQ-1466, owner Dec 26 2026: "Why does it say 3 cars are late to be returned back? ... I'm pretty sure all these
-- cars are still on bookings."): a renter who is keeping the car is not late. They are extending and we wait for payment.
-- Keeping = a person marked it with a pay-by time, or (to the end of the return day) an extension waits for payment or
-- the "keeping the car?" To do was answered EXTENDING. After that time, unpaid, the car is late again.
-- While keeping, the "late" counts and lists show it as waiting for payment. Late notices and To dos are unchanged
-- (the owner, Dec 26, chose to let the notices send).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7863: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create table public.booking_keeping (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  return_at timestamptz not null,   -- the due-back time the mark is for: an extension moves it and ends the mark
  pay_by timestamptz not null,
  note text,
  set_by uuid references public.users(id),
  set_at timestamptz not null default now()
);
alter table public.booking_keeping enable row level security;
create policy admin_all on public.booking_keeping to authenticated using (app.is_admin()) with check (app.is_admin());
grant select on public.booking_keeping to authenticated;
grant all on public.booking_keeping to service_role;
create trigger audit_booking_keeping after insert or update or delete on public.booking_keeping for each row execute function app.audit_row();

-- until when a car past (or near) its return counts as kept and waiting for payment; null when it does not
create function app.keeping_until(p_booking uuid, p_now timestamptz default now()) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.until from (
    select coalesce(
             (select k.pay_by from booking_keeping k where k.booking_id = b.id and k.return_at = b.return_at),
             case when exists (select 1 from booking_extensions e where e.booking_id = b.id and e.status in ('requested', 'approved')
                                  and not e.rolling and e.previous_return_at = b.return_at)
                    or exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'extend_ask' and t.status = 'done'
                                  and t.dedupe_key like 'extend_ask:' || b.id || ':' || floor(extract(epoch from b.return_at))::bigint || ':%'
                                  and btrim(t.completion_note) ~* '^extending')
                  then greatest((date_trunc('day', b.return_at at time zone 'America/Toronto') + interval '1 day') at time zone 'America/Toronto',
                                b.return_at + interval '6 hours') end) as until
      from bookings b
     where b.id = p_booking and b.status in ('on_rent', 'confirmed') and b.checked_in_at is null) x
   where x.until > p_now
$$;

create function app.keeping_state(p_by uuid, p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_may_handover(p_by) or app.user_runs_fleet(p_by) or app.user_va_has(p_by, 'cs')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  return jsonb_build_object('until', app.keeping_until(p_booking), 'may_mark', app.user_runs_fleet(p_by) or app.user_va_has(p_by, 'cs'),
    'note', (select k.note from booking_keeping k join bookings b on b.id = k.booking_id and b.return_at = k.return_at where b.id = p_booking));
end $$;

-- pay_by in the future: keeping until then. Empty: not keeping (the car is late again if its time has passed).
create function app.keeping_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_until timestamptz := nullif(p ->> 'pay_by', '')::timestamptz; v_note text := left(nullif(btrim(p ->> 'note'), ''), 500);
begin
  if not (app.user_runs_fleet(p_by) or app.user_va_has(p_by, 'cs')) then
    raise exception 'Fleet, customer service or an Admin marks a renter as keeping the car' using errcode = '42501';
  end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = p ->> 'booking' for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status not in ('on_rent', 'confirmed') or b.checked_in_at is not null then raise exception 'The car is not out' using errcode = '23514'; end if;
  if v_until is not null and (v_until <= now() or v_until > now() + interval '7 days') then
    raise exception 'The pay-by time is within the next 7 days' using errcode = '22023';
  end if;
  insert into booking_keeping (booking_id, return_at, pay_by, note, set_by)
  values (b.id, b.return_at, coalesce(v_until, now()), v_note, p_by)
  on conflict (booking_id) do update set return_at = excluded.return_at, pay_by = excluded.pay_by, note = excluded.note,
    set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('until', app.keeping_until(b.id));
end $$;

revoke all on function app.keeping_until(uuid, timestamptz),
  app.keeping_state(uuid, uuid), app.keeping_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.keeping_until(uuid, timestamptz),
  app.keeping_state(uuid, uuid), app.keeping_set(uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$n$  if (p_call = 'ops_do' and p_name = 'keeping_set') or (p_call = 'ops_read' and p_name = 'keeping') then
    perform set_config('app.va_active', coalesce(p ->> '_va', ''), true);
    perform app.door_begin(p_user, p_aal);
    if p_name = 'keeping' then return app.keeping_state(p_user, (p ->> 'booking')::uuid); end if;
    return app.keeping_set(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$n$);

-- the lists: Admin overview, check-outs today and due
select pg_temp.patch_fn('app.admin_dashboard_0030(uuid)'::regprocedure,
  $o$where b.status = 'on_rent' and b.return_at < now()), '[]'::jsonb),$o$,
  $n$where b.status = 'on_rent' and b.return_at < now() and app.keeping_until(b.id) is null), '[]'::jsonb),
    'keeping', coalesce((select jsonb_agg(jsonb_build_object('booking_number', b.booking_number, 'vehicle', app.vehicle_name(b.vehicle_id),
                          'renter', r.legal_name, 'pay_by', app.keeping_until(b.id)) order by b.return_at)
                         from bookings b join renters r on r.id = b.renter_id
                        where b.status = 'on_rent' and b.return_at < now() and app.keeping_until(b.id) is not null), '[]'::jsonb),$n$);
select pg_temp.patch_fn('app.handovers_today(uuid)'::regprocedure,
  $o$'late', b.return_at < now(),$o$,
  $n$'late', b.return_at < now() and app.keeping_until(b.id) is null, 'keeping_until', app.keeping_until(b.id),$n$);
select pg_temp.patch_fn('app.handovers_due(uuid,jsonb)'::regprocedure,
  $o$'late', b.return_at < now(),$o$,
  $n$'late', b.return_at < now() and app.keeping_until(b.id) is null, 'keeping_until', app.keeping_until(b.id),$n$);
-- the Admin home (To do): its returns list and "cars late" link
select pg_temp.patch_fn('app.admin_todo_0054(uuid)'::regprocedure,
  $o$'late', b.return_at < now()) order by b.return_at)$o$, $n$'late', b.return_at < now() and app.keeping_until(b.id) is null) order by b.return_at)$n$);
select pg_temp.patch_fn('app.admin_todo_0054(uuid)'::regprocedure,
  $o$'late', (select count(*) from bookings b where b.status = 'on_rent' and b.return_at < now()));$o$,
  $n$'late', (select count(*) from bookings b where b.status = 'on_rent' and b.return_at < now() and app.keeping_until(b.id) is null));$n$);
-- the late panel keeps its steps and buttons, and says the car is kept
select pg_temp.patch_fn('app.late_panel(uuid)'::regprocedure,
  $o$'late', app.booking_is_out(b) and b.return_at < now(),$o$,
  $n$'late', app.booking_is_out(b) and b.return_at < now(), 'keeping_until', app.keeping_until(b.id),$n$);
-- Bookings, Now
select pg_temp.patch_fn('app.fleet_board(timestamptz)'::regprocedure,
  $o$'due', case when l.is_out and l.return_at < p_now then 'overdue'$o$,
  $n$'due', case when l.is_out and l.return_at < p_now and app.keeping_until(l.id, p_now) is not null then 'keeping'
                         when l.is_out and l.return_at < p_now then 'overdue'$n$);
select pg_temp.patch_fn('app.fleet_board(timestamptz)'::regprocedure,
  $o$'minutes_late', case when l.is_out and l.return_at < p_now then$o$,
  $n$'minutes_late', case when l.is_out and l.return_at < p_now and app.keeping_until(l.id, p_now) is null then$n$);
-- the staff assistant's answers
select pg_temp.patch_fn('app.assistant_look(uuid,jsonb)'::regprocedure,
  $o$'late', y.side = 'return' and y.status = 'on_rent' and y.return_at < now(),$o$,
  $n$'late', y.side = 'return' and y.status = 'on_rent' and y.return_at < now() and app.keeping_until(y.id) is null,$n$);
select pg_temp.patch_fn('app.assistant_look(uuid,jsonb)'::regprocedure,
  $o$'late', b.status = 'on_rent' and b.return_at < now(),$o$,
  $n$'late', b.status = 'on_rent' and b.return_at < now() and app.keeping_until(b.id) is null,$n$);

-- the connector: mark_keeping_car runs the same door call as the booking page's button, previewed then confirmed
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'mark_keeping_car' then '{"call":"ops_do","name":"keeping_set","target":"booking"}'::jsonb$n$);

