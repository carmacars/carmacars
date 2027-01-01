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
  -- read from the photos on this booking now (a reused licence keeps the reads of its document), then the driver's newest read, then the record
  select nullif(regexp_replace(upper(coalesce(
    (select l.licence_number from app.id_review_set(p_booking, p_driver) s join verification_uploads u on u.id in (s.front, s.back)
       join licence_reads l on l.document_id = u.document_id and l.driver_id = p_driver
      where l.licence_number is not null order by (l.source = 'barcode') desc, l.created_at desc limit 1),
    (select l.licence_number from licence_reads l where l.driver_id = p_driver and l.licence_number is not null order by l.created_at desc, (l.source = 'barcode') desc limit 1),
    (select d.licence_number from drivers d where d.id = p_driver), '')), '[^A-Z0-9]', '', 'g'), '')
$$;
-- the newest answer for the licence in use; another number (a new licence) starts with none
create function app.licence_province_last(p_booking uuid, p_driver uuid) returns public.licence_province_checks
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select c from licence_province_checks c
   where c.driver_id = p_driver and c.licence_number = (select app.licence_number_in_use(p_booking, p_driver))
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
  if coalesce(p ->> 'result', '') not in ('valid', 'not_valid', 'interlock', 'not_found') or length(btrim(coalesce(p ->> 'source', ''))) not between 2 and 80 then
    raise exception 'The answer or the name of the service is not one we know' using errcode = '22023';
  end if;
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
        else 'The province that issued this licence tells us it cannot be used for this rental today. If that has been put right, send both sides of the licence again. If not, this driver cannot be on the rental: write to us and we help you change the driver.' end);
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
-- one To do for the Fleet team while a refused driver is on a booking that starts within a day. It needs no photo and no ask; when
-- the renter was asked it waits an hour for them. It closes by itself once the province says valid, the driver is off, or the booking ended
create function app.licence_province_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r record;
  n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'Settled: the licence is valid, the driver is off the booking, or the booking ended'
    from bookings b
   where t.task_type = 'licence_exception' and t.status in ('open', 'in_progress', 'waiting') and t.dedupe_key like 'licence_exception:%:province' and b.id = t.booking_id
     and (b.handed_over_at is not null or b.status::text not in ('pending_payment', 'confirmed')
          or not exists (select 1 from booking_drivers d where d.booking_id = b.id and t.dedupe_key = 'licence_exception:' || b.id || ':' || d.driver_id || ':province'
                                                          and app.licence_province_why(b.id, d.driver_id) is not null));
  for r in select b.id, b.booking_number, b.pickup_at, b.vehicle_id, b.renter_id, d.driver_id, d.full_name, app.licence_province_why(b.id, d.driver_id) as why,
                  (app.licence_province_last(b.id, d.driver_id)).checked_at as checked_at
             from (select distinct c.driver_id from licence_province_checks c where c.result <> 'valid') x
             join booking_drivers d on d.driver_id = x.driver_id
             join bookings b on b.id = d.booking_id
            where b.status::text in ('pending_payment', 'confirmed') and b.handed_over_at is null and not coalesce(b.is_placeholder, false)
              and b.pickup_at between p_now - interval '3 hours' and p_now + interval '24 hours' loop
    continue when r.why is null or exists (select 1 from licence_asks a where a.booking_id = r.id and a.driver_id = r.driver_id and a.code = 'province' and a.asked_at >= p_now - interval '1 hour');
    -- closed by a person after this answer: not raised again for the same answer
    continue when exists (select 1 from tasks t where t.dedupe_key = 'licence_exception:' || r.id || ':' || r.driver_id || ':province' and t.created_at >= r.checked_at
                            and (t.status <> 'done' or coalesce(t.completion_note, '') not like 'Settled: the licence is valid,%'));
    perform app.raise_task(p_type => 'licence_exception', p_title => format('%s: the province refuses this licence, call the renter', r.booking_number),
      p_detail => format('%s. Driver: %s. Pickup %s. They have it put right and send the licence again, or this driver comes off the booking and another driver is added. The car is not released with this driver on it.', r.why, r.full_name, app.fmt_at(r.pickup_at)),
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => r.pickup_at, p_priority => 'urgent', p_queue => 'fleet',
      p_dedupe => 'licence_exception:' || r.id || ':' || r.driver_id || ':province');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.licence_province_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.licence_province_sweep(timestamptz) to service_role;
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)', $o$  return n;$o$, $n$  perform app.licence_province_sweep(p_now);   -- 7948: after the asks, which it waits for
  return n;$n$);
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)', $o$   where t.task_type = 'licence_exception' and t.status in$o$, $n$   where t.task_type = 'licence_exception' and t.dedupe_key not like '%:province' and t.status in$n$);   -- 7948: closed by its own sweep
alter table public.licence_asks drop constraint licence_asks_code_check;
alter table public.licence_asks add constraint licence_asks_code_check check (code in ('front_photo', 'back_photo', 'expired', 'class', 'not_ontario', 'province'));
-- a licence on file from an earlier rental is not used again against the province
select pg_temp.patch_fn('app.driver_licence_approved_for(uuid, uuid)', $o$  select p_driver is not null
$o$, $n$  select p_driver is not null and app.licence_province_why(p_booking, p_driver) is null   -- 7948
$n$);
select pg_temp.patch_fn('app.licence_reuse(uuid, uuid, uuid)', $o$  if b.id is null or dv.id is null then return 0; end if;$o$,
  $n$  if b.id is null or dv.id is null or app.licence_province_why(p_booking, p_driver) is not null then return 0; end if;   -- 7948$n$);
-- the car: no release while any driver's licence is refused by the province. It is its own line in the override list, so an Admin's written
-- override still works, and a pickup or a trip that already happened can still be recorded
select pg_temp.patch_fn('app.override_label(text)', $o$select case p_code when 'plate'$o$, $n$select case p_code when 'licence_province' then 'The province refuses a driver''s licence' when 'plate'$n$);
select pg_temp.patch_fn('app.handover_blockers(uuid, uuid, text, jsonb)', $o$  return v;$o$, $n$  if p_kind in ('pickup', 'past_trip') and exists (select 1 from booking_drivers d where d.booking_id = p_booking and app.licence_province_why(p_booking, d.driver_id) is not null) then   -- 7948
    v := v || jsonb_build_array(jsonb_build_object('code', 'licence_province', 'label', app.override_label('licence_province')));
  end if;
  return v;$n$);
select pg_temp.patch_fn('app.pickup_record_booked_time(uuid, uuid, text)', $o$'addons', 'agreement'],$o$, $n$'addons', 'agreement']
            || case when p_source <> 'staff' or app.user_is_admin(p_by) then array['licence_province'] else '{}'::text[] end,   -- 7948: the car is already back, or an Admin records it; other staff cannot go past it
          $n$);
select pg_temp.patch_fn('app.booking_primary_ontario_guard()', $o$  return new;$o$, $n$  if new.status = 'on_rent' and old.status not in ('on_rent', 'returned') and not app.override_skips(new.id, 'licence_province')   -- 7948; returned: the return is undone
     and exists (select 1 from booking_drivers d where d.booking_id = new.id and app.licence_province_why(new.id, d.driver_id) is not null) then
    raise exception 'Do not release the car: %', (select app.licence_province_why(new.id, d.driver_id) || ' (' || d.full_name || ')' from booking_drivers d
                                                   where d.booking_id = new.id and app.licence_province_why(new.id, d.driver_id) is not null limit 1) using errcode = '23514';
  end if;
  return new;$n$);
-- 7948: the answer goes with the photo it was asked about, as the reads do
select pg_temp.patch_fn('app.licence_reads_purge()', $o$then delete from licence_reads where document_id = new.id; end if;$o$, $n$then
    delete from licence_province_checks c using licence_reads l
     where l.document_id = new.id and c.driver_id = l.driver_id and c.licence_number = regexp_replace(upper(l.licence_number), '[^A-Z0-9]', '', 'g')
       and not exists (select 1 from licence_reads k where k.driver_id = l.driver_id and k.document_id is distinct from new.id and regexp_replace(upper(k.licence_number), '[^A-Z0-9]', '', 'g') = c.licence_number);
    delete from licence_reads where document_id = new.id;
  end if;$n$);
