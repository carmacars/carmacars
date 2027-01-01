-- 7948 (REQ-1527, the owner, Jan 1 2027): "The finance or fleet employee ... should always be doing driver's license checks to make sure
-- the driver's licenses are actually valid." The site reads what is printed on a licence. A suspended licence prints the same card, so only
-- the province knows. This file keeps the province's answer and acts on it, whichever service gives it:
--   valid: shown to staff with the other licence checks. Anything else (not valid, interlock only, not found): the licence is not approved,
--   an approval is taken back, the renter is asked once for a licence that is valid, the car is not released, and close to the pickup the
--   Fleet team gets one To do. A new answer for the same number settles it.
-- A licence nobody has asked the province about yet holds nothing: no booking, no payment, no pickup.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7948: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create table public.licence_province_checks (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete set null,
  licence_number text not null,     -- letters and digits only, as it was asked
  result text not null check (result in ('valid', 'not_valid', 'interlock', 'not_found')),
  source text not null check (length(btrim(source)) between 2 and 80),   -- the service that answered
  reference text,                   -- its own number for the answer
  checked_at timestamptz not null default now()
);
comment on table public.licence_province_checks is '7948 (REQ-1527): what the province answered about a driver''s licence. The newest answer for the number in use counts. The audit log keeps the number out (redact), as for licence_reads.';
create trigger audit_licence_province_checks after insert or delete or update on public.licence_province_checks
  for each row execute function app.audit_row('redact');
create index licence_province_checks_driver on public.licence_province_checks (driver_id, checked_at desc);
create index licence_province_checks_booking on public.licence_province_checks (booking_id);
alter table public.licence_province_checks enable row level security;
create policy admin_all on public.licence_province_checks for select to authenticated using (app.is_admin());
revoke all on public.licence_province_checks from public, anon, authenticated;
grant select on public.licence_province_checks to authenticated;
grant all on public.licence_province_checks to service_role;

create function app.licence_number_in_use(p_booking uuid, p_driver uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select nullif(regexp_replace(upper(coalesce(app.licence_known(p_booking, p_driver) ->> 'licence_number', (select d.licence_number from drivers d where d.id = p_driver), '')), '[^A-Z0-9]', '', 'g'), '')
$$;
-- the newest answer for the licence in use; another number (a new licence) starts with none
create function app.licence_province_last(p_booking uuid, p_driver uuid) returns public.licence_province_checks
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select c from licence_province_checks c
   where c.driver_id = p_driver and c.licence_number = app.licence_number_in_use(p_booking, p_driver)
   order by c.checked_at desc limit 1
$$;
create function app.licence_province_why(p_booking uuid, p_driver uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case (app.licence_province_last(p_booking, p_driver)).result
    when 'not_valid' then 'The province says this licence is not valid'
    when 'interlock' then 'The province says this driver may only drive a car with an ignition interlock'
    when 'not_found' then 'The province has no licence with this number' end
$$;

-- one answer. Server only: the service that is asked, never a person's typing
create function public.server_licence_province_record(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_booking uuid := (p ->> 'booking_id')::uuid;
  v_driver uuid := (p ->> 'driver_id')::uuid;
  v_number text := nullif(regexp_replace(upper(coalesce(p ->> 'licence_number', '')), '[^A-Z0-9]', '', 'g'), '');
  v_why text;
  r record;
  n integer := 0;
begin
  if not exists (select 1 from booking_drivers where booking_id = v_booking and driver_id = v_driver) then raise exception 'The driver is not on this booking' using errcode = 'P0002'; end if;
  if v_number is null then raise exception 'The licence number that was asked is missing' using errcode = '22023'; end if;
  insert into licence_province_checks (driver_id, booking_id, licence_number, result, source, reference)
  values (v_driver, v_booking, v_number, p ->> 'result', p ->> 'source', nullif(btrim(coalesce(p ->> 'reference', '')), ''));
  for r in select b.id, b.status::text as status from bookings b join booking_drivers d on d.booking_id = b.id
            where d.driver_id = v_driver and b.handed_over_at is null and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') loop
    v_why := app.licence_province_why(r.id, v_driver);
    continue when v_why is null;
    -- an approval, by the site or by a person, does not stand against the province
    update verification_uploads set status = 'submitted', auto_approved_at = null, reviewed_by = null, reviewed_at = null
     where booking_id = r.id and driver_id = v_driver and status = 'approved' and kind in ('licence_front', 'licence_back');
    update booking_drivers set identity_verified_on = null where booking_id = r.id and driver_id = v_driver and identity_verified_on is not null;
    perform app.log_booking_event(r.id, 'verification', r.status, r.status, null, v_why, null, 'system', jsonb_build_object('driver_id', v_driver, 'code', 'province'));
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'held', n);
end $$;
revoke all on function public.server_licence_province_record(jsonb), app.licence_number_in_use(uuid, uuid), app.licence_province_last(uuid, uuid), app.licence_province_why(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_licence_province_record(jsonb), app.licence_number_in_use(uuid, uuid), app.licence_province_last(uuid, uuid), app.licence_province_why(uuid, uuid) to service_role;

-- said before anything printed on the card
select pg_temp.patch_fn('app.licence_issue(uuid, uuid)', $o$  select * into fr from licence_reads where upload_id = s.front order by created_at desc limit 1;$o$,
  $n$  if app.licence_province_why(p_booking, p_driver) is not null then   -- 7948
    return jsonb_build_object('code', 'province', 'upload', s.front, 'kind', 'licence_front', 'why', app.licence_province_why(p_booking, p_driver),
      'ask', case (app.licence_province_last(p_booking, p_driver)).result
        when 'not_found' then 'The province has no licence with the number we read. Send a new, sharp photo of both sides of the licence.'
        else 'The province that issued this licence tells us it cannot be used for this rental today. If that has been put right, send both sides of the licence again. If not, add a main driver who has a valid licence.' end);
  end if;
  select * into fr from licence_reads where upload_id = s.front order by created_at desc limit 1;$n$);
-- a line for staff, only once the province was asked
select pg_temp.patch_fn('app.licence_checks(uuid, uuid)', $o$  -- front and back the same licence$o$,
  $n$  if (app.licence_province_last(p_booking, p_driver)).id is not null then   -- 7948
    v := v || jsonb_build_object('key', 'province', 'label', 'Valid with the province', 'ok', app.licence_province_why(p_booking, p_driver) is null,
      'detail', coalesce(app.licence_province_why(p_booking, p_driver) || ', ', '') || 'asked ' || app.fmt_at((app.licence_province_last(p_booking, p_driver)).checked_at));
  end if;
  -- front and back the same licence$n$);
-- the person at the car cannot approve it, and it is no "I checked the original" question
select pg_temp.patch_fn('app.field_licence_decide(uuid, uuid, boolean, text)', $o$'not_ontario', 'age')$o$, $n$'not_ontario', 'age', 'province')$n$);
select pg_temp.patch_fn('app.field_licence_approve_all(uuid, jsonb)', $o$'not_ontario', 'age')$o$, $n$'not_ontario', 'age', 'province')$n$);
-- the renter did not put it right within the hour and the pickup is within a day: one To do for the Fleet team
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)', $o$in ('expired', 'class', 'not_ontario')$o$, $n$in ('expired', 'class', 'not_ontario', 'province')$n$);
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)', $o$p_priority => 'urgent', p_queue => 'cs',$o$, $n$p_priority => 'urgent', p_queue => case when v ->> 'code' = 'province' then 'fleet' else 'cs' end,   -- 7948
       $n$);
alter table public.licence_asks drop constraint licence_asks_code_check;
alter table public.licence_asks add constraint licence_asks_code_check check (code in ('front_photo', 'back_photo', 'expired', 'class', 'not_ontario', 'province'));
-- a licence on file from an earlier rental is not used again against the province
select pg_temp.patch_fn('app.driver_licence_approved_for(uuid, uuid)', $o$  select p_driver is not null
$o$, $n$  select p_driver is not null and app.licence_province_why(p_booking, p_driver) is null   -- 7948
$n$);
select pg_temp.patch_fn('app.licence_reuse(uuid, uuid, uuid)', $o$  if b.id is null or dv.id is null then return 0; end if;$o$,
  $n$  if b.id is null or dv.id is null or app.licence_province_why(p_booking, p_driver) is not null then return 0; end if;   -- 7948$n$);
-- the car: no release while any driver's licence is refused by the province. An Admin's written override of the licence rule stays possible
select pg_temp.patch_fn('app.booking_primary_ontario_guard()', $o$  return new;$o$, $n$  if new.status = 'on_rent' and old.status is distinct from 'on_rent' and not app.override_skips(new.id, 'ontario_licence')
     and exists (select 1 from booking_drivers d where d.booking_id = new.id and app.licence_province_why(new.id, d.driver_id) is not null) then   -- 7948
    raise exception 'Do not release the car: %', (select app.licence_province_why(new.id, d.driver_id) || ' (' || d.full_name || ')' from booking_drivers d
                                                   where d.booking_id = new.id and app.licence_province_why(new.id, d.driver_id) is not null limit 1) using errcode = '23514';
  end if;
  return new;$n$);
