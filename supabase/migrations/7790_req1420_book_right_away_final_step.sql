-- 7790 (REQ-1420, REQ-1106, REQ-1242): "Book right away" is the final step of a request, and it can really happen.
-- Until now a request became an instant booking only when renters.identity_status was 'verified', which needs a person to
-- approve the selfie. Since 7669 (REQ-1377, REQ-1367) the website approves the licence and the face is compared at the
-- handover, so a renter who booked for the first time could finish everything and still wait for a person.
-- Now: address and mobile on file, the licence approved and the selfie sent is enough for the request to become an offer the
-- renter approves, signs and pays. The handover still checks the face. Gold and Book instantly keep their own rule.
-- One function (app.request_instant_path) says what is left, for the page, the pop-up, the email and the conversion itself.
-- SCHEMA_MARKER 7790.

-- ---------------------------------------------------------------- 1. what stops a renter whatever they send
create function app.instant_stop_reason(p_renter uuid) returns text
  language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when not coalesce((app.settings()).instant_book_repeat_enabled, false) then 'Instant booking is switched off'
    when r.instant_book_revoked_at is not null then 'Taken away by an Admin' || coalesce(': ' || r.instant_book_revoked_reason, '')
    when coalesce(r.is_blocked, false) then 'The renter is blocked'
    when exists (select 1 from bookings b join incidents i on i.booking_id = b.id where b.renter_id = r.id) then 'A damage or claim on a past rental'
    when exists (select 1 from bookings b join booking_line_items li on li.booking_id = b.id where b.renter_id = r.id and li.voided_at is null and li.amount_cents > 0
                   and li.charge_type in ('damage_at_cost', 'deductible', 'loss_of_use', 'recovery_cost')) then 'A damage or claim on a past rental'
    when exists (select 1 from bookings b where b.renter_id = r.id and b.status in ('returned', 'closed') and app.booking_balance_open(b.id) > 0) then 'Money owing on a past rental'
  end from renters r where r.id = p_renter
$$;

create or replace function app.instant_book_check(p_renter uuid) returns jsonb
  language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r renters;
  v_done integer;
  v_why text;
begin
  select * into r from renters where id = p_renter;
  if r.id is null then return jsonb_build_object('eligible', false, 'reason', 'No renter'); end if;
  select count(*) into v_done from bookings b where b.renter_id = r.id and b.status = 'closed' and b.booking_type <> 'owner';
  v_why := coalesce(app.instant_stop_reason(r.id), case
    when r.identity_status::text <> 'verified' then 'The licence is not verified'
    when not app.renter_profile_complete(r.id) then 'The profile is not complete (name, date of birth, home address, mobile and email)' end);
  return jsonb_build_object('eligible', v_why is null, 'reason', v_why, 'completed', v_done, 'needed', 0, 'profile_complete', app.renter_profile_complete(r.id),
    'revoked_at', r.instant_book_revoked_at, 'revoked_reason', r.instant_book_revoked_reason);
end $$;

-- the details of a complete profile, without the ID
create function app.renter_details_done(r renters) returns boolean language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select nullif(btrim(r.legal_name), '') is not null and r.date_of_birth is not null
     and nullif(btrim(coalesce(r.address_line1, '')), '') is not null and nullif(btrim(coalesce(r.city, '')), '') is not null
     and nullif(btrim(coalesce(r.postal_code, '')), '') is not null and nullif(btrim(coalesce(r.mobile, '')), '') is not null
     and nullif(btrim(coalesce(r.email, '')), '') is not null
$$;

-- what a person must look at before an offer goes out by itself: a selfie the face check doubts, a selfie a person refused
-- (until a later one is approved), or the licence, or the name and birth date, of another renter who may not book instantly
create function app.request_id_doubt(p_booking uuid, p_driver uuid) returns boolean
  language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with me as (
    select r.id, lower(btrim(r.legal_name)) as who, r.date_of_birth as born,
           array(select distinct n from (
             select regexp_replace(upper(d.licence_number), '[^A-Z0-9]', '', 'g') as n from drivers d where d.id = p_driver
             union all select regexp_replace(upper(bd.licence_number), '[^A-Z0-9]', '', 'g') from booking_drivers bd where bd.booking_id = b.id and bd.driver_id = p_driver) x where n <> '') as nums
      from bookings b join renters r on r.id = b.renter_id where b.id = p_booking)
  select exists (select 1 from me where (
      exists (select 1 from verification_uploads u join id_reviews i on i.selfie_upload = u.id
               where u.booking_id = p_booking and u.driver_id = p_driver and u.kind = 'selfie' and u.status = 'submitted' and i.face in ('different', 'unsure'))
      or exists (select 1 from verification_uploads u join bookings x on x.id = u.booking_id
                  where x.renter_id = me.id and u.kind = 'selfie' and u.reject_reason is not null and u.reviewed_by is not null
                    and not exists (select 1 from verification_uploads a join bookings y on y.id = a.booking_id
                                     where y.renter_id = me.id and a.kind = 'selfie' and a.status = 'approved' and a.reviewed_at > u.reviewed_at))))
    or exists (select 1 from me join renters o on o.id <> me.id
                where ((lower(btrim(o.legal_name)) = me.who and o.date_of_birth = me.born)
                    or exists (select 1 from drivers d where d.renter_id = o.id and d.is_account_holder and regexp_replace(upper(d.licence_number), '[^A-Z0-9]', '', 'g') = any (me.nums)))
                  and app.instant_stop_reason(o.id) is not null)
$$;

-- ---------------------------------------------------------------- 2. can this request become an instant booking, and what is left
-- state: no (a person answers it; reason, for staff), todo (items not done), checking (all sent, the licence is being checked), ready.
-- p_price: also price the booking again, as sending does (it writes and rolls back: left out where a read only call asks).
create function app.request_instant_path(p_booking uuid, p_price boolean default true) returns jsonb
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  r renters;
  rc rate_cards;
  l jsonb;
  k jsonb;
  v_driver uuid;
  v_why text;
  v_verified boolean;
  v_on_file boolean;
  v_ask boolean;
  v_front text; v_back text; v_selfie text;
  v_licence text;
  v_items jsonb;
begin
  select * into b from bookings where id = p_booking;
  select * into r from renters where id = b.renter_id;
  select bd.driver_id into v_driver from booking_drivers bd where bd.booking_id = b.id and bd.role = 'renter' limit 1;
  v_why := case
    when b.id is null or b.status <> 'requested' or b.booking_type <> 'standard' or b.bill_to <> 'renter' or coalesce(b.is_placeholder, false)
      or app.booking_is_insurer_request(b.id) then 'Not a standard request'
    when b.pickup_at <= now() then 'The pickup time has passed'
    -- an offer already went out and came back (withdrawn, expired, changed): a person decides what happens next
    when exists (select 1 from booking_offers o where o.booking_id = b.id) then 'An offer was sent before'
    -- what a person's send refuses too (app.send_offer): a car closed for bookings, or one that leaves us before the return
    when not app.vehicle_instant_ok(b.vehicle_id) or not coalesce(app.vehicle_bookable(b.vehicle_id), false)
      or exists (select 1 from vehicles v where v.id = b.vehicle_id and v.exit_date < app.local_date(b.return_at)) then 'This car is booked by request'
    -- a salesperson is answering it now (app.send_offer refuses anyone else too), or only a person writes to this renter (7787)
    when exists (select 1 from request_claims c where c.booking_id = b.id and c.expires_at > now()) then 'A salesperson is answering this request'
    when app.person_only(r.email, r.mobile) then 'Only a person writes to this renter'
    -- our team waits for an answer, or an add-on needs our yes
    when exists (select 1 from booking_info_requests q where q.booking_id = b.id and q.status = 'open')
      or exists (select 1 from booking_addons a where a.booking_id = b.id and a.status = 'pending') then 'A person has to confirm something first' end;
  v_why := coalesce(v_why, app.instant_stop_reason(b.renter_id), case
    when app.primary_ontario_needed(b.id) or (v_driver is null and r.identity_status::text <> 'verified') then 'A main driver is needed'
    when nullif(btrim(r.legal_name), '') is null or r.date_of_birth is null or nullif(btrim(coalesce(r.email, '')), '') is null then 'The name, birth date or email is missing'
    when app.request_id_doubt(b.id, v_driver) then 'A person has to look at the ID first'
    when not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then 'The car is not free' end);
  if v_why is null then
    -- price unchanged: the rate card the request was priced on is still the one in force
    select * into rc from rate_cards where vehicle_id = b.vehicle_id and effective_from <= now() and (effective_to is null or effective_to > now()) limit 1;
    if rc.id is null or rc.daily_rate_cents <> b.daily_rate_cents or rc.weekly_rate_cents <> b.weekly_rate_cents or rc.monthly_rate_cents <> b.monthly_rate_cents
       or rc.weekend_rate_cents <> b.weekend_rate_cents then v_why := 'The price changed since the request'; end if;
  end if;
  if v_why is null and p_price then
    -- sending prices the booking again (REQ-1289): when a line would change, a person sends it
    k := app.send_checks(b.id);
    if k ->> 'price_problem' is not null or jsonb_array_length(coalesce(k -> 'changes', '[]'::jsonb)) > 0
       or (k ->> 'total_after_cents') is distinct from (k ->> 'total_now_cents') then v_why := 'The price changed since the request'; end if;
  end if;
  if v_why is not null then return jsonb_build_object('state', 'no', 'reason', v_why, 'items', '[]'::jsonb); end if;

  v_verified := r.identity_status::text = 'verified';
  v_driver := coalesce(v_driver, (select d.id from drivers d where d.renter_id = r.id and d.is_account_holder limit 1));
  l := app.licence_status(b.id, v_driver);
  -- the photos on this request as they are: licence_status calls a new photo of a known driver approved before anyone looked
  select max(x.status) filter (where x.kind = 'licence_front'), max(x.status) filter (where x.kind = 'licence_back'), max(x.status) filter (where x.kind = 'selfie')
    into v_front, v_back, v_selfie
    from (select distinct on (u.kind) u.kind, u.status from verification_uploads u
           where u.booking_id = b.id and u.driver_id = v_driver and u.status in ('submitted', 'approved', 'rejected') order by u.kind, u.uploaded_at desc, u.id desc) x;
  -- a known driver sends no licence again while the one on file is valid past the return: by the date on file and by the card itself
  v_on_file := (v_verified or app.driver_licence_approved_for(v_driver, b.id)) and coalesce((l ->> 'expiry_ok')::boolean, false)
    and not coalesce((select x.expires_on <= app.local_date(b.return_at) from licence_reads x join verification_uploads u on u.id = x.upload_id
                       where u.driver_id = v_driver and u.kind = 'licence_front' and u.status = 'approved' and x.expires_on is not null
                       order by u.uploaded_at desc, x.created_at desc limit 1), false);
  -- 7428: the licence check asked this renter for another photo, and it has not come yet
  v_ask := exists (select 1 from licence_asks a join verification_uploads u on u.id = a.upload_id and u.status = 'submitted'
                    where a.booking_id = b.id and a.driver_id = v_driver and a.code = app.licence_issue(b.id, v_driver) ->> 'code');
  v_licence := case
    when v_ask or v_front = 'rejected' or v_back = 'rejected' then 'again'
    when v_front is null and v_back is null and v_on_file then 'done'
    when v_front is null or v_back is null then 'missing'
    when v_front = 'approved' and v_back = 'approved' then 'done'
    else 'checking' end;
  v_items := jsonb_build_array(
    jsonb_build_object('key', 'address', 'state', case when app.renter_details_done(r) or (nullif(btrim(coalesce(r.address_line1, '')), '') is not null
        and nullif(btrim(coalesce(r.city, '')), '') is not null and nullif(btrim(coalesce(r.postal_code, '')), '') is not null) then 'done' else 'missing' end),
    jsonb_build_object('key', 'mobile', 'state', case when nullif(btrim(coalesce(r.mobile, '')), '') is not null then 'done' else 'missing' end),
    jsonb_build_object('key', 'licence', 'state', v_licence));
  if v_verified or coalesce((app.settings()).booking_licence_selfie_required, true) then
    v_items := v_items || jsonb_build_object('key', 'selfie', 'state', case when v_selfie = 'rejected' then 'again'
      when v_verified or v_selfie in ('submitted', 'approved') then 'done' else 'missing' end);
  end if;
  -- the photos are in and the expiry date is still not known, or is before the return: asked for on the same page
  if v_licence in ('done', 'checking') and not coalesce((l ->> 'expiry_ok')::boolean, false) then
    v_items := v_items || jsonb_build_object('key', 'licence_expiry', 'state', 'missing');
  end if;
  return jsonb_build_object('state', case when exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'state' in ('missing', 'again')) then 'todo'
      when v_licence = 'checking' then 'checking' else 'ready' end,
    'reason', null, 'items', v_items);
end $$;

-- ---------------------------------------------------------------- 3. the conversion reads the same rule
create or replace function app.request_to_instant(p_booking uuid) returns jsonb
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  w jsonb;
  v_version integer;
begin
  select * into b from bookings where id = p_booking for update;
  if b.id is null or b.status <> 'requested' then return jsonb_build_object('instant', false, 'reason', 'Not a standard request'); end if;
  if app.booking_is_test(b.id) then return jsonb_build_object('instant', false, 'reason', 'Test booking'); end if;
  if cardinality(app.licence_gate(b.id)) > 0 then return jsonb_build_object('instant', false, 'reason', 'Licence needed'); end if;   -- first: it carries a valid licence over from an earlier rental
  w := app.request_instant_path(b.id);
  if w ->> 'state' <> 'ready' then
    return jsonb_build_object('instant', false, 'reason', coalesce(w ->> 'reason', case w ->> 'state' when 'checking' then 'The licence is being checked' else 'The profile is not complete' end));
  end if;
  begin
    v_version := app.issue_offer(b.id, null, 'Your profile is complete, so your request is now an instant booking. Approve, sign and pay to book the car. Nothing else is needed from you.', null);
  exception when others then
    return jsonb_build_object('instant', false, 'reason', sqlerrm);
  end;
  update bookings set instant_book = true where id = b.id;
  update tasks set status = 'done', completed_at = now(), completion_note = 'The profile was completed: the request became an instant booking (7531)'
   where booking_id = b.id and task_type = 'booking_request' and status in ('open', 'in_progress', 'waiting');
  perform app.log_booking_event(b.id, 'offer_sent', 'offered', 'offered', v_version,
    'The renter completed their profile: the request became an instant booking, waiting for them to approve, sign and pay', null, 'system', jsonb_build_object('instant_book', true, 'request_to_instant', true));
  begin
    perform app.staff_alert('request_turned_instant', 'booking', b.id, 'instant:' || v_version,
      left(format('Request %s is now an instant booking: %s', b.booking_number, app.vehicle_name(b.vehicle_id)), 140),
      left(coalesce((select legal_name from renters where id = b.renter_id), ''), 240),
      jsonb_build_object('booking_id', b.id, 'path_admin', '/admin/bookings/' || b.booking_number, 'path_staff', '/staff/bookings/' || b.booking_number));
  exception when others then raise warning 'request-to-instant alert not sent for %: %', b.booking_number, sqlerrm;
  end;
  return jsonb_build_object('instant', true, 'booking_id', b.id, 'booking_number', b.booking_number, 'offer_version', v_version);
end $$;

-- the last detail or the ID comes in: every open request of the renter is tried (never on a later correction)
create or replace function app.renters_request_to_instant() returns trigger
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x record;
begin
  if not app.renter_details_done(new) then return null; end if;
  if app.renter_details_done(old) and (new.identity_status::text <> 'verified' or old.identity_status::text = 'verified') then return null; end if;
  for x in select id from bookings where renter_id = new.id and status = 'requested' and booking_type = 'standard' and pickup_at > now() order by created_at loop
    begin
      perform app.request_to_instant(x.id);
    exception when others then
      raise warning 'request to instant %: %', x.id, sqlerrm;   -- never stops a profile save
    end;
  end loop;
  return null;
end $$;

-- the last photo comes in, or the licence is approved
create function app.uploads_request_to_instant() returns trigger
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.status = 'requested') then return null; end if;
  -- photos carried over from an earlier rental are not the renter finishing this step
  if exists (select 1 from identity_verifications v where v.id = new.identity_verification_id and v.checks ? 'reused_from') then return null; end if;
  begin
    perform app.request_to_instant(new.booking_id);
  exception when others then
    raise warning 'request to instant %: %', new.booking_id, sqlerrm;   -- never stops an upload or an approval
  end;
  return null;
end $$;
-- only photos sent from now on: an older request whose photos are read again (7785) gets no offer the renter did not ask for;
-- it keeps the button
do $$ begin
  execute format($t$create trigger verification_uploads_zz_instant after insert or update of status on public.verification_uploads for each row
    when (new.kind in ('licence_front', 'licence_back', 'selfie') and new.status in ('submitted', 'approved') and new.uploaded_at >= %L::timestamptz)
    execute function app.uploads_request_to_instant()$t$, now());
end $$;

-- the expiry date is the last thing saved
create function app.driver_expiry_to_instant() returns trigger
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.status = 'requested') then return null; end if;
  begin
    perform app.request_to_instant(new.booking_id);
  exception when others then
    raise warning 'request to instant %: %', new.booking_id, sqlerrm;   -- never stops the save
  end;
  return null;
end $$;
create trigger booking_drivers_zz_instant after update of licence_expiry on public.booking_drivers for each row
  when (new.role = 'renter' and new.licence_expiry is not null and new.licence_expiry is distinct from old.licence_expiry) execute function app.driver_expiry_to_instant();

-- ---------------------------------------------------------------- 4. the site and the app
-- the renter of the request, or the browser that sent it (its unverified session, 0090); anyone else gets nothing
create function public.server_request_instant_path(p_number text, p_user uuid default null, p_token text default null, p_visitor uuid default null) returns jsonb
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  s capture_sessions;
begin
  select * into b from bookings where booking_number = p_number;
  if b.id is null then return null; end if;
  if p_user is null or not app.is_booking_renter(b.id, p_user) then
    s := app.capture_session_of(p_token);
    if s.id is null or (p_visitor is not null and s.visitor_id <> p_visitor)
       or not exists (select 1 from capture_session_items i where i.session_id = s.id and i.kind = 'booking' and i.entity_id = b.id) then return null; end if;
  elsif b.status = 'requested' then
    perform app.licence_gate(b.id);   -- a valid licence from an earlier rental counts, so it is never asked for again
  end if;
  return (app.request_instant_path(b.id) - 'reason') || jsonb_build_object('booking_number', b.booking_number, 'status', b.status);
end $$;

-- "Book right away" on a request with nothing left to send: the offer comes at once. The renter still approves it (REQ-128)
create function public.renter_request_book_now(p_booking uuid, p_by uuid) returns jsonb
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.assert_booking_renter(p_booking, p_by);
  if (select status::text from bookings where id = p_booking) = 'offered' then return jsonb_build_object('instant', true); end if;
  return jsonb_build_object('instant', coalesce((app.request_to_instant(p_booking) ->> 'instant')::boolean, false));
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array['app.instant_stop_reason(uuid)', 'app.request_id_doubt(uuid, uuid)', 'app.renter_details_done(renters)', 'app.request_instant_path(uuid, boolean)', 'app.uploads_request_to_instant()', 'app.driver_expiry_to_instant()',
    'public.server_request_instant_path(text, uuid, text, uuid)', 'public.renter_request_book_now(uuid, uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- 5. the email, the text and the notice say it, and open that step
create function app.request_book_now_words(p_event public.app_events, x jsonb) returns jsonb
  language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_state text := 'no';
  v_now boolean;
begin
  if p_event.entity = 'booking' then
    if (select b.status::text from bookings b where b.id = p_event.entity_id) = 'offered' then
      v_state := 'offered';   -- the offer went out before this message was made
    else
      -- only a request that can really become an instant booking is told so; priced again as the page does, where writing is allowed
      begin v_state := app.request_instant_path(p_event.entity_id) ->> 'state';
      exception when others then v_state := app.request_instant_path(p_event.entity_id, false) ->> 'state'; end;
    end if;
  end if;
  v_now := v_state in ('todo', 'ready');
  return jsonb_build_object('book_now', v_now,
    'next_step', case v_state when 'todo' then 'Final step to book right away: finish your profile and your request turns into an offer by itself.'
      when 'ready' then 'Final step to book right away: your profile is complete, so get your offer now.'
      when 'checking' then 'We are checking your licence. Once it is approved, your request turns into an offer.'
      when 'offered' then 'Your offer is ready: approve it, sign and pay to book the car.' else 'A salesperson will send you an offer.' end)
    || case when v_now then jsonb_build_object('_url', app.ntf_link('booking_verify', x)) else '{}'::jsonb end;
end $$;
revoke all on function app.request_book_now_words(public.app_events, jsonb) from public, anon, authenticated;
grant execute on function app.request_book_now_words(public.app_events, jsonb) to service_role;

-- the layer that builds this notice has another name on the live database, so it is found by its text
do $do$
declare
  v_insurer text := $o$jsonb_build_object('insurance_replacement', true, 'estimate_amount', null)$o$;
  v_plain text := $o$jsonb_build_object('insurance_replacement', false)$o$;
  f regprocedure[] := array(select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.prokind = 'f' and position(v_insurer in p.prosrc) > 0 and position(v_plain in p.prosrc) > 0);
begin
  if cardinality(f) <> 1 then raise exception '7790: % layers build the request notice, not one: %', cardinality(f), f; end if;
  execute replace(replace(pg_get_functiondef(f[1]),
    v_insurer, v_insurer || $n$ || jsonb_build_object('book_now', false, 'next_step', 'We call your insurer first, then confirm the car with you.')$n$),
    v_plain, v_plain || ' || app.request_book_now_words(p_event, x)');
end $do$;

update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking, and the price is an estimate that may change. {{next_step}} {{link}}'
 where code = 'renter_request_received';
update notification_catalogue
   set preheader = 'This is a request, not a booking. {{next_step}}',
       variables = variables || '[{"name": "book_now", "type": "boolean"}, {"name": "next_step", "type": "string"}]'::jsonb
 where code = 'renter_request_received' and not variables @> '[{"name": "book_now"}]'::jsonb;
