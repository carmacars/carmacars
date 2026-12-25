-- 7366 (REQ-1268, owner Dec 21: a car still out with its renter (CC-10023, overdue since Dec 15) got an offer for Jan 1 to 4
-- and an agent told the new renter "The car is free on those dates"). Two faults:
--   1. The site marked CC-10023 returned on the renter's own say-so: the one-tap "I returned it" report completes the trip at
--      once when it carries an odometer, a fuel level and any photo (0545 handover_complete_enough), and the nightly
--      close-as-returned job (5831) closes a booking on a message such as "the car is back". Nothing checked the car itself.
--   2. No offer route looked at whether the car is back. Availability only reads booked dates, so an overdue rental (return time
--      past, still on rent) blocked nothing after its return time.
-- Now:
--   - app.car_out_blocker(vehicle, ignore) is the one check: the car has a booking on rent past its return time, or a booking
--     marked returned on the word of the renter or a message that no person has confirmed (a return_checks row, open).
--   - app.vehicle_is_available (and the blocker text of app.vehicle_blocker) refuse such a car for any window that ends in the
--     future. Every route reads that function: send_offer, offer_revise, staff approval, book_offer_now, instant booking,
--     confirm, pay later, the agents and the connector. An Admin's audited offer override (app.offer_override_on) or overlap
--     override still passes; the booking that is out can itself be extended (it is ignored by its own check).
--   - A renter's own return report no longer completes the trip by itself (program setting self_return_auto_complete, off):
--     it waits for the staff Confirm that 0532 already puts on a To do.
--   - A booking closed from a message, or a returned booking whose renter then writes or calls as if the car is still theirs,
--     opens a return check and a Fleet To do "Is CC-x really back?". Completing the To do clears the check.
-- No applied migration is edited: the functions are wrapped or patched in place (the patch refuses when its text is not found).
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

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7366: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the return checks
create table return_checks (
  booking_id  uuid primary key references bookings (id) on delete cascade,
  vehicle_id  uuid not null references vehicles (id),
  reason      text not null check (reason in ('renter_report', 'message_evidence', 'later_contact')),
  detail      text,
  raised_at   timestamptz not null default now(),
  cleared_at  timestamptz,
  cleared_by  uuid references users (id)
);
create index return_checks_open_idx on return_checks (vehicle_id) where cleared_at is null;
alter table return_checks enable row level security;
create policy admin_all on return_checks for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on return_checks from public, anon;
comment on table return_checks is 'REQ-1268 (7366): a booking marked returned with no person having seen the car (the renter''s own report, a message, or the renter writing later as if she still has it). While open, the car takes no new offer or booking.';
create trigger audit_return_checks after insert or update or delete on return_checks for each row execute function app.audit_row();

alter table program_settings add column if not exists self_return_auto_complete boolean not null default false;
comment on column program_settings.self_return_auto_complete is 'REQ-1268 (7366): true lets the renter''s own return report (odometer, fuel, a photo) complete the trip at once; false (default) leaves it for staff to confirm.';

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('return_unconfirmed', 'fleet', 'Is the car really back?', 'high', 'opening_minutes', 120,
   'REQ-1268: a booking was marked returned on the renter''s word or a message, or the renter wrote or called after as if she still has the car. Look at the car (tracker, photos, ask the renter). Mark this done only when you have seen it is back: until then the car takes no new offer. If it is still out, undo the return on the booking.', 'person', 'A live rental: only a person who has seen the car closes it')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description,
  auto_close = excluded.auto_close, auto_close_note = excluded.auto_close_note;

-- the To do closes the check
create function app.return_check_task_done() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.task_type = 'return_unconfirmed' and new.status = 'done' and old.status is distinct from 'done' and new.booking_id is not null then
    update return_checks set cleared_at = now(), cleared_by = coalesce(new.completed_by, cleared_by) where booking_id = new.booking_id and cleared_at is null;
  end if;
  return new;
end $$;
revoke all on function app.return_check_task_done() from public, anon, authenticated;
grant execute on function app.return_check_task_done() to service_role;
create trigger tasks_return_check_done after update of status on tasks for each row execute function app.return_check_task_done();

create function app.return_check_open(p_booking uuid, p_reason text, p_detail text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.vehicle_id is null then return; end if;
  insert into return_checks (booking_id, vehicle_id, reason, detail) values (b.id, b.vehicle_id, p_reason, left(p_detail, 600))
  on conflict (booking_id) do update set reason = excluded.reason, detail = excluded.detail, raised_at = now(), cleared_at = null, cleared_by = null
    where return_checks.cleared_at is null;
  perform app.raise_task(p_type => 'return_unconfirmed',
    p_title => left(format('%s: is the %s really back?', b.booking_number, coalesce(app.vehicle_name(b.vehicle_id), 'car')), 200),
    p_detail => left(p_detail, 2000), p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,
    p_dedupe => 'return_unconfirmed:' || b.id);
end $$;

revoke all on function app.return_check_open(uuid, text, text) from public, anon, authenticated;
grant execute on function app.return_check_open(uuid, text, text) to service_role;

-- ================================================================ 2. the one check
create function app.car_out_blocker(p_vehicle uuid, p_ignore uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select format('%s is still out: due back %s and not returned or extended', b.booking_number, app.fmt_at(b.return_at))
       from bookings b
      where b.vehicle_id = p_vehicle and b.status = 'on_rent' and b.return_at < now() and not coalesce(b.is_placeholder, false)
        and b.id is distinct from p_ignore
      order by b.return_at limit 1),
    (select format('%s was marked returned but no person has seen the car back (%s)', b.booking_number, replace(c.reason, '_', ' '))
       from return_checks c join bookings b on b.id = c.booking_id
      where c.vehicle_id = p_vehicle and c.cleared_at is null and b.status in ('returned', 'closed') and c.raised_at > now() - interval '45 days'
        and b.id is distinct from p_ignore
      order by c.raised_at limit 1))
$$;
revoke all on function app.car_out_blocker(uuid, uuid) from public, anon, authenticated;
grant execute on function app.car_out_blocker(uuid, uuid) to service_role;

alter function app.vehicle_is_available(uuid, timestamptz, timestamptz, uuid) rename to vehicle_is_available_pre7366;
create function app.vehicle_is_available(p_vehicle uuid, p_from timestamptz, p_to timestamptz, p_ignore_booking uuid default null) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_to is not null and p_to > now() and not app.offer_override_on()
     and not exists (select 1 from bookings x where x.id = p_ignore_booking and x.overlap_override_at is not null)
     and app.car_out_blocker(p_vehicle, p_ignore_booking) is not null then
    return false;
  end if;
  return app.vehicle_is_available_pre7366(p_vehicle, p_from, p_to, p_ignore_booking);
end $$;
select pg_temp.copy_grants('app.vehicle_is_available(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'app.vehicle_is_available_pre7366(uuid, timestamptz, timestamptz, uuid)'::regprocedure);
revoke all on function app.vehicle_is_available_pre7366(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

alter function app.vehicle_blocker(uuid, timestamptz, timestamptz, uuid) rename to vehicle_blocker_pre7366;
create function app.vehicle_blocker(p_vehicle uuid, p_from timestamptz, p_to timestamptz, p_ignore_booking uuid default null) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v text := app.vehicle_blocker_pre7366(p_vehicle, p_from, p_to, p_ignore_booking);
begin
  if v is null and p_to is not null and p_to > now() then return app.car_out_blocker(p_vehicle, p_ignore_booking); end if;
  return v;
end $$;
select pg_temp.copy_grants('app.vehicle_blocker(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'app.vehicle_blocker_pre7366(uuid, timestamptz, timestamptz, uuid)'::regprocedure);
revoke all on function app.vehicle_blocker_pre7366(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

-- ================================================================ 3. a renter's own report is not proof
select pg_temp.patch_fn('public.server_return_claim_submit_pre0910(uuid, jsonb, uuid)'::regprocedure,
  $o$if b.status <> 'on_rent' or not app.handover_complete_enough(c.odometer_km, c.fuel_pct, c.photos) then return v; end if;$o$,
  $n$if b.status <> 'on_rent' or not app.handover_complete_enough(c.odometer_km, c.fuel_pct, c.photos)
     or not coalesce((app.settings()).self_return_auto_complete, false) then return v; end if;$n$);

-- ================================================================ 4. a return on a message needs a person too
alter function app.close_returned_one(uuid, timestamptz) rename to close_returned_one_pre7366;
create function app.close_returned_one(p_booking uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.close_returned_one_pre7366(p_booking, p_now);
begin
  if r ->> 'result' = 'closed' then
    perform app.return_check_open(p_booking, 'message_evidence',
      'Closed as returned from the renter''s own message, text or call, not from a person seeing the car: ' || coalesce((select rc.quote from return_closures rc where rc.booking_id = p_booking), ''));
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.close_returned_one(uuid, timestamptz)'::regprocedure, 'app.close_returned_one_pre7366(uuid, timestamptz)'::regprocedure);
revoke all on function app.close_returned_one_pre7366(uuid, timestamptz) from public, anon, authenticated;

-- ================================================================ 5. the renter writes as if she still has the car
create function app.job_return_recheck(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_pat constant text := '(\m(extend|extension|extending)\M|\mstill (have|got|with|using|driving)\M|\mkeep(ing)? (the|it|this)\M|\manother (day|week|month)\M|\mmy (rental|booking)\M[^.!?]{0,40}\m(ends|due|expires)\M)';
  v_n integer := 0;
begin
  for r in
    select b.id, b.booking_number, b.checked_in_at as back_at, q.src, q.found_at, q.body
      from bookings b
      join lateral (
        select 'text' as src, m.occurred_at as found_at, left(btrim(m.body), 300) as body from messages m
         where m.direction = 'inbound' and m.body ~* v_pat and m.occurred_at > b.checked_in_at and m.occurred_at <= p_now
           and (m.booking_id = b.id or (m.booking_id is null and m.renter_id = b.renter_id))
        union all
        select 'text', a.started_at, left(btrim(a.body), 300) from phone_activity a
         where a.kind = 'text' and a.direction = 'in' and a.body ~* v_pat and a.started_at > b.checked_in_at and a.started_at <= p_now
           and (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id))
        union all
        select 'call', a.started_at, left(btrim(seg ->> 'text'), 300) from phone_activity a
          cross join lateral jsonb_array_elements(case when jsonb_typeof(a.transcript) = 'array' then a.transcript else '[]'::jsonb end) seg
         where a.kind = 'call' and seg ->> 'text' ~* v_pat and a.started_at > b.checked_in_at and a.started_at <= p_now
           and (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id))
        order by 2 desc limit 1) q on true
     where b.status = 'returned' and b.checked_in_at > p_now - interval '14 days' and b.booking_type <> 'owner'
       and not exists (select 1 from return_checks c where c.booking_id = b.id)
       -- a later rental of the car already started: the car is out on that one, not on this
       and not exists (select 1 from bookings x where x.vehicle_id = b.vehicle_id and x.id <> b.id and x.status = 'on_rent')
  loop
    perform app.return_check_open(r.id, 'later_contact', format('After the return was recorded (%s) the renter %s: "%s"',
      app.fmt_at(r.back_at), case r.src when 'call' then 'said on a call' else 'wrote' end, r.body));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function app.job_return_recheck(timestamptz) from public, anon, authenticated;
grant execute on function app.job_return_recheck(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-return-recheck', '23 * * * *', $q$select app.job_return_recheck()$q$);
  end if;
end $$;

-- ================================================================ 6. a rental out for days with no signed agreement
-- CC-10023 was out from Oct 27 with no signature: the link went out on Oct 27 and Nov 24 only, the agreement was voided and
-- reopened eight times, and no To do ever named it. An on-rent booking whose renter has not signed after 2 days gets a Fleet To do.
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('rental_out_unsigned', 'fleet', 'The car is out and the renter has not signed', 'high', 'opening_minutes', 240,
   'REQ-1268: a rental has been on rent for 2 days or more and the renter has not signed the agreement. Call the renter, resend the signing link, or end the rental.', 'person', 'A live rental: only a person closes it')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description,
  auto_close = excluded.auto_close, auto_close_note = excluded.auto_close_note;

create function app.job_unsigned_out(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_n integer := 0;
begin
  for r in
    select b.id, b.booking_number, b.vehicle_id, b.renter_id, coalesce(b.handed_over_at, b.pickup_at) as out_at
      from bookings b
     where b.status = 'on_rent' and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.insurer_id is null
       and b.insurer_adjuster_id is null and b.insurer_rate_id is null and not coalesce(b.is_placeholder, false) and coalesce(b.handed_over_at, b.pickup_at) < p_now - interval '2 days'
       and not exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status in ('signed', 'completed') and a.renter_signed_at is not null)
     order by 5 limit 100
  loop
    perform app.raise_task(p_type => 'rental_out_unsigned',
      p_title => left(format('%s: out since %s and the renter has not signed', r.booking_number, app.fmt_at(r.out_at)), 200),
      p_detail => 'The signing link may have gone out once or twice and been missed. Call the renter and resend it from the booking.',
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => 'rental_out_unsigned:' || r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function app.job_unsigned_out(timestamptz) from public, anon, authenticated;
grant execute on function app.job_unsigned_out(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-unsigned-out', '37 * * * *', $q$select app.job_unsigned_out()$q$);
  end if;
end $$;

-- ================================================================ 7. "Please sign by ." and the silent re-issue
-- (a) The ready email read "Please sign by ." because the date was an empty text, which coalesce keeps. An empty date now falls
--     back to the pickup, or to "today" for a rental already out.
select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$else coalesce(v ->> 'offer_expires_at', app.fmt_at(b.pickup_at)) end,$o$,
  $n$else coalesce(nullif(btrim(v ->> 'offer_expires_at'), ''), case when b.pickup_at < now() then 'today' else app.fmt_at(b.pickup_at) end) end,$n$);

-- (b) A rental added by staff (or after the trip) that gets a new agreement version (the old one voided) sent the renter nothing:
--     only the first open path emitted the ready email. CC-10023 was voided and reopened 8 times with two emails in 7 weeks.
--     Now a re-issued agreement emails its renter the new link, at most once a day for the booking.
alter function app.open_rental_agreement(uuid, uuid, text, text, text, text) rename to open_rental_agreement_pre7366;
create function app.open_rental_agreement(p_booking uuid, p_by uuid, p_template_version text, p_document_sha256 text, p_storage_path text, p_storage_bucket text default 'agreements') returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_prev uuid;
  v_id uuid;
  s record;
begin
  select * into b from bookings where id = p_booking;
  select a.id into v_prev from rental_agreements a where a.booking_id = p_booking and a.status = 'open' limit 1;
  v_id := app.open_rental_agreement_pre7366(p_booking, p_by, p_template_version, p_document_sha256, p_storage_path, p_storage_bucket);
  if b.id is not null and (app.booking_added_live(b) or app.booking_after_trip(b)) and v_id is distinct from v_prev
     and exists (select 1 from rental_agreements x where x.booking_id = p_booking and x.id <> v_id)
     and not exists (select 1 from app_events e where e.code = 'renter_agreement_ready' and e.payload ->> 'booking_id' = p_booking::text
                      and e.created_at > now() - interval '1 day') then
    for s in select g.id, g.signer_name, g.signer_email, g.user_id from rental_agreement_signers g
              where g.agreement_id = v_id and g.signer_role = 'renter' and nullif(btrim(coalesce(g.signer_email, '')), '') is not null
    loop
      perform app.emit_event('renter_agreement_ready', 'rental_agreement', v_id,
        jsonb_build_object('booking_id', p_booking, 'booking_number', b.booking_number,
                           'agreement_number', (select a.agreement_number from rental_agreements a where a.id = v_id), 'signer_id', s.id,
                           'signer_role', 'renter', 'signer_name', s.signer_name, 'signer_email', s.signer_email,
                           'signer_user_id', s.user_id, 'reissued', true),
        'renter_agreement_ready:' || v_id || ':' || s.id);
    end loop;
  end if;
  return v_id;
end $$;
select pg_temp.copy_grants('app.open_rental_agreement(uuid, uuid, text, text, text, text)'::regprocedure, 'app.open_rental_agreement_pre7366(uuid, uuid, text, text, text, text)'::regprocedure);
revoke all on function app.open_rental_agreement_pre7366(uuid, uuid, text, text, text, text) from public, anon, authenticated;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
