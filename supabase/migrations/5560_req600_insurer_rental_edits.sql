-- 5560 (REQ-600 to 605, REQ-647, queue sections 19 and 97 to 102, 146): The partner's edits to Insurance replacements (Dec 2,
-- owner approved Dec 4: "All the other ones are fine").
--   REQ-600  the invoice's own PDF (/files/insurer_invoice/<id>, View PDF) prints the latest edit: the next version as it
--            is being edited (insurer_invoices.pending), not the last one sent. A version's PDF (<id>:v<n>) still prints
--            what was sent. The email always sends the version it names.
--   REQ-601  a past return date never closes an insurance rental: added with its return already passed, it is recorded as
--            underway (on trip), as a rental picked up before it was entered, and stays open until closed by hand.
--   REQ-602  a past return date saves: on Add (above) and on Extend (the return moved to a date already passed). The
--            return stays after the pickup.
--   REQ-603  a car typed in needs its year, make and model; the plate is optional (an insurer's own fleet often has none
--            on the claim). The daily rate is typed with it as before.
--   REQ-604  Add takes the daily rate or the total for the rental: total_cents. For a car typed in the total is the
--            rental charge to the cent (no daily rate is kept); for a fleet car the total over the days is its rate.
--   REQ-605  the claim status of each insurance rental: email sent, payment issued or still negotiating, with the date it
--            was last set and an optional note, on the rental and in the list (one status at a time; each change is in the
--            claim's history).
--   REQ-607  a renter needs no email and no phone on any rental (Dec 4, the owner: "U can sign an agreement without an
--            email or phone number"; "for the insurance, replacement rentals, and just for regular rentals"), unless the
--            renter pays by a payment link or a saved card (those go by email). The name is still needed, and the date of
--            birth unless an insurer pays. Nothing is sent to a renter with no way to be reached (2310); they sign in person.
-- No applied migration is edited: functions are wrapped (_pre5560) or replaced where only 5120 defines them.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5560: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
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

-- ================================================================ 1. REQ-605 the claim status
alter table bookings
  add column if not exists insurer_claim_status text check (insurer_claim_status in ('email_sent', 'payment_issued', 'negotiating')),
  add column if not exists insurer_claim_status_at timestamptz,
  add column if not exists insurer_claim_status_note text check (char_length(insurer_claim_status_note) <= 500);
comment on column bookings.insurer_claim_status is 'Where an insurance claim stands as staff set it (5560, REQ-605): email_sent, payment_issued or negotiating. Null: not set.';

-- ================================================================ 2. REQ-601, REQ-602 a past return keeps the rental open
-- app.manual_rental_phase (0072) makes a rental whose return has passed a "past" one (recorded as closed, Admin only).
-- While an insurance replacement is added (app.insurer_rental_create sets app.insurer_open_past for its transaction), a
-- pickup and return both passed are "in_progress": on trip, open, closed by hand.
create or replace function app.manual_rental_phase(p_from timestamptz, p_to timestamptz, p_now timestamptz default now()) returns text
language sql stable set search_path = public, app as $$
  select case when p_from is null or p_to is null then null
              when p_to <= p_now and coalesce(current_setting('app.insurer_open_past', true), '') = 'on' then 'in_progress'
              when p_to <= p_now then 'past'
              when p_from <= p_now then 'in_progress'
              else 'upcoming' end
$$;

-- REQ-603: a car typed in for an insurance replacement (outside_fleet: retired at once, never listed or booked) may have
-- neither a VIN nor a plate; every other car still needs one (0640's draft rule and vehicles_plate_or_vin).
alter table vehicles drop constraint vehicles_plate_or_vin;
alter table vehicles add constraint vehicles_plate_or_vin check (vin is not null or nullif(btrim(plate), '') is not null or supply_type = 'partner' or id_pending or outside_fleet);
select pg_temp.patch_fn('app.vehicle_id_pending_before()'::regprocedure,
  'if new.vin is null and nullif(btrim(coalesce(new.plate, '''')), '''') is null and coalesce(new.supply_type::text, '''') <> ''partner'' then',
  'if new.vin is null and nullif(btrim(coalesce(new.plate, '''')), '''') is null and coalesce(new.supply_type::text, '''') <> ''partner'' and not coalesce(new.outside_fleet, false) then');

-- The short form (5120), with REQ-601 to 604: a past return keeps it open, the plate of a typed car is optional, the
-- total may be typed instead of the rate a day (total_cents).
create or replace function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_name text := nullif(btrim(coalesce(p ->> 'renter_name', '')), '');
  v_email text := lower(nullif(btrim(coalesce(p ->> 'renter_email', '')), ''));
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'renter_phone', ''), '[^0-9+]', '', 'g'), '');
  v_claim text := nullif(btrim(coalesce(p ->> 'claim_number', '')), '');
  v_ins uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_car uuid;
  v_outside boolean := false;
  v_bypass boolean;
  v_rate bigint := nullif(p ->> 'daily_rate_cents', '')::numeric::bigint;
  v_total bigint := nullif(p ->> 'total_cents', '')::numeric::bigint;
  v_days integer;
  c jsonb := case when jsonb_typeof(p -> 'car') = 'object' then p -> 'car' end;
  v_out jsonb;
  b bookings;
begin
  perform app.insurer_assert(p_by);
  if v_name is null or char_length(v_name) > 120 then raise exception 'Type the renter''s name' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The renter''s email does not look right: correct it or leave it empty' using errcode = '22023'; end if;
  if v_claim is null or char_length(v_claim) > 60 then raise exception 'Type the claim number' using errcode = '22023'; end if;
  begin
    v_from := (p ->> 'pickup_at')::timestamptz; v_to := (p ->> 'return_at')::timestamptz;
  exception when others then raise exception 'pickup_at and return_at: the dates and times, for example 2026-11-03T10:00:00-05:00' using errcode = '22023';
  end;
  if v_from is null or v_to is null or v_to <= v_from then raise exception 'Give the pickup and the return, the return after the pickup' using errcode = '22023'; end if;
  if v_rate is not null and (v_rate < 0 or v_rate > 1000000) then raise exception 'daily_rate_cents: the rate a day in cents' using errcode = '22023'; end if;
  if v_total is not null and (v_total < 0 or v_total > 100000000) then raise exception 'total_cents: the total for the rental in cents' using errcode = '22023'; end if;
  v_ins := app.insurer_pick(p_by, p);
  if v_ins is null then raise exception 'Choose the insurer (or type its name)' using errcode = '22023'; end if;
  v_days := greatest(ceil(extract(epoch from v_to - v_from) / 86400.0)::integer, 1);
  -- REQ-604: a total typed is kept to the cent: for a car typed in it is the rental charge (and no rate a day is set, so the
  -- insurer's share is that charge); for a fleet car it gives the rate a day (the total over the days, to the cent)
  if v_total is not null and v_rate is null and c is null then v_rate := round(v_total::numeric / v_days)::bigint; end if;
  if nullif(p ->> 'vehicle_id', '') is not null then
    if c is not null then raise exception 'Give a car of the fleet (vehicle_id) or a car typed in (car), not both' using errcode = '22023'; end if;
    select id into v_car from vehicles where id = (p ->> 'vehicle_id')::uuid and not outside_fleet;
    if v_car is null then raise exception 'vehicle_id: not a car of the fleet' using errcode = 'P0002'; end if;
  elsif c is not null then
    -- REQ-603: the year, make and model; the plate when known
    if nullif(btrim(coalesce(c ->> 'make', '')), '') is null or nullif(btrim(coalesce(c ->> 'model', '')), '') is null
       or coalesce(nullif(c ->> 'year', '')::integer, 0) not between 1980 and extract(year from now())::integer + 2 then
      raise exception 'The car not in the fleet: its year, make and model (the plate when known)' using errcode = '22023';
    end if;
    insert into vehicles (owner_id, supply_type, year, make, model, plate, status, bookings_enabled, outside_fleet, added_by)
    values (app.company_owner_id(), 'company', (c ->> 'year')::integer, left(btrim(c ->> 'make'), 40), left(btrim(c ->> 'model'), 60),
            nullif(upper(regexp_replace(coalesce(c ->> 'plate', ''), '\s', '', 'g')), ''), 'out_of_service', true, true, p_by)
    returning id into v_car;
    v_outside := true;
  else
    raise exception 'Choose the car: one of the fleet, or type the car not in the fleet' using errcode = '22023';
  end if;
  v_bypass := coalesce(nullif(p ->> 'bypass', '')::boolean, v_outside);
  if v_outside and not v_bypass then raise exception 'A car not in the fleet is always off the calendar and owner notices' using errcode = '22023'; end if;

  -- REQ-601: a return already passed keeps the rental open (on trip), never closed by the dates
  perform set_config('app.insurer_open_past', 'on', true);
  v_out := app.manual_rental_create(p_by, jsonb_strip_nulls(jsonb_build_object(
    'vehicle_id', v_car, 'pickup_at', v_from, 'return_at', v_to, 'coverage_option', 1, 'source', 'insurer', 'sales_choice', 'for_carmacars', 'agreement', 'send',
    'do_not_email', v_email is null,
    'renter', jsonb_strip_nulls(jsonb_build_object('full_name', v_name, 'email', v_email, 'mobile', v_phone)),
    'insurance', jsonb_strip_nulls(jsonb_build_object('insurer_id', v_ins, 'claim_number', v_claim,
      'adjuster_name', nullif(btrim(coalesce(p ->> 'adjuster_name', '')), ''), 'adjuster_email', lower(nullif(btrim(coalesce(p ->> 'adjuster_email', '')), '')),
      'adjuster_phone', nullif(btrim(coalesce(p ->> 'adjuster_phone', '')), ''), 'authorized_days', nullif(p ->> 'authorized_days', '')::integer,
      'authorized_daily_rate_cents', v_rate, 'pays', case when p ->> 'pays' = 'split' then 'split' else 'insurer' end)),
    'payment', jsonb_build_object('mode', 'unpaid', 'method', 'insurer'), 'deposit', jsonb_build_object('method', 'card'),
    'rental_charge_cents', case when v_outside then coalesce(v_total, coalesce(v_rate, 0) * v_days) end,
    'price_reason', case when v_outside then 'Insurance replacement: a car not in the fleet, at the insurer''s rate' end,
    'blocks_calendar', case when v_bypass then false end,
    'blocks_calendar_reason', case when v_bypass then 'Insurance replacement: off the calendar and owner notices' end,
    'note', nullif(btrim(coalesce(p ->> 'notes', '')), ''),
    'draft_id', nullif(p ->> 'draft_id', ''))));
  perform set_config('app.insurer_open_past', '', true);
  select * into b from bookings where id = (v_out ->> 'booking_id')::uuid;
  if v_outside then
    update vehicles set retired_at = now(), retired_by = p_by, retired_reason = 'Not a fleet car: insurance replacement ' || b.booking_number where id = v_car and retired_at is null;
  end if;
  perform app.insurer_log(p_by, b.id, format('Insurance replacement added: claim %s%s', v_claim, case when v_outside then ', a car not in the fleet' else '' end));
  perform app.ntf_emit('staff_insurer_rental_added', 'booking', b.id, 'added', jsonb_build_object('booking_id', b.id,
    '_roles', jsonb_build_array('staff_va_finance', 'staff_admin'), 'booking_number', b.booking_number,
    'insurer_name', (select i.name from insurers i where i.id = v_ins), 'claim_number', v_claim, 'renter_name', v_name,
    'vehicle_name', app.vehicle_name(v_car), 'period', app.fmt_day(app.local_date(v_from)) || ' to ' || app.fmt_day(app.local_date(v_to)),
    'added_by', (select coalesce(u.full_name, u.email) from users u where u.id = p_by),
    '_url', app.ntf_link('insurer_rental', jsonb_build_object('booking_number', b.booking_number)),
    '_digest_line', format('Insurance replacement %s added: %s', b.booking_number, v_name)));
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'outside_fleet', v_outside, 'bypass', v_bypass, 'status', b.status);
end $$;

-- REQ-602 on Extend: the new return may be a time already passed (the insurer approved days after the fact). The price of
-- the new dates is read as of just before that return, so the "already passed" refusal of an ordinary extension does
-- not apply; every other rule of the move stands (the return after the pickup, the car free when on the calendar).
select pg_temp.patch_fn('app.insurer_rental_extend(uuid, jsonb)'::regprocedure,
  'pv := app.calendar_preview_change(b.id, jsonb_build_object(''return_at'', v_to), now());',
  'pv := app.calendar_preview_change(b.id, jsonb_build_object(''return_at'', v_to), least(now(), v_to - interval ''1 minute''));');

-- ================================================================ 3. REQ-605 set the claim status (insurer_rental_update)
-- p: as 5120, plus claim_status (email_sent, payment_issued, negotiating; empty clears it) and claim_status_note.
alter function app.insurer_rental_update(uuid, jsonb) rename to insurer_rental_update_pre5560;
create function app.insurer_rental_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_status text := nullif(btrim(coalesce(p ->> 'claim_status', '')), '');
  v_note text := nullif(btrim(coalesce(p ->> 'claim_status_note', '')), '');
  v_out jsonb;
  v_rest jsonb := p - 'claim_status' - 'claim_status_note';
begin
  perform app.insurer_assert(p_by);
  b := app.insurer_booking(p ->> 'booking');
  if p ? 'claim_status' then
    if v_status is not null and v_status not in ('email_sent', 'payment_issued', 'negotiating') then
      raise exception 'claim_status: email_sent, payment_issued or negotiating (empty clears it)' using errcode = '22023';
    end if;
    if char_length(coalesce(v_note, '')) > 500 then raise exception 'The note: at most 500 characters' using errcode = '22023'; end if;
    update bookings set insurer_claim_status = v_status, insurer_claim_status_at = case when v_status is not null then now() end,
           insurer_claim_status_note = case when v_status is not null then v_note end
     where id = b.id;
    perform app.insurer_log(p_by, b.id, case when v_status is null then 'Claim status cleared'
      else 'Claim status: ' || case v_status when 'email_sent' then 'email sent' when 'payment_issued' then 'payment issued' else 'still negotiating' end || coalesce(': ' || v_note, '') end);
  end if;
  if (select count(*) from jsonb_object_keys(v_rest)) > 1 then
    v_out := app.insurer_rental_update_pre5560(p_by, v_rest);
  else
    v_out := jsonb_build_object('booking_number', b.booking_number, 'changed', '[]'::jsonb);
  end if;
  if p ? 'claim_status' then v_out := jsonb_set(v_out, '{changed}', coalesce(v_out -> 'changed', '[]'::jsonb) || to_jsonb('claim status'::text)); end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.insurer_rental_update(uuid, jsonb)'::regprocedure, 'app.insurer_rental_update_pre5560(uuid, jsonb)'::regprocedure);

-- the status in the list and on the rental
alter function app.insurer_rentals_json(uuid, jsonb) rename to insurer_rentals_json_pre5560;
create function app.insurer_rentals_json(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rentals_json_pre5560(p_user, p);
begin
  return x || jsonb_build_object('rows', (select coalesce(jsonb_agg(e.value || jsonb_build_object('claim_status', b.insurer_claim_status, 'claim_status_at', b.insurer_claim_status_at,
      'claim_status_note', b.insurer_claim_status_note) order by e.ordinality), '[]'::jsonb)
    from jsonb_array_elements(x -> 'rows') with ordinality e left join bookings b on b.id = (e.value ->> 'booking_id')::uuid));
end $$;
select pg_temp.copy_grants('app.insurer_rentals_json(uuid, jsonb)'::regprocedure, 'app.insurer_rentals_json_pre5560(uuid, jsonb)'::regprocedure);

alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre5560;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_rental_json_pre5560(p_user, p);
  b bookings;
begin
  select * into b from bookings where id = (x #>> '{booking,id}')::uuid;
  return jsonb_set(x, '{claim}', (x -> 'claim') || jsonb_build_object('status', b.insurer_claim_status, 'status_at', b.insurer_claim_status_at, 'status_note', b.insurer_claim_status_note));
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre5560(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. REQ-600 View PDF prints the latest edit
-- The invoice's own key (no :v<n>) with changes not sent yet prints the working copy as the next version would say it.
alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre5560;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  f jsonb := app.pdf_facts_pre5560(p_kind, p_key, p_user);
  ii insurer_invoices;
  s jsonb;
  v_n integer;
  v_total bigint;
begin
  if p_kind <> 'insurer_invoice' or f is null or p_key ~ ':v[0-9]{1,4}$' then return f; end if;
  select * into ii from insurer_invoices where id = app.file_key_id(p_key);
  if ii.id is null or ii.pending is null or ii.status = 'written_off' then return f; end if;
  v_n := ii.version + 1;
  s := app.insurer_snapshot(ii, app.insurer_working(ii), 'invoice', v_n);
  v_total := (s ->> 'total_cents')::bigint;
  return f || jsonb_build_object(
    'doc_kind', 'invoice', 'version', v_n,
    'title', 'Invoice ' || ii.invoice_number || case when v_n > 1 then ' (version ' || v_n || ')' else '' end,
    'file_name', 'blindspot-invoice-' || ii.invoice_number || '.pdf',
    'lines', coalesce(s -> 'lines', '[]'::jsonb), 'fee_items', '[]'::jsonb, 'amount_cents', (s ->> 'amount_cents')::bigint, 'hst_cents', (s ->> 'hst_cents')::bigint,
    'total_cents', v_total, 'paid_cents', ii.paid_cents, 'balance_cents', greatest(v_total - ii.paid_cents, 0),
    'period_start', s ->> 'period_start', 'period_end', s ->> 'period_end', 'claim_number', coalesce(s ->> 'claim_number', f ->> 'claim_number'),
    'invoice_date', coalesce(s ->> 'invoice_date', app.local_date(now())::text), 'due_date', s ->> 'due_date', 'bill_to', coalesce(s -> 'bill_to', '{}'::jsonb),
    'adjuster', s -> 'adjuster', 'notes', s ->> 'notes', 'final', true, 'store', false);
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre5560(text, text, uuid)'::regprocedure);

-- ================================================================ 5. REQ-607 no email or phone needed
-- Add a rental (2740): the email is optional on every rental not paid by a payment link or a saved card ...
create or replace function app.manual_rental_email_optional(p jsonb) returns boolean
language sql stable set search_path = public, app as $$
  select coalesce(nullif(p #>> '{payment,mode}', ''), 'unpaid') not in ('link', 'card')
      or app.manual_rental_insurer_billed(p)
      or coalesce(nullif(p ->> 'do_not_email', '')::boolean, false)
      or app.manual_rental_phase((p ->> 'pickup_at')::timestamptz, (p ->> 'return_at')::timestamptz) = 'past'
$$;
-- ... and so is the phone: the "one of the two" rule of 2740 is gone (the payment link still needs the email)
select pg_temp.patch_fn('app.manual_rental_create(uuid, jsonb)'::regprocedure,
  'if v_email is null and v_mobile is null and not v_ins and v_phase is distinct from ''past'' then',
  'if false then  -- REQ-607 (5560): neither the email nor the phone is needed');

-- ================================================================ 6. the guides (Admin: Insurance replacements; staff: Finance)
-- GUIDES REQ600 START (generated by supabase/seed/req600_gen_guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'people-and-access', 'chapter', 'getting-around-admin', 'Let people in, help them back in when they are locked out, and see exactly what they see. Every step is recorded in the audit log.

## Portals and sign-in

Open **Settings** > **Portals and view as**. Every portal has a card.

1. Each card links to **Its sign-in page**, the address to send that person.
2. Choose a person in the list on the card.
3. Press **Open as this person** to see that portal as they see it.

> Good to know: The site''s own test accounts (verify- addresses and Resend''s test inboxes) are marked "Test account" in People who can sign in. They sign in like anyone, but no real work is ever given to them (see Data health).

![](/guides/img/admin-27-portals-desktop-0361bf61.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/portals; pins: 1 65.9 30.2, 2 58.1 39.4, 3 51.6 45.6")

## Invite a person

Invitations work for staff, field staff, owners and investors. The person gets our invitation email and chooses a password.

1. Under Invite a person, choose the Role: Staff (assistant), Field staff, Owner on file or Investor on file. Admin is not offered: only rent@carmacars.ca can be an Admin.
2. Fill in the Name and Email.
3. For staff, pick the Main function, and tick Also covers for any other function they help with. For field staff, pick the Field function.
4. Press **Invite**. The link in the email works for 24 hours.

![](/guides/img/admin-27-portals-desktop-c10725cb.jpg "desktop; size: 1230 360; address: carmacars.ca/admin/portals; pins: 1 18.8 40.8, 2 50.0 40.8, 3 18.8 66.7, 4 9.8 87.8")

> Tip: Someone who already signs in gets the new role at once, with no email. Owners and investors must be on file first: People > Owners and People > Partners and investors > Investors also have a one-click invite for a record without a sign-in.

## Add an investor

1. Open **People** > **Partners and investors** > **Investors** and press **Add an investor**.
2. Fill in the Legal name and the Type: Individual, or Corporation with the Person who signs for the corporation. Then the Email, the Phone and the Address (start typing and choose it).
3. Optional: the Amount committed, and the Yearly return offered (the investor offer''s, 30% unless you change it; the investment agreement sets the one that applies).
4. Invite now is ticked: press **Add and invite**. The record is added and the investor gets the invitation to choose a password for the investor portal. Untick it to add the record only, and invite later from the list.

## Send a password link

For anyone who forgot their password or let their invitation expire.

1. Under People who can sign in, search by name or email.
2. On their row, press **Send password link**. They get "Reset your CarmaCars password", valid for 24 hours.
3. **View as (...)** on the same row opens their portal, read only.

![](/guides/img/admin-27-portals-desktop-ee9b3e94.jpg "desktop; size: 1230 440; address: carmacars.ca/admin/portals; pins: 1 74.8 6.6, 2 68.2 28.6, 3 84.1 28.6")

## View as: see what someone sees

1. A red banner says "Viewing as Name (email), read only." on every page.
2. Click around their portal. Nothing can be changed: every save is refused.
3. Press **Exit** to come back. A view also ends by itself after 30 minutes.

![](/guides/img/admin-28-view-as-desktop-f858e38c.jpg "desktop; size: 1440 620; address: carmacars.ca/owner; pins: 1 48.6 4.5, 3 94.4 4.5")

> Watch out: Can''t change anything in Admin? You may still be viewing as someone. Look for the red banner and press Exit.

## The audit log

**Settings** > **Logs**, the **Changes** tab, shows who changed what, and when.

1. Changes lists every change with the person, the action, the table and the record. Data access lists lookups of private data.
2. Every View as is recorded (view_as_start), with the person viewed.
3. Search by table, record id or value.

![](/guides/img/admin-29-audit-desktop-b7504100.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/audit; pins: 1 22.6 31.1, 2 39.0 46.4, 3 89.6 20.7")

## Staff and roles

**People** > **Team** opens Staff and roles.

1. Invite staff here too: Role, Name, Email, Main function and Also covers, then **Invite**.
2. Each row has **Send password link**, **View as (...)** and Limits (how much they may approve or refund).
3. Press **End access** to close their staff portal at once. **Restore** undoes it.

![](/guides/img/admin-26-staff-desktop-72287d0b.jpg "desktop; size: 1440 780; address: carmacars.ca/admin/settings/staff; pins: 1 20.8 59.0, 2 94.4 86.7, 3 83.3 92.6")

## Admin access

**Settings**, then Admin access. Who may hold the Admin role.

1. The list holds rent@carmacars.ca, and verify-admin@carmacars.ca, the automated test account the site''s nightly checks sign in with.
2. Below it: everyone who holds the Admin role now. Each must be on the list; the database refuses the Admin role to any other address.
3. Change the list only if the business''s Admin address changes.

## Staff scorecards

See how each assistant is doing against the targets.

1. On a staff member''s row in Staff and roles, press **Scorecard**.
2. By week shows each measure (for example quote sent within 5 minutes) and the result for each week.
3. A task meets its target when it is done by its due time. Daily checks count when done by 9:00 and 18:00.

![](/guides/img/va-sales-05-scorecard-desktop-956a5a9e.jpg "desktop; size: 1230 350; address: carmacars.ca/va/scorecard; pins: 2 21.1 42.9")

## Sales by staff member

See each person''s commissions, quotes, offers, rentals added, bookings confirmed and booked revenue.

1. On a staff member''s row in Staff and roles, press **Sales**. Press **By week** or **By month**.
2. The tiles show the current week or month. By week (or By month) lists each period: quotes created, offers sent, rentals added, bookings confirmed, conversion and booked revenue.
3. Follow-ups due lists their open deals with the next step. Deals lists each booking they created, added or sent an offer on, with what it counts.
4. A deal credited to the wrong person, or marked sourced when it was not? Press **Reassign** beside it, choose who, say whether they sourced the client, and write the reason.
5. **Commission rate** gives this person their own flat rate (empty: the Program settings). **Reverse** beside a commission stops it, for example for a household rental found later.
6. Staff enter their own home address (at their first sign-in, before they sign their agreement, or in their profile). It is needed before they add a rental or earn a commission, and spots a household rental. **Home address** here changes it if it is wrong.
7. The whole team: **Today** > **Overview**, the Sales card at the bottom. Choose another month and press **Show**.

| Figure | How it is counted |
| --- | --- |
| Credited to | Whoever created the quote or added the rental; for a website request, whoever sent its first offer. An Admin can reassign it. |
| Conversion | Of the deals credited in the period, the share confirmed so far. |
| Booked revenue | The rental charge before tax, after discounts, for bookings confirmed in the period. A cancelled booking counts only what was kept; refunds come off. |

## Sales staff: in person or remote

Each Sales person works in person (Toronto) or remote (anywhere, a contractor). Staff and roles lists them under Sales staff: in person or remote.

1. Press **Work mode** on a person (or on their Sales page), choose In person or Remote and give the reason. A new Sales person starts in person.
2. The list shows the mode, the rate now, the rate the month would end at, and for remote this month''s touches against 400, the peak hours scheduled this week (20 needed, Thursday to Sunday afternoons) and the replies on time.
3. On a remote person''s Sales page, Remote duties shows their checklist, touches, blocks and reply time. **Void** beside a touch logged by mistake takes it off, with a reason.
4. When you approve a Sales month, its mode, rates, touches and any drop are locked: a later change of mode or settings does not change it. Their My sales shows each month in one line.

|  | Rule |
| --- | --- |
| Rates | In person 10%, 15% from 50 rental days, 20% from 100. Remote 5 points lower on every tier: 5%, 10%, 15% |
| Credit | In person: walk-ins, handovers, partner visits and the rentals they source. Remote: only the rentals they source; a website request they answer with the first offer during their blocks is credited to them; a walk-in or a partner deal earns them nothing |
| Remote minimum | 400 touches a month. Under it, when the month ends, the month''s rate is one tier lower (5% becomes 2.5%). Settings > Program settings, Staff commissions, changes the minimum, the drop and the floor |

## An Admin has every staff page

An Admin account is only an Admin: it already has every page of the staff portals, so no office or field role can be added to it, and the invite form and Staff and roles refuse it. To work as staff, use a separate account. An Admin can still be given a field job and opens it on the field portal.
## Two records of one person

When two renter records are clearly the same person (the same phone verified with a code, or the same name, date of birth and phone), the site merges them by itself within 15 minutes, into the record with more bookings. Bookings, licences, cards, payments, documents and messages move. The person can then sign in with either email or with their phone number and a code, and gets one short note: "Your CarmaCars accounts are now one". A match on the name alone stays a task for you, and **Merge into this record** under the renter still works as before.

1. Open the renter. The Merged records card lists each merge, automatic or by staff, with what moved and the emails that now sign in there.
2. Two different people after all? Press **Undo** and say why. Everything moved goes back and both records are as they were.

## New staff: the academy, then the agreement, then the portal

Every staff member (never an Admin) opens their portal in this order: their staff agreement first, then the academy, then everything else (release 48: the agreement moved before the academy; anyone who already passed the academy is only asked to sign). Until the agreement is signed they open only **Welcome**, their profile, the guide and their documents to sign; after it, until the academy is passed, only the academy, the guide, their profile and Welcome.

1. The agreement is sent by itself to everyone without one, filled from their record and their hire''s pay and start date: the Field Staff Agreement for field work, the contractor agreement for customer service, Fleet, Finance and Sales (in person or remote). One reminder goes 3 days after it was sent.
2. **Team** > **Staff and roles**, **Staff agreements**: who has not signed, what the automatic send waits for (for example a field hire''s licence number), and **Waive** with the reason.
3. Welcome also asks for the name they go by (the preferred name, shown across the portals and on the staff list), and, once the agreement and the academy are done, shows the team''s WhatsApp group (Program settings, **WhatsApp team group link** and **WhatsApp Sales group link**; empty until you set them: while either is empty, Hiring warns and To do keeps an urgent task. Reset the invite link in WhatsApp, keep Add other members for admins only and Approve new participants on, then paste it). Each group shows the person''s member tag ("Name - Position") with Copy and the steps; I joined needs **I set my member tag**. The same link goes by email, once.

## Accounts locked for inactivity

A staff account with no sign-in or use for 10 days (Program settings, **Staff inactive lock days**) is locked; the person is warned by email on day 7 and sees "Account locked for inactivity" when they sign in. You get an alert. On **Team** > **Staff and roles** the row says **Locked for inactivity**: press **Unlock**. The staff list shows each person''s last sign-in. Admin accounts are never locked.

## Hours and the townhall

**Team** > **Timesheet**: the hours customer service, Fleet and Finance clocked (Clock in and out on their home page). Add hours someone forgot, or void a wrong entry, with the reason. A person not clocked in 15 minutes after their start time (customer service 9:00, Fleet 11:00, Toronto) is reminded.

**Breaks and idle time (release 35).** Customer service, Fleet and Finance press **Start break** and **End break** next to the clock; breaks have no fixed length. On **Timesheet**, each person''s days show the hours clocked and worked, their breaks (how many, the total and the longest) and their idle time, with every break and idle stretch listed. **Edit** or **Remove** a break with the reason (in the audit log). Finance sees the breaks but never the idle time. A break open past 30 minutes reminds the person and you. Whether breaks are paid is **Program settings** > va_breaks_paid (on: salaried; off: breaks come off the hours on the payroll, where each line shows the period''s breaks).

While someone is clocked in, not on a break and within their scheduled hours, the portal notes the fact of their activity (never keys, pages or screens), at most once a minute; their actions count too. With no activity for more than va_idle_alert_minutes (10), you get one alert, "Name (role) inactive since 10:42, 12 min", and one more at va_idle_followup_minutes (30). A call they are on (their Quo user, set with **Set Quo user** on Timesheet; the **Call** button; a note in the caller pop-up) and the townhall (joined or present, to its end plus 10 minutes) pause it. **KPIs** shows **Idle minutes** against kpi_idle_minutes_week.

**Meetings and Academy** > **Townhall**: the weekly staff call (Wednesdays at 6:30 pm Toronto). The deck builds itself every Sunday night from the week''s data: the week, platform updates, fleet, staff, sales with the leaderboard, finances and claims (the last two for Admins only). Add a note to any slide; **Build again** refreshes the numbers. With no call link in Program settings, **Join the call** opens the call in the site; staff add the call to their calendar from the page.

## The townhall day, attendance and the team slide (release 35)

1. The townhall is every Wednesday at 6:30 pm Toronto time. To change it, press **Change the day or time** on the Townhall page. Beside it, a table shows the website''s visitor sessions of the last 8 weeks for each day, as information. Field applicants'' live calls always take the hour before.
2. Every staff member is invited and reminded an hour before. **Join the call** on the townhall page, or **Check in** from 15 minutes before, counts them as there.
3. When the call ends, the people who missed it are recorded, the staff list shows "Missed N townhalls" for the last 8 weeks, and you get an alert with the names.
4. The deck''s last slide is the team: a tile per person with their role''s numbers for the week. Press **Add a shout-out** on a tile to add yours.

## Where staff live (release 35)

Welcome asks every hire for their city and country. In the Toronto area Sales keep the mode they were hired in; elsewhere Sales is remote. The staff list shows the location.

## Staff onboarding, breaks and shifts (release 35)

- New staff open their portal after four steps in order: the staff agreement, the academy, confirming the team''s WhatsApp groups, then an Admin''s or a Fleet team member''s approval (or a rejection with a reason the person sees). Everyone already working waits for the same approval once.
- Each person''s row on the Staff onboarding card in Settings and on the Fleet approvals list says exactly what is missing, for example "Waiting on: Academy (3 of 11 sections), Staff agreement signature". **Mark WhatsApp joined** records only the WhatsApp groups, at any step: it never passes the academy or signs the agreement, and it counts when the person reaches that step. Once the agreement and the academy are done, **Confirm WhatsApp and approve** marks the groups and approves in one press (Admins only, recorded in the audit log).
- Schedules: customer service, Fleet and Finance have a schedule per role, and an Admin can give one person their own. Today''s duty board shows who is working, late or absent.
- Breaks: office staff log a break from their home page, and the time on break is kept on their timesheet. While someone is on a break, on a call or in the townhall, the idle alert is paused; otherwise a person with no activity for a while on a shift gets an alert, then the Admins do.
- Quiet hours: staff alerts held by a person''s quiet hours arrive as one summary when they end, and no text goes to a renter at night (an answer asked for then arrives in the morning).
- Field staff set their availability (mornings, afternoons and evenings for each weekday) on Welcome and later on My shifts or Profile; Fleet and Admin see it on the shift board.
- Standing weekly shifts are claimed by themselves up to two weeks ahead; the minimum shifts a week is a Program setting (2 in 7 days), and anyone under it gets a reminder and a To do.
- Shifts are published by themselves every hour from the shift template in Program settings (Field jobs and handovers: one shift of 10:00 to 17:00 for one person, every second day, up to 14 days ahead, only forward from the latest shift already published and never before the start date set there). A handover or return no shift covers gets a shift of its own, 90 minutes either side.
- A published shift nobody has claimed 48 hours before it starts alerts Fleet and the Admins with the people to ask.
- Payroll runs every two weeks: Finance prepares it, an Admin approves it and records the payments. KPIs per role are on Team, KPIs, each against a target in Program settings.
- The townhall is every Wednesday at 6:30 pm Toronto time; two missed in a row lock the account until an Admin restores it. A townhall that did not happen (nobody attended, cancelled ahead, or marked by an Admin) counts nobody absent.

## Work chats only

All staff work communication happens in the group work chats (the Team group and the Sales group on WhatsApp, and the chats in the portal), never in private messages. It is in every staff guide and in the academy (Work chats). Answer a private work message in the group.

## Staff rewards (release 48)

1. **People** > **Team** > **Staff rewards** lists every staff member: whether they get rental perks and why not, their tier, their progress, their free days and what they used.
2. Rental perks are for in-person staff in Canada. Remote and international staff get none. Use **Perks** to switch one person on or off by hand, with the reason they read.
3. From day one (the academy and the agreement done): 15% off their own rentals. Sales earn 1 free day per 100 rental days booked, Field 1 per 100 handovers. Silver at 50 rental days booked in a month is 20% off; Gold at 100 is 25% off and 1 bonus free day. The month''s top seller gets a free weekend.
4. A perk rental is picked up within 48 hours of booking and never on dates a renter asked for, never on exotic or partner cars, and the staff member must be the driver. A free day ends after 6 months. A suspended account''s perks are frozen.
5. Free days go on CarmaCars'' and shareholders'' cars first. On a co-host owner''s car the owner is paid as at the full rate. Each perk used is posted as a staff benefit expense (account 5300).
6. **Add free days** gives a person free days by hand, with the reason. Every number is in **Settings** > **Program settings** > **Staff rewards**.
## Data to check on each record (release 48)

Every portal checks the person''s own record and shows them a box with the fix: Settings > Staff, Owners and Renters (renters with a booking in the last 90 days) list everyone with something open, in words. **Send reminder** sends a staff member an alert; an owner or a renter sees the box again at their next page, even a warning they put off. A blocking item (the staff agreement waiting for the licence number or the home address, an expired licence of someone who drives) cannot be put off. In-person staff with a home address outside Ontario are asked to confirm it with the reason; what they wrote is kept.

## Updated agreements to accept (release 48)

When a document changes (the terms of use, the privacy policy, the rental agreement, the owner program agreement, the staff agreements), everyone it binds sees one box at their next sign-in: what changed in a few lines, the new text, and **Accept and continue**. Accepting is recorded with the version, the time, the IP address and the device; nobody signs again. Declining keeps their portal closed and shows how to reach us. Admin settings, Terms, lists each version with how many accepted, declined or still wait, and who.

Release 48 published three: the rental agreement (the new return charges), the owner program agreement (owner use for someone else, the $150 Install Fee) and the staff agreements (confidentiality, non-solicitation for 12 months, data returned or deleted on exit, and a non-compete for contractors only: none for employees, as Ontario''s Employment Standards Act requires).

## People on the live map

The live map (Visitors, and Cars > Fleet tracking) has a **People** layer: staff on shift or on a job, and renters and owners at a pickup or return, each with a marker by role. Use the role chips to show or hide each group. Staff appear only after they accept the electronic monitoring policy, and never off duty; renters and owners only with their phone''s permission and only two hours either side of a pickup or return. Only the latest position is kept, plus a job''s points for 30 days. Admins and Fleet see everyone; customer service and Sales see renters at a pickup or return; Finance and field staff see no one.

## Resignations (release 50)

Staff resign themselves on their **Profile** (**Resign**, the last section; on **Welcome** while still in onboarding). You get an email and an alert, Finance too, and an Offboarding To do opens in the Admin queue.

**People** > **Staff and roles** shows **Resigning: last day** with the day notice was given, the reason and the **Offboarding To do** link. After the last day it shows Resigned, with the dates.

1. The To do lists what to do: final pay up to the last day (Finance), the keys, cards and equipment to collect (not tracked in the system), their open field jobs and shifts to reassign, and the leads, chats, To dos and claims to hand back.
2. Their field jobs and shifts after the last day go back to the queue at once; nobody can give them a shift or a job after it.
3. **Change last day** moves it earlier or later (from today); they are emailed the new day and the To do follows. **Withdraw resignation** cancels it for them. **End access now** ends it at once.
4. After the last day their access ends by itself (the same as **End access**), their open To dos and chats go back to the queues and their claims are released. **Restore** gives access back if they return.
5. Someone who resigned by email or in person: **Record a resignation** on their row, with the last day and the reason as they gave it. Today ends their access now.
6. The connector''s `list_staff` shows each person''s resignation.

## Managers and their teams (release 51)

Open **Team** > **Staff and roles**. The **Manager** column shows each person''s manager, or the size of a manager''s team.

1. Press **Make manager** on the person who manages.
2. On each staff member, press **Assign to a manager**, choose the manager and press **Save**. Both are told.
3. **Not a manager** ends it: their team is unassigned and told.

A manager opens **My team** in their portal and in the app (Profile, **My team**): each member''s hours in the last 7 days, academy progress, pay owed, field jobs and when they were last on; one member''s KPIs, jobs, hours and last 20 actions. It is read only, with no pay details, addresses or customer numbers. Nobody manages themself, and a team never loops back.', 'People and access', 'Portals and sign-in, invitations, password links, View as, staff and scorecards.',
  'Let people in, help them back in when they are locked out, and see exactly what they see. Every step is recorded in the audit log.

## Portals and sign-in

Open **Settings** > **Portals and view as**. Every portal has a card.

1. Each card links to **Its sign-in page**, the address to send that person.
2. Choose a person in the list on the card.
3. Press **Open as this person** to see that portal as they see it.

> Good to know: The site''s own test accounts (verify- addresses and Resend''s test inboxes) are marked "Test account" in People who can sign in. They sign in like anyone, but no real work is ever given to them (see Data health).

![](/guides/img/admin-27-portals-desktop-0361bf61.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/portals; pins: 1 65.9 30.2, 2 58.1 39.4, 3 51.6 45.6")

## Invite a person

Invitations work for staff, field staff, owners and investors. The person gets our invitation email and chooses a password.

1. Under Invite a person, choose the Role: Staff (assistant), Field staff, Owner on file or Investor on file. Admin is not offered: only rent@carmacars.ca can be an Admin.
2. Fill in the Name and Email.
3. For staff, pick the Main function, and tick Also covers for any other function they help with. For field staff, pick the Field function.
4. Press **Invite**. The link in the email works for 24 hours.

![](/guides/img/admin-27-portals-desktop-c10725cb.jpg "desktop; size: 1230 360; address: carmacars.ca/admin/portals; pins: 1 18.8 40.8, 2 50.0 40.8, 3 18.8 66.7, 4 9.8 87.8")

> Tip: Someone who already signs in gets the new role at once, with no email. Owners and investors must be on file first: People > Owners and People > Partners and investors > Investors also have a one-click invite for a record without a sign-in.

## Add an investor

1. Open **People** > **Partners and investors** > **Investors** and press **Add an investor**.
2. Fill in the Legal name and the Type: Individual, or Corporation with the Person who signs for the corporation. Then the Email, the Phone and the Address (start typing and choose it).
3. Optional: the Amount committed, and the Yearly return offered (the investor offer''s, 30% unless you change it; the investment agreement sets the one that applies).
4. Invite now is ticked: press **Add and invite**. The record is added and the investor gets the invitation to choose a password for the investor portal. Untick it to add the record only, and invite later from the list.

## Send a password link

For anyone who forgot their password or let their invitation expire.

1. Under People who can sign in, search by name or email.
2. On their row, press **Send password link**. They get "Reset your CarmaCars password", valid for 24 hours.
3. **View as (...)** on the same row opens their portal, read only.

![](/guides/img/admin-27-portals-desktop-ee9b3e94.jpg "desktop; size: 1230 440; address: carmacars.ca/admin/portals; pins: 1 74.8 6.6, 2 68.2 28.6, 3 84.1 28.6")

## View as: see what someone sees

1. A red banner says "Viewing as Name (email), read only." on every page.
2. Click around their portal. Nothing can be changed: every save is refused.
3. Press **Exit** to come back. A view also ends by itself after 30 minutes.

![](/guides/img/admin-28-view-as-desktop-f858e38c.jpg "desktop; size: 1440 620; address: carmacars.ca/owner; pins: 1 48.6 4.5, 3 94.4 4.5")

> Watch out: Can''t change anything in Admin? You may still be viewing as someone. Look for the red banner and press Exit.

## The audit log

**Settings** > **Logs**, the **Changes** tab, shows who changed what, and when.

1. Changes lists every change with the person, the action, the table and the record. Data access lists lookups of private data.
2. Every View as is recorded (view_as_start), with the person viewed.
3. Search by table, record id or value.

![](/guides/img/admin-29-audit-desktop-b7504100.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/audit; pins: 1 22.6 31.1, 2 39.0 46.4, 3 89.6 20.7")

## Staff and roles

**People** > **Team** opens Staff and roles.

1. Invite staff here too: Role, Name, Email, Main function and Also covers, then **Invite**.
2. After **Invite**, their staff agreement opens right under the form, with its values filled from the staff profile and the defaults of their function. Check them and press **Send the agreement to sign**. The search box also filters the people waiting for your approval.
3. The list shows current staff and the people waiting for approval. Inactive staff, previous hires and the automated verify accounts are hidden: tick **Show previous hires and inactive** to see them. **Find a person** searches the name, email, role and function, hidden or not.
4. Press **Actions** on a row to open what you can do for that person: **Send password link**, **View as (...)**, Limits (how much they may approve or refund), **Change name**, birthday, **Record a resignation** and the rest.
5. A row that says **Tag them in the team WhatsApp group** is waiting at the WhatsApp step: tag the person in the group first, then press **Approve onboarding**.
6. Press **End access** to close their staff portal at once. **Restore** undoes it.

![](/guides/img/admin-26-staff-desktop-72287d0b.jpg "desktop; size: 1440 780; address: carmacars.ca/admin/settings/staff; pins: 1 20.8 59.0, 2 94.4 86.7, 3 83.3 92.6")

## Admin access

**Settings**, then Admin access. Who may hold the Admin role.

1. The list holds rent@carmacars.ca, and verify-admin@carmacars.ca, the automated test account the site''s nightly checks sign in with.
2. Below it: everyone who holds the Admin role now. Each must be on the list; the database refuses the Admin role to any other address.
3. Change the list only if the business''s Admin address changes.

## Staff scorecards

See how each assistant is doing against the targets.

1. On a staff member''s row in Staff and roles, press **Scorecard**.
2. By week shows each measure (for example quote sent within 5 minutes) and the result for each week.
3. A task meets its target when it is done by its due time. Daily checks count when done by 9:00 and 18:00.

![](/guides/img/va-sales-05-scorecard-desktop-956a5a9e.jpg "desktop; size: 1230 350; address: carmacars.ca/va/scorecard; pins: 2 21.1 42.9")

## Sales by staff member

See each person''s commissions, quotes, offers, rentals added, bookings confirmed and booked revenue.

1. On a staff member''s row in Staff and roles, press **Sales**. Press **By week** or **By month**.
2. The tiles show the current week or month. By week (or By month) lists each period: quotes created, offers sent, rentals added, bookings confirmed, conversion and booked revenue.
3. Follow-ups due lists their open deals with the next step. Deals lists each booking they created, added or sent an offer on, with what it counts.
4. A deal credited to the wrong person, or marked sourced when it was not? Press **Reassign** beside it, choose who, say whether they sourced the client, and write the reason.
5. **Commission rate** gives this person their own flat rate (empty: the Program settings). **Reverse** beside a commission stops it, for example for a household rental found later.
6. Staff enter their own home address (at their first sign-in, before they sign their agreement, or in their profile). It is needed before they add a rental or earn a commission, and spots a household rental. **Home address** here changes it if it is wrong.
7. The whole team: **Today** > **Overview**, the Sales card at the bottom. Choose another month and press **Show**.

| Figure | How it is counted |
| --- | --- |
| Credited to | Whoever created the quote or added the rental; for a website request, whoever sent its first offer. An Admin can reassign it. |
| Conversion | Of the deals credited in the period, the share confirmed so far. |
| Booked revenue | The rental charge before tax, after discounts, for bookings confirmed in the period. A cancelled booking counts only what was kept; refunds come off. |

## Sales staff: in person or remote

Each Sales person works in person (Toronto) or remote (anywhere, a contractor). Staff and roles lists them under Sales staff: in person or remote.

1. Press **Work mode** on a person (or on their Sales page), choose In person or Remote and give the reason. A new Sales person starts in person.
2. The list shows the mode, the rate now, the rate the month would end at, and for remote this month''s touches against 400, the peak hours scheduled this week (20 needed, Thursday to Sunday afternoons) and the replies on time.
3. On a remote person''s Sales page, Remote duties shows their checklist, touches, blocks and reply time. **Void** beside a touch logged by mistake takes it off, with a reason.
4. When you approve a Sales month, its mode, rates, touches and any drop are locked: a later change of mode or settings does not change it. Their My sales shows each month in one line.

|  | Rule |
| --- | --- |
| Rates | In person 10%, 15% from 50 rental days, 20% from 100. Remote 5 points lower on every tier: 5%, 10%, 15% |
| Credit | In person: walk-ins, handovers, partner visits and the rentals they source. Remote: only the rentals they source; a website request they answer with the first offer during their blocks is credited to them; a walk-in or a partner deal earns them nothing |
| Remote minimum | 400 touches a month. Under it, when the month ends, the month''s rate is one tier lower (5% becomes 2.5%). Settings > Program settings, Staff commissions, changes the minimum, the drop and the floor |

## An Admin has every staff page

An Admin account is only an Admin: it already has every page of the staff portals, so no office or field role can be added to it, and the invite form and Staff and roles refuse it. To work as staff, use a separate account. An Admin can still be given a field job and opens it on the field portal.
## Two records of one person

When two renter records are clearly the same person (the same phone verified with a code, or the same name, date of birth and phone), the site merges them by itself within 15 minutes, into the record with more bookings. Bookings, licences, cards, payments, documents and messages move. The person can then sign in with either email or with their phone number and a code, and gets one short note: "Your CarmaCars accounts are now one". A match on the name alone stays a task for you, and **Merge into this record** under the renter still works as before.

1. Open the renter. The Merged records card lists each merge, automatic or by staff, with what moved and the emails that now sign in there.
2. Two different people after all? Press **Undo** and say why. Everything moved goes back and both records are as they were.

## New staff: the academy, then the agreement, then the portal

Every staff member (never an Admin) opens their portal in this order: their staff agreement first, then the academy, then everything else (release 48: the agreement moved before the academy; anyone who already passed the academy is only asked to sign). Until the agreement is signed they open only **Welcome**, their profile, the guide and their documents to sign; after it, until the academy is passed, only the academy, the guide, their profile and Welcome.

1. The agreement is sent by itself to everyone without one, filled from their record and their hire''s pay and start date: the Field Staff Agreement for field work, the contractor agreement for customer service, Fleet, Finance and Sales (in person or remote). One reminder goes 3 days after it was sent.
2. **Team** > **Staff and roles**, **Staff agreements**: who has not signed, what the automatic send waits for (for example a field hire''s licence number), and **Waive** with the reason.
3. Welcome also asks for the name they go by (the preferred name, shown across the portals and on the staff list), and, once the agreement and the academy are done, shows the team''s WhatsApp group (Program settings, **WhatsApp team group link** and **WhatsApp Sales group link**; empty until you set them: while either is empty, Hiring warns and To do keeps an urgent task. Reset the invite link in WhatsApp, keep Add other members for admins only and Approve new participants on, then paste it). Each group shows the person''s member tag ("Name - Position") with Copy and the steps; I joined needs **I set my member tag**. The same link goes by email, once.

## Accounts locked for inactivity

A staff account with no sign-in or use for 10 days (Program settings, **Staff inactive lock days**) is locked; the person is warned by email on day 7 and sees "Account locked for inactivity" when they sign in. You get an alert. On **Team** > **Staff and roles** the row says **Locked for inactivity**: press **Unlock**. The staff list shows each person''s last sign-in. Admin accounts are never locked.

## Hours and the townhall

**Team** > **Timesheet**: the hours customer service, Fleet and Finance clocked (Clock in and out on their home page). Add hours someone forgot, or void a wrong entry, with the reason. A person not clocked in 15 minutes after their start time (customer service 9:00, Fleet 11:00, Toronto) is reminded.

**Breaks and idle time (release 35).** Customer service, Fleet and Finance press **Start break** and **End break** next to the clock; breaks have no fixed length. On **Timesheet**, each person''s days show the hours clocked and worked, their breaks (how many, the total and the longest) and their idle time, with every break and idle stretch listed. **Edit** or **Remove** a break with the reason (in the audit log). Finance sees the breaks but never the idle time. A break open past 30 minutes reminds the person and you. Whether breaks are paid is **Program settings** > va_breaks_paid (on: salaried; off: breaks come off the hours on the payroll, where each line shows the period''s breaks).

While someone is clocked in, not on a break and within their scheduled hours, the portal notes the fact of their activity (never keys, pages or screens), at most once a minute; their actions count too. With no activity for more than va_idle_alert_minutes (10), you get one alert, "Name (role) inactive since 10:42, 12 min", and one more at va_idle_followup_minutes (30). A call they are on (their Quo user, set with **Set Quo user** on Timesheet; the **Call** button; a note in the caller pop-up) and the townhall (joined or present, to its end plus 10 minutes) pause it. **KPIs** shows **Idle minutes** against kpi_idle_minutes_week.

**Meetings and Academy** > **Townhall**: the weekly staff call (Wednesdays at 6:30 pm Toronto). The deck builds itself every Sunday night from the week''s data: the week, platform updates, fleet, staff, sales with the leaderboard, finances and claims (the last two for Admins only). Add a note to any slide; **Build again** refreshes the numbers. With no call link in Program settings, **Join the call** opens the call in the site; staff add the call to their calendar from the page.

## The townhall day, attendance and the team slide (release 35)

1. The townhall is every Wednesday at 6:30 pm Toronto time. To change it, press **Change the day or time** on the Townhall page. Beside it, a table shows the website''s visitor sessions of the last 8 weeks for each day, as information. Field applicants'' live calls always take the hour before.
2. Every staff member is invited and reminded an hour before. **Join the call** on the townhall page, or **Check in** from 15 minutes before, counts them as there.
3. When the call ends, the people who missed it are recorded, the staff list shows "Missed N townhalls" for the last 8 weeks, and you get an alert with the names.
4. The deck''s last slide is the team: a tile per person with their role''s numbers for the week. Press **Add a shout-out** on a tile to add yours.

## Where staff live (release 35)

Welcome asks every hire for their city and country. In the Toronto area Sales keep the mode they were hired in; elsewhere Sales is remote. The staff list shows the location.

## Staff onboarding, breaks and shifts (release 35)

- New staff open their portal after four steps in order: the staff agreement, the academy, confirming the team''s WhatsApp groups, then an Admin''s or a Fleet team member''s approval (or a rejection with a reason the person sees). Everyone already working waits for the same approval once.
- Each person''s row on the Staff onboarding card in Settings and on the Fleet approvals list says exactly what is missing, for example "Waiting on: Academy (3 of 11 sections), Staff agreement signature". **Mark WhatsApp joined** records only the WhatsApp groups, at any step: it never passes the academy or signs the agreement, and it counts when the person reaches that step. Once the agreement and the academy are done, **Confirm WhatsApp and approve** marks the groups and approves in one press (Admins only, recorded in the audit log).
- Schedules: customer service, Fleet and Finance have a schedule per role, and an Admin can give one person their own. Today''s duty board shows who is working, late or absent.
- Breaks: office staff log a break from their home page, and the time on break is kept on their timesheet. While someone is on a break, on a call or in the townhall, the idle alert is paused; otherwise a person with no activity for a while on a shift gets an alert, then the Admins do.
- Quiet hours: staff alerts held by a person''s quiet hours arrive as one summary when they end, and no text goes to a renter at night (an answer asked for then arrives in the morning).
- Field staff set their availability (mornings, afternoons and evenings for each weekday) on Welcome and later on My shifts or Profile; Fleet and Admin see it on the shift board.
- Standing weekly shifts are claimed by themselves up to two weeks ahead; the minimum shifts a week is a Program setting (2 in 7 days), and anyone under it gets a reminder and a To do.
- Shifts are published by themselves every hour from the shift template in Program settings (Field jobs and handovers: one shift of 10:00 to 17:00 for one person, every second day, up to 14 days ahead, only forward from the latest shift already published and never before the start date set there). A handover or return no shift covers gets a shift of its own, 90 minutes either side.
- A published shift nobody has claimed 48 hours before it starts alerts Fleet and the Admins with the people to ask.
- Payroll runs every two weeks: Finance prepares it, an Admin approves it and records the payments. KPIs per role are on Team, KPIs, each against a target in Program settings.
- The townhall is every Wednesday at 6:30 pm Toronto time; two missed in a row lock the account until an Admin restores it. A townhall that did not happen (nobody attended, cancelled ahead, or marked by an Admin) counts nobody absent.

## Work chats only

All staff work communication happens in the group work chats (the Team group and the Sales group on WhatsApp, and the chats in the portal), never in private messages. It is in every staff guide and in the academy (Work chats). Answer a private work message in the group.

## Staff rewards (release 48)

1. **People** > **Team** > **Staff rewards** lists every staff member: whether they get rental perks and why not, their tier, their progress, their free days and what they used.
2. Rental perks are for in-person staff in Canada. Remote and international staff get none. Use **Perks** to switch one person on or off by hand, with the reason they read.
3. From day one (the academy and the agreement done): 15% off their own rentals. Sales earn 1 free day per 100 rental days booked, Field 1 per 100 handovers. Silver at 50 rental days booked in a month is 20% off; Gold at 100 is 25% off and 1 bonus free day. The month''s top seller gets a free weekend.
4. A perk rental is picked up within 48 hours of booking and never on dates a renter asked for, never on exotic or partner cars, and the staff member must be the driver. A free day ends after 6 months. A suspended account''s perks are frozen.
5. Free days go on CarmaCars'' and shareholders'' cars first. On a co-host owner''s car the owner is paid as at the full rate. Each perk used is posted as a staff benefit expense (account 5300).
6. **Add free days** gives a person free days by hand, with the reason. Every number is in **Settings** > **Program settings** > **Staff rewards**.
## Data to check on each record (release 48)

Every portal checks the person''s own record and shows them a box with the fix: Settings > Staff, Owners and Renters (renters with a booking in the last 90 days) list everyone with something open, in words. **Send reminder** sends a staff member an alert; an owner or a renter sees the box again at their next page, even a warning they put off. A blocking item (the staff agreement waiting for the licence number or the home address, an expired licence of someone who drives) cannot be put off. In-person staff with a home address outside Ontario are asked to confirm it with the reason; what they wrote is kept.

## Updated agreements to accept (release 48)

When a document changes (the terms of use, the privacy policy, the rental agreement, the owner program agreement, the staff agreements), everyone it binds sees one box at their next sign-in: what changed in a few lines, the new text, and **Accept and continue**. Accepting is recorded with the version, the time, the IP address and the device; nobody signs again. Declining keeps their portal closed and shows how to reach us. Admin settings, Terms, lists each version with how many accepted, declined or still wait, and who.

Release 48 published three: the rental agreement (the new return charges), the owner program agreement (owner use for someone else, the $150 Install Fee) and the staff agreements (confidentiality, non-solicitation for 12 months, data returned or deleted on exit, and a non-compete for contractors only: none for employees, as Ontario''s Employment Standards Act requires).

## People on the live map

The live map (Visitors, and Cars > Fleet tracking) has a **People** layer: staff on shift or on a job, and renters and owners at a pickup or return, each with a marker by role. Use the role chips to show or hide each group. Staff appear only after they accept the electronic monitoring policy, and never off duty; renters and owners only with their phone''s permission and only two hours either side of a pickup or return. Only the latest position is kept, plus a job''s points for 30 days. Admins and Fleet see everyone; customer service and Sales see renters at a pickup or return; Finance and field staff see no one.

## Resignations (release 50)

Staff resign themselves on their **Profile** (**Resign**, the last section; on **Welcome** while still in onboarding). You get an email and an alert, Finance too, and an Offboarding To do opens in the Admin queue.

**People** > **Staff and roles** shows **Resigning: last day** with the day notice was given, the reason and the **Offboarding To do** link. After the last day it shows Resigned, with the dates.

1. The To do lists what to do: final pay up to the last day (Finance), the keys, cards and equipment to collect (not tracked in the system), their open field jobs and shifts to reassign, and the leads, chats, To dos and claims to hand back.
2. Their field jobs and shifts after the last day go back to the queue at once; nobody can give them a shift or a job after it.
3. **Change last day** moves it earlier or later (from today); they are emailed the new day and the To do follows. **Withdraw resignation** cancels it for them. **End access now** ends it at once.
4. After the last day their access ends by itself (the same as **End access**), their open To dos and chats go back to the queues and their claims are released. **Restore** gives access back if they return.
5. Someone who resigned by email or in person: **Record a resignation** on their row, with the last day and the reason as they gave it. Today ends their access now.
6. The connector''s `list_staff` shows each person''s resignation.

## Managers and their teams (release 51)

Open **Team** > **Staff and roles**. The **Manager** column shows each person''s manager, or the size of a manager''s team.

1. Press **Make manager** on the person who manages.
2. On each staff member, press **Assign to a manager**, choose the manager and press **Save**. Both are told.
3. **Not a manager** ends it: their team is unassigned and told.

A manager opens **My team** in their portal and in the app (Profile, **My team**): each member''s hours in the last 7 days, academy progress, pay owed, field jobs and when they were last on; one member''s KPIs, jobs, hours and last 20 actions. It is read only, with no pay details, addresses or customer numbers. Nobody manages themself, and a team never loops back.',
  '<p class="gd-p">Let people in, help them back in when they are locked out, and see exactly what they see. Every step is recorded in the audit log.</p><section class="gd-task" id="people-and-access-portals-and-sign-in" data-gd-task><h2 class="gd-h2">Portals and sign-in</h2><p class="gd-p">Open <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Portals and view as</b>. Every portal has a card.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each card links to <b class="gd-ui">Its sign-in page</b>, the address to send that person.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a person in the list on the card.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Open as this person</b> to see that portal as they see it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The site&#39;s own test accounts (verify- addresses and Resend&#39;s test inboxes) are marked &quot;Test account&quot; in People who can sign in. They sign in like anyone, but no real work is ever given to them (see Data health).</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/820"><img src="/guides/img/admin-27-portals-desktop-0361bf61.jpg" alt="" loading="lazy" decoding="async" width="1440" height="820"><span class="gd-pin" style="left:65.9%;top:30.2%" aria-hidden="true">1</span><span class="gd-pin" style="left:58.1%;top:39.4%" aria-hidden="true">2</span><span class="gd-pin" style="left:51.6%;top:45.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-invite-a-person" data-gd-task><h2 class="gd-h2">Invite a person</h2><p class="gd-p">Invitations work for staff, field staff, owners and investors. The person gets our invitation email and chooses a password.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under Invite a person, choose the Role: Staff (assistant), Field staff, Owner on file or Investor on file. Admin is not offered: only rent@carmacars.ca can be an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Fill in the Name and Email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">For staff, pick the Main function, and tick Also covers for any other function they help with. For field staff, pick the Field function.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Invite</b>. The link in the email works for 24 hours.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/360"><img src="/guides/img/admin-27-portals-desktop-c10725cb.jpg" alt="" loading="lazy" decoding="async" width="1230" height="360"><span class="gd-pin" style="left:18.8%;top:40.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:50%;top:40.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:18.8%;top:66.7%" aria-hidden="true">3</span><span class="gd-pin" style="left:9.8%;top:87.8%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Someone who already signs in gets the new role at once, with no email. Owners and investors must be on file first: People &gt; Owners and People &gt; Partners and investors &gt; Investors also have a one-click invite for a record without a sign-in.</div></aside></section><section class="gd-task" id="people-and-access-add-an-investor" data-gd-task><h2 class="gd-h2">Add an investor</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">People</b> &gt; <b class="gd-ui">Partners and investors</b> &gt; <b class="gd-ui">Investors</b> and press <b class="gd-ui">Add an investor</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Fill in the Legal name and the Type: Individual, or Corporation with the Person who signs for the corporation. Then the Email, the Phone and the Address (start typing and choose it).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Optional: the Amount committed, and the Yearly return offered (the investor offer&#39;s, 30% unless you change it; the investment agreement sets the one that applies).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Invite now is ticked: press <b class="gd-ui">Add and invite</b>. The record is added and the investor gets the invitation to choose a password for the investor portal. Untick it to add the record only, and invite later from the list.</div></li></ol></div></section><section class="gd-task" id="people-and-access-send-a-password-link" data-gd-task><h2 class="gd-h2">Send a password link</h2><p class="gd-p">For anyone who forgot their password or let their invitation expire.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under People who can sign in, search by name or email.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On their row, press <b class="gd-ui">Send password link</b>. They get &quot;Reset your CarmaCars password&quot;, valid for 24 hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">View as (...)</b> on the same row opens their portal, read only.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/440"><img src="/guides/img/admin-27-portals-desktop-ee9b3e94.jpg" alt="" loading="lazy" decoding="async" width="1230" height="440"><span class="gd-pin" style="left:74.8%;top:6.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:68.2%;top:28.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:84.1%;top:28.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-view-as-see-what-someone-sees" data-gd-task><h2 class="gd-h2">View as: see what someone sees</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A red banner says &quot;Viewing as Name (email), read only.&quot; on every page.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Click around their portal. Nothing can be changed: every save is refused.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Exit</b> to come back. A view also ends by itself after 30 minutes.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/owner</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/620"><img src="/guides/img/admin-28-view-as-desktop-f858e38c.jpg" alt="" loading="lazy" decoding="async" width="1440" height="620"><span class="gd-pin" style="left:48.6%;top:4.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.4%;top:4.5%" aria-hidden="true">3</span></div></div></figure></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Can&#39;t change anything in Admin? You may still be viewing as someone. Look for the red banner and press Exit.</div></aside></section><section class="gd-task" id="people-and-access-the-audit-log" data-gd-task><h2 class="gd-h2">The audit log</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Logs</b>, the <b class="gd-ui">Changes</b> tab, shows who changed what, and when.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Changes lists every change with the person, the action, the table and the record. Data access lists lookups of private data.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every View as is recorded (view_as_start), with the person viewed.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Search by table, record id or value.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/audit</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/560"><img src="/guides/img/admin-29-audit-desktop-b7504100.jpg" alt="" loading="lazy" decoding="async" width="1440" height="560"><span class="gd-pin" style="left:22.6%;top:31.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:39%;top:46.4%" aria-hidden="true">2</span><span class="gd-pin" style="left:89.6%;top:20.7%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-staff-and-roles" data-gd-task><h2 class="gd-h2">Staff and roles</h2><p class="gd-p"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Team</b> opens Staff and roles.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Invite staff here too: Role, Name, Email, Main function and Also covers, then <b class="gd-ui">Invite</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">After <b class="gd-ui">Invite</b>, their staff agreement opens right under the form, with its values filled from the staff profile and the defaults of their function. Check them and press <b class="gd-ui">Send the agreement to sign</b>. The search box also filters the people waiting for your approval.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The list shows current staff and the people waiting for approval. Inactive staff, previous hires and the automated verify accounts are hidden: tick <b class="gd-ui">Show previous hires and inactive</b> to see them. <b class="gd-ui">Find a person</b> searches the name, email, role and function, hidden or not.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Actions</b> on a row to open what you can do for that person: <b class="gd-ui">Send password link</b>, <b class="gd-ui">View as (...)</b>, Limits (how much they may approve or refund), <b class="gd-ui">Change name</b>, birthday, <b class="gd-ui">Record a resignation</b> and the rest.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A row that says <b class="gd-ui">Tag them in the team WhatsApp group</b> is waiting at the WhatsApp step: tag the person in the group first, then press <b class="gd-ui">Approve onboarding</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press <b class="gd-ui">End access</b> to close their staff portal at once. <b class="gd-ui">Restore</b> undoes it.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/settings/staff</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/780"><img src="/guides/img/admin-26-staff-desktop-72287d0b.jpg" alt="" loading="lazy" decoding="async" width="1440" height="780"><span class="gd-pin" style="left:20.8%;top:59%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.4%;top:86.7%" aria-hidden="true">2</span><span class="gd-pin" style="left:83.3%;top:92.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-admin-access" data-gd-task><h2 class="gd-h2">Admin access</h2><p class="gd-p"><b class="gd-ui">Settings</b>, then Admin access. Who may hold the Admin role.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The list holds rent@carmacars.ca, and verify-admin@carmacars.ca, the automated test account the site&#39;s nightly checks sign in with.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Below it: everyone who holds the Admin role now. Each must be on the list; the database refuses the Admin role to any other address.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Change the list only if the business&#39;s Admin address changes.</div></li></ol></div></section><section class="gd-task" id="people-and-access-staff-scorecards" data-gd-task><h2 class="gd-h2">Staff scorecards</h2><p class="gd-p">See how each assistant is doing against the targets.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a staff member&#39;s row in Staff and roles, press <b class="gd-ui">Scorecard</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">By week shows each measure (for example quote sent within 5 minutes) and the result for each week.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A task meets its target when it is done by its due time. Daily checks count when done by 9:00 and 18:00.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/scorecard</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/350"><img src="/guides/img/va-sales-05-scorecard-desktop-956a5a9e.jpg" alt="" loading="lazy" decoding="async" width="1230" height="350"><span class="gd-pin" style="left:21.1%;top:42.9%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-sales-by-staff-member" data-gd-task><h2 class="gd-h2">Sales by staff member</h2><p class="gd-p">See each person&#39;s commissions, quotes, offers, rentals added, bookings confirmed and booked revenue.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a staff member&#39;s row in Staff and roles, press <b class="gd-ui">Sales</b>. Press <b class="gd-ui">By week</b> or <b class="gd-ui">By month</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The tiles show the current week or month. By week (or By month) lists each period: quotes created, offers sent, rentals added, bookings confirmed, conversion and booked revenue.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Follow-ups due lists their open deals with the next step. Deals lists each booking they created, added or sent an offer on, with what it counts.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A deal credited to the wrong person, or marked sourced when it was not? Press <b class="gd-ui">Reassign</b> beside it, choose who, say whether they sourced the client, and write the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Commission rate</b> gives this person their own flat rate (empty: the Program settings). <b class="gd-ui">Reverse</b> beside a commission stops it, for example for a household rental found later.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Staff enter their own home address (at their first sign-in, before they sign their agreement, or in their profile). It is needed before they add a rental or earn a commission, and spots a household rental. <b class="gd-ui">Home address</b> here changes it if it is wrong.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The whole team: <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Overview</b>, the Sales card at the bottom. Choose another month and press <b class="gd-ui">Show</b>.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Figure</th><th scope="col">How it is counted</th></tr></thead><tbody><tr><td>Credited to</td><td>Whoever created the quote or added the rental; for a website request, whoever sent its first offer. An Admin can reassign it.</td></tr><tr><td>Conversion</td><td>Of the deals credited in the period, the share confirmed so far.</td></tr><tr><td>Booked revenue</td><td>The rental charge before tax, after discounts, for bookings confirmed in the period. A cancelled booking counts only what was kept; refunds come off.</td></tr></tbody></table></div></section><section class="gd-task" id="people-and-access-sales-staff-in-person-or-remote" data-gd-task><h2 class="gd-h2">Sales staff: in person or remote</h2><p class="gd-p">Each Sales person works in person (Toronto) or remote (anywhere, a contractor). Staff and roles lists them under Sales staff: in person or remote.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Work mode</b> on a person (or on their Sales page), choose In person or Remote and give the reason. A new Sales person starts in person.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The list shows the mode, the rate now, the rate the month would end at, and for remote this month&#39;s touches against 400, the peak hours scheduled this week (20 needed, Thursday to Sunday afternoons) and the replies on time.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On a remote person&#39;s Sales page, Remote duties shows their checklist, touches, blocks and reply time. <b class="gd-ui">Void</b> beside a touch logged by mistake takes it off, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">When you approve a Sales month, its mode, rates, touches and any drop are locked: a later change of mode or settings does not change it. Their My sales shows each month in one line.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col"></th><th scope="col">Rule</th></tr></thead><tbody><tr><td>Rates</td><td>In person 10%, 15% from 50 rental days, 20% from 100. Remote 5 points lower on every tier: 5%, 10%, 15%</td></tr><tr><td>Credit</td><td>In person: walk-ins, handovers, partner visits and the rentals they source. Remote: only the rentals they source; a website request they answer with the first offer during their blocks is credited to them; a walk-in or a partner deal earns them nothing</td></tr><tr><td>Remote minimum</td><td>400 touches a month. Under it, when the month ends, the month&#39;s rate is one tier lower (5% becomes 2.5%). Settings &gt; Program settings, Staff commissions, changes the minimum, the drop and the floor</td></tr></tbody></table></div></section><section class="gd-task" id="people-and-access-an-admin-has-every-staff-page" data-gd-task><h2 class="gd-h2">An Admin has every staff page</h2><p class="gd-p">An Admin account is only an Admin: it already has every page of the staff portals, so no office or field role can be added to it, and the invite form and Staff and roles refuse it. To work as staff, use a separate account. An Admin can still be given a field job and opens it on the field portal.</p></section><section class="gd-task" id="people-and-access-two-records-of-one-person" data-gd-task><h2 class="gd-h2">Two records of one person</h2><p class="gd-p">When two renter records are clearly the same person (the same phone verified with a code, or the same name, date of birth and phone), the site merges them by itself within 15 minutes, into the record with more bookings. Bookings, licences, cards, payments, documents and messages move. The person can then sign in with either email or with their phone number and a code, and gets one short note: &quot;Your CarmaCars accounts are now one&quot;. A match on the name alone stays a task for you, and <b class="gd-ui">Merge into this record</b> under the renter still works as before.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the renter. The Merged records card lists each merge, automatic or by staff, with what moved and the emails that now sign in there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Two different people after all? Press <b class="gd-ui">Undo</b> and say why. Everything moved goes back and both records are as they were.</div></li></ol></div></section><section class="gd-task" id="people-and-access-new-staff-the-academy-then-the-agreement-then-the-portal" data-gd-task><h2 class="gd-h2">New staff: the academy, then the agreement, then the portal</h2><p class="gd-p">Every staff member (never an Admin) opens their portal in this order: their staff agreement first, then the academy, then everything else (release 48: the agreement moved before the academy; anyone who already passed the academy is only asked to sign). Until the agreement is signed they open only <b class="gd-ui">Welcome</b>, their profile, the guide and their documents to sign; after it, until the academy is passed, only the academy, the guide, their profile and Welcome.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The agreement is sent by itself to everyone without one, filled from their record and their hire&#39;s pay and start date: the Field Staff Agreement for field work, the contractor agreement for customer service, Fleet, Finance and Sales (in person or remote). One reminder goes 3 days after it was sent.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b>, <b class="gd-ui">Staff agreements</b>: who has not signed, what the automatic send waits for (for example a field hire&#39;s licence number), and <b class="gd-ui">Waive</b> with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Welcome also asks for the name they go by (the preferred name, shown across the portals and on the staff list), and, once the agreement and the academy are done, shows the team&#39;s WhatsApp group (Program settings, <b class="gd-ui">WhatsApp team group link</b> and <b class="gd-ui">WhatsApp Sales group link</b>; empty until you set them: while either is empty, Hiring warns and To do keeps an urgent task. Reset the invite link in WhatsApp, keep Add other members for admins only and Approve new participants on, then paste it). Each group shows the person&#39;s member tag (&quot;Name - Position&quot;) with Copy and the steps; I joined needs <b class="gd-ui">I set my member tag</b>. The same link goes by email, once.</div></li></ol></div></section><section class="gd-task" id="people-and-access-accounts-locked-for-inactivity" data-gd-task><h2 class="gd-h2">Accounts locked for inactivity</h2><p class="gd-p">A staff account with no sign-in or use for 10 days (Program settings, <b class="gd-ui">Staff inactive lock days</b>) is locked; the person is warned by email on day 7 and sees &quot;Account locked for inactivity&quot; when they sign in. You get an alert. On <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b> the row says <b class="gd-ui">Locked for inactivity</b>: press <b class="gd-ui">Unlock</b>. The staff list shows each person&#39;s last sign-in. Admin accounts are never locked.</p></section><section class="gd-task" id="people-and-access-hours-and-the-townhall" data-gd-task><h2 class="gd-h2">Hours and the townhall</h2><p class="gd-p"><b class="gd-ui">Team</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked (Clock in and out on their home page). Add hours someone forgot, or void a wrong entry, with the reason. A person not clocked in 15 minutes after their start time (customer service 9:00, Fleet 11:00, Toronto) is reminded.</p><p class="gd-p"><b class="gd-ui">Breaks and idle time (release 35).</b> Customer service, Fleet and Finance press <b class="gd-ui">Start break</b> and <b class="gd-ui">End break</b> next to the clock; breaks have no fixed length. On <b class="gd-ui">Timesheet</b>, each person&#39;s days show the hours clocked and worked, their breaks (how many, the total and the longest) and their idle time, with every break and idle stretch listed. <b class="gd-ui">Edit</b> or <b class="gd-ui">Remove</b> a break with the reason (in the audit log). Finance sees the breaks but never the idle time. A break open past 30 minutes reminds the person and you. Whether breaks are paid is <b class="gd-ui">Program settings</b> &gt; va_breaks_paid (on: salaried; off: breaks come off the hours on the payroll, where each line shows the period&#39;s breaks).</p><p class="gd-p">While someone is clocked in, not on a break and within their scheduled hours, the portal notes the fact of their activity (never keys, pages or screens), at most once a minute; their actions count too. With no activity for more than va_idle_alert_minutes (10), you get one alert, &quot;Name (role) inactive since 10:42, 12 min&quot;, and one more at va_idle_followup_minutes (30). A call they are on (their Quo user, set with <b class="gd-ui">Set Quo user</b> on Timesheet; the <b class="gd-ui">Call</b> button; a note in the caller pop-up) and the townhall (joined or present, to its end plus 10 minutes) pause it. <b class="gd-ui">KPIs</b> shows <b class="gd-ui">Idle minutes</b> against kpi_idle_minutes_week.</p><p class="gd-p"><b class="gd-ui">Meetings and Academy</b> &gt; <b class="gd-ui">Townhall</b>: the weekly staff call (Wednesdays at 6:30 pm Toronto). The deck builds itself every Sunday night from the week&#39;s data: the week, platform updates, fleet, staff, sales with the leaderboard, finances and claims (the last two for Admins only). Add a note to any slide; <b class="gd-ui">Build again</b> refreshes the numbers. With no call link in Program settings, <b class="gd-ui">Join the call</b> opens the call in the site; staff add the call to their calendar from the page.</p></section><section class="gd-task" id="people-and-access-the-townhall-day-attendance-and-the-team-slide-release-35" data-gd-task><h2 class="gd-h2">The townhall day, attendance and the team slide (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The townhall is every Wednesday at 6:30 pm Toronto time. To change it, press <b class="gd-ui">Change the day or time</b> on the Townhall page. Beside it, a table shows the website&#39;s visitor sessions of the last 8 weeks for each day, as information. Field applicants&#39; live calls always take the hour before.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every staff member is invited and reminded an hour before. <b class="gd-ui">Join the call</b> on the townhall page, or <b class="gd-ui">Check in</b> from 15 minutes before, counts them as there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the call ends, the people who missed it are recorded, the staff list shows &quot;Missed N townhalls&quot; for the last 8 weeks, and you get an alert with the names.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The deck&#39;s last slide is the team: a tile per person with their role&#39;s numbers for the week. Press <b class="gd-ui">Add a shout-out</b> on a tile to add yours.</div></li></ol></div></section><section class="gd-task" id="people-and-access-where-staff-live-release-35" data-gd-task><h2 class="gd-h2">Where staff live (release 35)</h2><p class="gd-p">Welcome asks every hire for their city and country. In the Toronto area Sales keep the mode they were hired in; elsewhere Sales is remote. The staff list shows the location.</p></section><section class="gd-task" id="people-and-access-staff-onboarding-breaks-and-shifts-release-35" data-gd-task><h2 class="gd-h2">Staff onboarding, breaks and shifts (release 35)</h2><ul class="gd-ul"><li>New staff open their portal after four steps in order: the staff agreement, the academy, confirming the team&#39;s WhatsApp groups, then an Admin&#39;s or a Fleet team member&#39;s approval (or a rejection with a reason the person sees). Everyone already working waits for the same approval once.</li><li>Each person&#39;s row on the Staff onboarding card in Settings and on the Fleet approvals list says exactly what is missing, for example &quot;Waiting on: Academy (3 of 11 sections), Staff agreement signature&quot;. <b class="gd-ui">Mark WhatsApp joined</b> records only the WhatsApp groups, at any step: it never passes the academy or signs the agreement, and it counts when the person reaches that step. Once the agreement and the academy are done, <b class="gd-ui">Confirm WhatsApp and approve</b> marks the groups and approves in one press (Admins only, recorded in the audit log).</li><li>Schedules: customer service, Fleet and Finance have a schedule per role, and an Admin can give one person their own. Today&#39;s duty board shows who is working, late or absent.</li><li>Breaks: office staff log a break from their home page, and the time on break is kept on their timesheet. While someone is on a break, on a call or in the townhall, the idle alert is paused; otherwise a person with no activity for a while on a shift gets an alert, then the Admins do.</li><li>Quiet hours: staff alerts held by a person&#39;s quiet hours arrive as one summary when they end, and no text goes to a renter at night (an answer asked for then arrives in the morning).</li><li>Field staff set their availability (mornings, afternoons and evenings for each weekday) on Welcome and later on My shifts or Profile; Fleet and Admin see it on the shift board.</li><li>Standing weekly shifts are claimed by themselves up to two weeks ahead; the minimum shifts a week is a Program setting (2 in 7 days), and anyone under it gets a reminder and a To do.</li><li>Shifts are published by themselves every hour from the shift template in Program settings (Field jobs and handovers: one shift of 10:00 to 17:00 for one person, every second day, up to 14 days ahead, only forward from the latest shift already published and never before the start date set there). A handover or return no shift covers gets a shift of its own, 90 minutes either side.</li><li>A published shift nobody has claimed 48 hours before it starts alerts Fleet and the Admins with the people to ask.</li><li>Payroll runs every two weeks: Finance prepares it, an Admin approves it and records the payments. KPIs per role are on Team, KPIs, each against a target in Program settings.</li><li>The townhall is every Wednesday at 6:30 pm Toronto time; two missed in a row lock the account until an Admin restores it. A townhall that did not happen (nobody attended, cancelled ahead, or marked by an Admin) counts nobody absent.</li></ul></section><section class="gd-task" id="people-and-access-work-chats-only" data-gd-task><h2 class="gd-h2">Work chats only</h2><p class="gd-p">All staff work communication happens in the group work chats (the Team group and the Sales group on WhatsApp, and the chats in the portal), never in private messages. It is in every staff guide and in the academy (Work chats). Answer a private work message in the group.</p></section><section class="gd-task" id="people-and-access-staff-rewards-release-48" data-gd-task><h2 class="gd-h2">Staff rewards (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff rewards</b> lists every staff member: whether they get rental perks and why not, their tier, their progress, their free days and what they used.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Rental perks are for in-person staff in Canada. Remote and international staff get none. Use <b class="gd-ui">Perks</b> to switch one person on or off by hand, with the reason they read.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">From day one (the academy and the agreement done): 15% off their own rentals. Sales earn 1 free day per 100 rental days booked, Field 1 per 100 handovers. Silver at 50 rental days booked in a month is 20% off; Gold at 100 is 25% off and 1 bonus free day. The month&#39;s top seller gets a free weekend.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A perk rental is picked up within 48 hours of booking and never on dates a renter asked for, never on exotic or partner cars, and the staff member must be the driver. A free day ends after 6 months. A suspended account&#39;s perks are frozen.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Free days go on CarmaCars&#39; and shareholders&#39; cars first. On a co-host owner&#39;s car the owner is paid as at the full rate. Each perk used is posted as a staff benefit expense (account 5300).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Add free days</b> gives a person free days by hand, with the reason. Every number is in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Staff rewards</b>.</div></li></ol></div></section><section class="gd-task" id="people-and-access-data-to-check-on-each-record-release-48" data-gd-task><h2 class="gd-h2">Data to check on each record (release 48)</h2><p class="gd-p">Every portal checks the person&#39;s own record and shows them a box with the fix: Settings &gt; Staff, Owners and Renters (renters with a booking in the last 90 days) list everyone with something open, in words. <b class="gd-ui">Send reminder</b> sends a staff member an alert; an owner or a renter sees the box again at their next page, even a warning they put off. A blocking item (the staff agreement waiting for the licence number or the home address, an expired licence of someone who drives) cannot be put off. In-person staff with a home address outside Ontario are asked to confirm it with the reason; what they wrote is kept.</p></section><section class="gd-task" id="people-and-access-updated-agreements-to-accept-release-48" data-gd-task><h2 class="gd-h2">Updated agreements to accept (release 48)</h2><p class="gd-p">When a document changes (the terms of use, the privacy policy, the rental agreement, the owner program agreement, the staff agreements), everyone it binds sees one box at their next sign-in: what changed in a few lines, the new text, and <b class="gd-ui">Accept and continue</b>. Accepting is recorded with the version, the time, the IP address and the device; nobody signs again. Declining keeps their portal closed and shows how to reach us. Admin settings, Terms, lists each version with how many accepted, declined or still wait, and who.</p><p class="gd-p">Release 48 published three: the rental agreement (the new return charges), the owner program agreement (owner use for someone else, the $150 Install Fee) and the staff agreements (confidentiality, non-solicitation for 12 months, data returned or deleted on exit, and a non-compete for contractors only: none for employees, as Ontario&#39;s Employment Standards Act requires).</p></section><section class="gd-task" id="people-and-access-people-on-the-live-map" data-gd-task><h2 class="gd-h2">People on the live map</h2><p class="gd-p">The live map (Visitors, and Cars &gt; Fleet tracking) has a <b class="gd-ui">People</b> layer: staff on shift or on a job, and renters and owners at a pickup or return, each with a marker by role. Use the role chips to show or hide each group. Staff appear only after they accept the electronic monitoring policy, and never off duty; renters and owners only with their phone&#39;s permission and only two hours either side of a pickup or return. Only the latest position is kept, plus a job&#39;s points for 30 days. Admins and Fleet see everyone; customer service and Sales see renters at a pickup or return; Finance and field staff see no one.</p></section><section class="gd-task" id="people-and-access-resignations-release-50" data-gd-task><h2 class="gd-h2">Resignations (release 50)</h2><p class="gd-p">Staff resign themselves on their <b class="gd-ui">Profile</b> (<b class="gd-ui">Resign</b>, the last section; on <b class="gd-ui">Welcome</b> while still in onboarding). You get an email and an alert, Finance too, and an Offboarding To do opens in the Admin queue.</p><p class="gd-p"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Staff and roles</b> shows <b class="gd-ui">Resigning: last day</b> with the day notice was given, the reason and the <b class="gd-ui">Offboarding To do</b> link. After the last day it shows Resigned, with the dates.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The To do lists what to do: final pay up to the last day (Finance), the keys, cards and equipment to collect (not tracked in the system), their open field jobs and shifts to reassign, and the leads, chats, To dos and claims to hand back.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Their field jobs and shifts after the last day go back to the queue at once; nobody can give them a shift or a job after it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Change last day</b> moves it earlier or later (from today); they are emailed the new day and the To do follows. <b class="gd-ui">Withdraw resignation</b> cancels it for them. <b class="gd-ui">End access now</b> ends it at once.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">After the last day their access ends by itself (the same as <b class="gd-ui">End access</b>), their open To dos and chats go back to the queues and their claims are released. <b class="gd-ui">Restore</b> gives access back if they return.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Someone who resigned by email or in person: <b class="gd-ui">Record a resignation</b> on their row, with the last day and the reason as they gave it. Today ends their access now.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The connector&#39;s <span class="gd-url">list_staff</span> shows each person&#39;s resignation.</div></li></ol></div></section><section class="gd-task" id="people-and-access-managers-and-their-teams-release-51" data-gd-task><h2 class="gd-h2">Managers and their teams (release 51)</h2><p class="gd-p">Open <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b>. The <b class="gd-ui">Manager</b> column shows each person&#39;s manager, or the size of a manager&#39;s team.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Make manager</b> on the person who manages.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On each staff member, press <b class="gd-ui">Assign to a manager</b>, choose the manager and press <b class="gd-ui">Save</b>. Both are told.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Not a manager</b> ends it: their team is unassigned and told.</div></li></ol></div><p class="gd-p">A manager opens <b class="gd-ui">My team</b> in their portal and in the app (Profile, <b class="gd-ui">My team</b>): each member&#39;s hours in the last 7 days, academy progress, pay owed, field jobs and when they were last on; one member&#39;s KPIs, jobs, hours and last 20 actions. It is read only, with no pay details, addresses or customer numbers. Nobody manages themself, and a team never loops back.</p></section>');
select app.guide_release_section('admin', 'requests-offers-and-bookings', 'chapter', 'people-and-access', 'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Send offer**, **Follow up** or **Open**. **Decline** sits beside **Send offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. The Review and offer tab shows the request as the renter sent it.
2. Adjust the car, the dates, the rate type, the places, the rates (under **Show rate card**) and fees, the deposit and extras. A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. Price on the right updates as you change things.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. More options: another Protection Plan price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: press **Change** to set one by hand, **Reset to automatic** to undo it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), Overview, **Edit the booking**, **Edit**.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter sees the balance on their booking with a Pay button, and pays by card on Stripe''s form.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter Stripe''s secure form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. **Save a card** saves the renter''s card without charging it. Card readers, the fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit**, and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. Overview shows the trip, the renter, what is still missing for the handover, and the price.
3. Open tasks for this booking, with the queue and the due time.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for Stripe.

1. When a card payment is disputed, the evidence pack is built by itself from Stripe''s notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks from Stripe. It is staged in Stripe as the dispute''s evidence, and To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit Stripe''s 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then **Submit to Stripe** before the evidence date. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (not sent to Stripe: download it).
7. A dispute Stripe cannot send here (the account is closed): on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack**, submit it in the Stripe Dashboard (Payments, Disputes) before the deadline, then press **Mark submitted** on the card or on the To do. Only an Admin marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model (within the day''s AI allowance).

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Admin: undo or let it go**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Stripe Dashboard, or on a card reader, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. A Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Stripe.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Stripe payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A hold on a reader lapses after 2 days, one made online after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Stripe Dashboard or through a Stripe payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard). **Look up** shows what Stripe says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured. **Money** > **Unlinked Stripe** lists, every night, the Stripe payments of the last 60 days that no booking knows, with a best guess of the booking.

### Charge or hold the deposit on the card reader
With the S700 paired (Settings > Card reader), the **Money** tab has **Charge on reader** (everything open, the rental, the fees or a later charge) and **Hold deposit on reader**. Press **Send to the reader**: the amount shows on the reader and the renter taps, inserts or swipes the card. The screen updates by itself; **Cancel** stops the reader and nothing is charged. A deposit hold is captured or released from Settle the deposit like any hold.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; on the reader it is refused before the money is taken; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) tick themselves as photos are tagged. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap vehicle** instead.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

RentalCover covers up to $50,000 an incident, so the plan is offered only for a car worth less. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Gold Rewards renters only) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner''s own trip ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Secondary contact and rideshare documents (release 35)

The booking shows the renter''s **Secondary contact** when they gave one: call them when the renter cannot be reached. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1940 Eglinton Ave E, Scarborough): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
', 'Requests, offers and bookings', 'See what is out, coming back and owed now; send an offer with or without a request, change it in place, take payments by part, run a booking.',
  'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Send offer**, **Follow up** or **Open**. **Decline** sits beside **Send offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. The Review and offer tab shows the request as the renter sent it.
2. Adjust the car, the dates, the rate type, the places, the rates (under **Show rate card**) and fees, the deposit and extras. A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. Price on the right updates as you change things.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. More options: another Protection Plan price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: press **Change** to set one by hand, **Reset to automatic** to undo it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), Overview, **Edit the booking**, **Edit**.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter sees the balance on their booking with a Pay button, and pays by card on Stripe''s form.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter Stripe''s secure form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. **Save a card** saves the renter''s card without charging it. Card readers, the fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit**, and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. Overview shows the trip, the renter, what is still missing for the handover, and the price.
3. Open tasks for this booking, with the queue and the due time.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for Stripe.

1. When a card payment is disputed, the evidence pack is built by itself from Stripe''s notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks from Stripe. It is staged in Stripe as the dispute''s evidence, and To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit Stripe''s 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then **Submit to Stripe** before the evidence date. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (not sent to Stripe: download it).
7. A dispute Stripe cannot send here (the account is closed): on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack**, submit it in the Stripe Dashboard (Payments, Disputes) before the deadline, then press **Mark submitted** on the card or on the To do. Only an Admin marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model (within the day''s AI allowance).

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Admin: undo or let it go**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Stripe Dashboard, or on a card reader, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. A Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Stripe.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Stripe payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A hold on a reader lapses after 2 days, one made online after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Stripe Dashboard or through a Stripe payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard). **Look up** shows what Stripe says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured. **Money** > **Unlinked Stripe** lists, every night, the Stripe payments of the last 60 days that no booking knows, with a best guess of the booking.

### Charge or hold the deposit on the card reader
With the S700 paired (Settings > Card reader), the **Money** tab has **Charge on reader** (everything open, the rental, the fees or a later charge) and **Hold deposit on reader**. Press **Send to the reader**: the amount shows on the reader and the renter taps, inserts or swipes the card. The screen updates by itself; **Cancel** stops the reader and nothing is charged. A deposit hold is captured or released from Settle the deposit like any hold.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; on the reader it is refused before the money is taken; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) tick themselves as photos are tagged. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&LDW and PAP/PEC. A box you typed shows the **Original** the form printed, and **Edit log** lists every change with who made it and when. Typed charges do not change the totals: change the booking''s fees to change what is billed.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap vehicle** instead.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

RentalCover covers up to $50,000 an incident, so the plan is offered only for a car worth less. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Gold Rewards renters only) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner''s own trip ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Secondary contact and rideshare documents (release 35)

The booking shows the renter''s **Secondary contact** when they gave one: call them when the renter cannot be reached. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1940 Eglinton Ave E, Scarborough): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
',
  '<p class="gd-p">A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.</p><section class="gd-task" id="requests-offers-and-bookings-bookings-now-what-is-out-coming-back-and-owed" data-gd-task><h2 class="gd-h2">Bookings now: what is out, coming back and owed</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b>. It opens on <b class="gd-ui">Now</b>, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Out now</b>: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with <b class="gd-ui">Out (pickup not recorded)</b>. The car most likely left. Press <b class="gd-ui">Mark picked up</b>: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter&#39;s signature (or an Admin&#39;s reason), the agreement&#39;s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Coming back</b>: overdue, today and tomorrow, by the time each is due.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Going out</b>: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Money due</b>: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Free now</b>: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners&#39; cars are counted apart.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Placeholder bookings never show on Now.</div></aside><h3 class="gd-h3">Payment plans</h3><p class="gd-p">A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the <b class="gd-ui">Payment plan</b> card on Overview or Money, and press <b class="gd-ui">Change the plan</b>. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows <b class="gd-ui">Insurer billed</b> and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.</p></section><section class="gd-task" id="requests-offers-and-bookings-all-bookings" data-gd-task><h2 class="gd-h2">All bookings</h2><p class="gd-p">The <b class="gd-ui">All bookings</b> tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). <b class="gd-ui">Out now</b> shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-request-queue" data-gd-task><h2 class="gd-h2">The request queue</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Requests and offers</b>. The oldest waiting request is at the top.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: <b class="gd-ui">Send offer</b>, <b class="gd-ui">Follow up</b> or <b class="gd-ui">Open</b>. <b class="gd-ui">Decline</b> sits beside <b class="gd-ui">Send offer</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Waiting shows how long the renter has waited (&quot;12 min&quot;, &quot;3 h&quot;, &quot;2 days&quot;); red means past the first reply target (5 minutes, set in Program settings). <b class="gd-ui">Promise</b> counts down the 2 hours the site promises the renter.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; <b class="gd-ui">Active</b> always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing &gt; Leads &gt; Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/requests</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/820"><img src="/guides/img/admin-02-requests-desktop-6521282d.jpg" alt="" loading="lazy" decoding="async" width="1440" height="820"><span class="gd-pin" style="left:38.9%;top:29.9%" aria-hidden="true">1</span><span class="gd-pin" style="left:22.2%;top:43.3%" aria-hidden="true">2</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless &quot;Email the renter when their request expires that way&quot; is on in Program settings.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-answer-a-request-with-an-offer" data-gd-task><h2 class="gd-h2">Answer a request with an offer</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The Review and offer tab shows the request as the renter sent it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Adjust the car, the dates, the rate type, the places, the rates (under <b class="gd-ui">Show rate card</b>) and fees, the deposit and extras. A place changed away from a delivery or a collection takes its fee box and its fee with it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Price on the right updates as you change things.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a message, then press <b class="gd-ui">Send the offer</b>, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/1550"><img src="/guides/img/admin-03-booking-review-desktop-353f3707.jpg" alt="" loading="lazy" decoding="async" width="1200" height="1550"><span class="gd-pin" style="left:5%;top:6.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:7.5%;top:45.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:74.2%;top:42.6%" aria-hidden="true">3</span><span class="gd-pin" style="left:76.7%;top:98.1%" aria-hidden="true">4</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Changed fields but not ready to send? Press <b class="gd-ui">Save without sending</b>. The panel &quot;The offer as the renter sees it&quot; shows the result.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Can&#39;t do it? Press <b class="gd-ui">Decline</b> and fill in Reason and any alternative.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Need an answer first? Press <b class="gd-ui">Ask the renter</b> to send a question.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:500/80"><img src="/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg" alt="" loading="lazy" decoding="async" width="500" height="80"><span class="gd-pin" style="left:41.2%;top:52.5%" aria-hidden="true">6</span><span class="gd-pin" style="left:18%;top:52.5%" aria-hidden="true">7</span></div></div></figure></div><p class="gd-p">Opening a request takes it for you: everyone else sees &quot;Being answered by&quot; your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press <b class="gd-ui">Take over</b> to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-without-a-request" data-gd-task><h2 class="gd-h2">Send an offer without a request</h2><p class="gd-p">Press <b class="gd-ui">Send an offer</b> at the top of Bookings, or <b class="gd-ui">Send an offer without a request</b> on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.</p><p class="gd-p">The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press <b class="gd-ui">See every line</b>). What most offers never need is under each step&#39;s <b class="gd-ui">More options</b>, which stays open while something in it is used.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Who is renting and when</b>: find the renter by name, phone or email, or press <b class="gd-ui">Not on file? Add a new customer</b> (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Which car</b>: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Where they pick up and return</b>: at our location, we deliver or collect (the address and distance), an airport or the owner&#39;s location. The fee each one makes shows under it, Automatic or Set by hand.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">How damage is covered</b>: the renter&#39;s own insurance, a credit card or the Protection Plan. More options: another Protection Plan price.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Extras</b>: add-ons, when the car has any.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">The price</b>: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and <b class="gd-ui">Fees</b>: press <b class="gd-ui">Change</b> to set one by hand, <b class="gd-ui">Reset to automatic</b> to undo it. Below: how it is paid (card online and a card hold unless you change it under More options).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Send it</b>: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner&#39;s view, who found the client (an Admin) and the internal note. Above the button, <b class="gd-ui">Ready to send</b> or <b class="gd-ui">Missing:</b> with what is left; press Send and each missing field says what it needs. Press <b class="gd-ui">Send the offer to</b> the renter, or <b class="gd-ui">Save without sending</b> to keep it as a request for later. <b class="gd-ui">The offer as the renter sees it</b> is under the price.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No &quot;request received&quot; email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-change-an-offer-that-is-out" data-gd-task><h2 class="gd-h2">Change an offer that is out</h2><p class="gd-p">The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open <b class="gd-ui">More actions</b> on the booking and press <b class="gd-ui">Edit the offer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Send the update</b>: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press <b class="gd-ui">Save without sending</b> and tell them yourself. After you save, the screen shows the offer as saved.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A confirmed booking is changed with <b class="gd-ui">Change the booking</b> (Propose a change, below).</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>No need to withdraw first. <b class="gd-ui">Withdraw the offer</b> is only for taking it back for good; <b class="gd-ui">Send again, later expiry</b> gives the renter more time, and <b class="gd-ui">Renter approved by phone</b> records a yes given on a call.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-edit-a-booking-that-has-started" data-gd-task><h2 class="gd-h2">Edit a booking that has started</h2><p class="gd-p">On a confirmed, on-trip or returned booking (an Admin: a closed one too), Overview, <b class="gd-ui">Edit the booking</b>, <b class="gd-ui">Edit</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking&#39;s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type why, if you like, and tick <b class="gd-ui">Email the renter what changed</b>, or leave it off for a silent correction. Press <b class="gd-ui">Save the changes</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What is open now shows at once: <b class="gd-ui">Email a pay link</b> or <b class="gd-ui">Text a pay link</b> for exactly that amount, <b class="gd-ui">Charge</b> the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking&#39;s history. A closed booking&#39;s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-restore-a-version-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Restore a version of a confirmed booking</h2><p class="gd-p">Once a confirmed booking has been changed, Overview shows <b class="gd-ui">Versions of this booking</b>: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the version to go back to (its dates, days, car, rental charge and total are listed) and press <b class="gd-ui">Restore this version</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Type why, tick <b class="gd-ui">Tell the renter what changed</b> if they should know, and press <b class="gd-ui">Restore version</b> with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-fees-a-forgotten-fee-and-the-balance" data-gd-task><h2 class="gd-h2">Fees, a forgotten fee and the balance</h2><p class="gd-p">On the booking&#39;s Money tab, Fees lists each fee. Press <b class="gd-ui">Change or add a fee</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Save the fees</b>. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The renter sees the balance on their booking with a Pay button, and pays by card on Stripe&#39;s form.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Changing the amount of a line on the Money tab changes the booking&#39;s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with <b class="gd-ui">Change the total</b>: the difference goes on the rental charge.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-renter-with-only-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A renter with only a debit or prepaid card</h2><p class="gd-p">A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the booking&#39;s Money tab, press <b class="gd-ui">Allow debit and prepaid cards for this booking</b> and type the reason. Who and when are kept, and the change is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The booking&#39;s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Require a credit card again</b> turns it off.</div></li></ol></div><p class="gd-p">The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, <b class="gd-ui">Card types accepted</b>, can open debit and prepaid cards to every booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-correct-a-renter-s-details" data-gd-task><h2 class="gd-h2">Correct a renter&#39;s details</h2><p class="gd-p">On the renter&#39;s page (People, Renters) or on any of their bookings, <b class="gd-ui">Edit renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick <b class="gd-ui">Email the renter a link to set a password</b> to send one there. Unsigned agreements and offers go to the new address.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the renter</b>. An email that another renter has is refused with their name; the same phone is a warning.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. <b class="gd-ui">Merge into this record</b> moves the other record&#39;s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-money-tab-rental-charges-and-security-deposit" data-gd-task><h2 class="gd-h2">The Money tab: Rental charges and Security deposit</h2><p class="gd-p">The booking&#39;s Money tab opens on a strip with the three numbers that matter: <b class="gd-ui">Rental due</b>, <b class="gd-ui">Deposit</b> (one word: Not collected, Held, Charged, Released or Partly kept) and <b class="gd-ui">Total paid</b>. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.</p><p class="gd-p"><b class="gd-ui">Rental charges</b>: each line of the price and the total, Paid, then Balance due.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The one main button, Collect (the amount) rental: choose how. <b class="gd-ui">The card on file</b> charges it now (Finance or an Admin); <b class="gd-ui">A payment link by text</b> or <b class="gd-ui">A payment link by email</b> sends the renter Stripe&#39;s secure form; <b class="gd-ui">On this device: hand it to the renter</b> opens it for the renter to type; <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer&#39;s part and money already received another way are left out). The renter gets a receipt; <b class="gd-ui">Print</b> prints one to hand over.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">A later charge</b> (before the return): on the card on file, by a link, on this device, or recorded. Choose the <b class="gd-ui">Reason</b> from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter&#39;s receipt shows the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Save a card</b> saves the renter&#39;s card without charging it. Card readers, the fees (<b class="gd-ui">Change or add a fee</b>), failed card payments (<b class="gd-ui">Paid another way</b>), payments received another way and <b class="gd-ui">Refund</b> sit in this panel too. The history lists rental payments only.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press <b class="gd-ui">Confirm the booking</b>).</div></li></ol></div><p class="gd-p"><b class="gd-ui">Security deposit</b>: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Not collected: the one main button, Collect (the amount) deposit. <b class="gd-ui">Hold on the card on file</b> places the hold now (Finance or an Admin); <b class="gd-ui">A deposit hold link by text</b> or <b class="gd-ui">A deposit hold link by email</b>, or <b class="gd-ui">A hold on this device: hand it to the renter</b>; <b class="gd-ui">Charge the card on file as the deposit</b> only when no hold can be placed; <b class="gd-ui">Cash or e-Transfer (record it)</b>. The rental balance is not touched.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says <b class="gd-ui">Deposit link texted</b> and when it was opened. No mobile number, or the text not sent: a task <b class="gd-ui">Deposit link not sent</b>. <b class="gd-ui">Settings</b>, then Site settings, Deposit link by text: on or off, and the hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Held, while the car is out: <b class="gd-ui">Release</b> (an Admin, with the reason), <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list, or <b class="gd-ui">Re-authorize the hold</b> on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert <b class="gd-ui">Deposit hold not re-authorized</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Hold expired</b>: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and <b class="gd-ui">Charge the card on file instead</b> opens the later charge with the amount and the reason filled in.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">After the return: <b class="gd-ui">Settle the deposit</b> (below).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Waive the deposit</b> (an Admin, before it is taken), <b class="gd-ui">Change the debit deposit</b>, and <b class="gd-ui">Allow debit and prepaid cards for this booking</b> sit in this panel. The history lists deposit payments only.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-settle-the-deposit" data-gd-task><h2 class="gd-h2">Settle the deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: <b class="gd-ui">Keep the whole deposit (damage)</b> turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. <b class="gd-ui">Bill damage</b> adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-booking" data-gd-task><h2 class="gd-h2">A booking</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Bookings</b>, then a booking number. Or type the number in the search box.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tabs: Overview, Money, Changes, History, and Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Overview shows the trip, the renter, what is still missing for the handover, and the price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open tasks for this booking, with the queue and the due time.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Top right: <b class="gd-ui">Email the renter</b> and <b class="gd-ui">More actions</b>, the menu with <b class="gd-ui">Edit the offer</b>, <b class="gd-ui">Stop blocking the calendar</b>, <b class="gd-ui">Cancel for the renter</b>, <b class="gd-ui">Cancel by CarmaCars</b> and the rest.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Under the booking number: <b class="gd-ui">Next step</b>, what happens next and who does it, with one button for that step (for example <b class="gd-ui">Send the offer</b>, <b class="gd-ui">Sign on this device</b> or <b class="gd-ui">Check in the car</b>); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/960"><img src="/guides/img/admin-04-booking-desktop-b56b668a.jpg" alt="" loading="lazy" decoding="async" width="1440" height="960"><span class="gd-pin" style="left:50%;top:46.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:85.4%;top:14.5%" aria-hidden="true">4</span><span class="gd-pin" style="left:22.9%;top:26.8%" aria-hidden="true">5</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">From the booking, with your phone or a tablet: the same checklist field staff use.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A confirmed booking shows <b class="gd-ui">Check in (pickup)</b> under Check-in, check-out and signing; a booking on rent shows <b class="gd-ui">Check out (return)</b>. Today lists the check-ins and check-outs due, each with <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press <b class="gd-ui">See the photo report</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Fleet, Sales and Customer service check cars out and in the same way from their own booking page.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-photo-report-late-returns-and-the-return-charges" data-gd-task><h2 class="gd-h2">The photo report, late returns and the return charges</h2><p class="gd-p">Under Check-in, check-out and signing, press <b class="gd-ui">Photo report</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see &quot;A late return is a choice&quot;). The fuel is a suggested line: the car&#39;s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not charging one? Press <b class="gd-ui">Waive</b> beside it and give the reason: it stays waived if the charges are worked out again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The time was wrong? Press <b class="gd-ui">Correct the check-out time</b> (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.</div></li></ol></div><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap <b class="gd-ui">I&#39;ve returned the car</b> link, and the renter&#39;s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows <b class="gd-ui">Returned, waiting for confirmation</b>, and Fleet gets an urgent To do: &quot;The renter says the car is back&quot;.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking. The card <b class="gd-ui">The renter says the car is back</b> shows what the renter gave, marked renter-provided, with their photos.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the car: the return place, the tracker, the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Confirm</b> to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter&#39;s photos join the check-out report.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Or press <b class="gd-ui">Deny</b> and say why. The renter gets your reason by email and text, and the overdue notices start again.</div></li></ol></div><p class="gd-p">Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.</p></section><section class="gd-task" id="requests-offers-and-bookings-signatures-on-the-spot-or-by-link" data-gd-task><h2 class="gd-h2">Signatures on the spot, or by link</h2><p class="gd-p">The renter or an additional driver signs the rental agreement on your device, or on their own phone.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">While a signature is missing, the booking shows <b class="gd-ui">Sign now on this device</b>, <b class="gd-ui">Email the signing link</b> and <b class="gd-ui">Text the signing link</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">No agreement made yet (the renter has not saved their details at home)? <b class="gd-ui">Sign now on this device</b> still shows: press <b class="gd-ui">Prepare the agreement to sign now</b> and it is made on the spot.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Sign now on this device</b>: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press <b class="gd-ui">Hand the device to</b> and their name.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">They read both agreements (CarmaCars&#39; and Blind Spot&#39;s), tick the statements and sign. Then <b class="gd-ui">Back to the staff view</b> for the next signer.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy&#39;s signature record page.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-rental-agreements-every-version-every-field" data-gd-task><h2 class="gd-h2">Rental agreements: every version, every field</h2><p class="gd-p">The booking&#39;s Rental agreements card: the current version of CarmaCars&#39; and Blind Spot&#39;s agreements, every earlier one, and what is still blank.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows &quot;Agreement v3 waiting for signature&quot;. A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check-in makes the &quot;as picked up&quot; copy (time out, km out, fuel out, the car&#39;s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Every version</b> lists each one with what changed and both PDFs. <b class="gd-ui">Resend the signing links</b>, or press the button with their first name beside it to have them sign on your phone or tablet.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The card lists what the agreements still print blank (a licence expiry, the insurer&#39;s policy number, the insured vehicle, a VIN). Type the values and press <b class="gd-ui">Save the missing fields</b>: the agreements follow.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press <b class="gd-ui">Override</b>; the reason is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Make the agreements again</b> checks both against the booking at once (they also follow every change by themselves).</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Edit the wording</b> (Admin only) changes CarmaCars&#39; agreement text for this booking: press <b class="gd-ui">Change</b> beside a clause, edit its text, say why and press <b class="gd-ui">Save the wording</b>; <b class="gd-ui">Add</b> writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot&#39;s form (the insurer&#39;s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and <b class="gd-ui">Every version</b> shows each clause before and after.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-signing-that-holds-up-in-a-dispute" data-gd-task><h2 class="gd-h2">Signing that holds up in a dispute</h2><p class="gd-p">Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner&#39;s link, the partner, investment and staff agreements.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press <b class="gd-ui">Verify by code (optional)</b>, and Program settings, E-signing, <b class="gd-ui">ask for a one-time code</b> makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">They say they read the documents, initial the key terms (each initials box is saved with <b class="gd-ui">Save initials</b>; <b class="gd-ui">Clear</b> takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement&#39;s three confirmations, Form C&#39;s acknowledgments, Schedule C, the staff agreement&#39;s confidentiality), two consents and the drawn signature. Form C&#39;s witness still types their name beside the owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at <span class="gd-url">carmacars.ca/verify</span>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Esign typed fallback.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-card-disputes-the-evidence-pack" data-gd-task><h2 class="gd-h2">Card disputes: the evidence pack</h2><p class="gd-p">Everything that proves the rental, in one PDF for Stripe.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">When a card payment is disputed, the evidence pack is built by itself from Stripe&#39;s notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks from Stripe. It is staged in Stripe as the dispute&#39;s evidence, and To do gets an urgent task.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider&#39;s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cover letter is written for the dispute&#39;s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Photos are made smaller to fit Stripe&#39;s 4.5 MB, never left out.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Open the booking: the Rental agreements card shows the pack. Press <b class="gd-ui">Download</b> to check it, then <b class="gd-ui">Submit to Stripe</b> before the evidence date. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Build the dispute evidence pack</b> makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds <b class="gd-ui">Dispute pack: e-Transfer or cash renter</b>, <b class="gd-ui">Pack for insurer billing</b> or <b class="gd-ui">Small claims court bundle</b> (not sent to Stripe: download it).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A dispute Stripe cannot send here (the account is closed): on the Rental agreements card open <b class="gd-ui">Dispute evidence pack</b>, choose the <b class="gd-ui">Evidence deadline</b> and press <b class="gd-ui">Prepare the pack</b>. The checklist shows what it holds: the renter&#39;s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Another person&#39;s ID (the renter&#39;s partner, a second driver): type <b class="gd-ui">Whose ID</b> (for example &quot;Partner: full name&quot;), choose the <b class="gd-ui">Photo of the ID</b> (JPEG or PNG) and press <b class="gd-ui">Add the ID</b>. It is kept with the booking and the pack is built again with it, beside the renter&#39;s licence and selfie.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t"><b class="gd-ui">Download the pack</b>, submit it in the Stripe Dashboard (Payments, Disputes) before the deadline, then press <b class="gd-ui">Mark submitted</b> on the card or on the To do. Only an Admin marks it.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-evidence-for-every-fee" data-gd-task><h2 class="gd-h2">Evidence for every fee</h2><p class="gd-p">Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Fee</th><th scope="col">Evidence</th></tr></thead><tbody><tr><td>Late return</td><td>The return time, the Tracker location at the return, the late notices sent</td></tr><tr><td>Kilometres, fuel</td><td>The readings at pickup and return, and the pickup and return photos</td></tr><tr><td>Toll</td><td>The 407 statement line, and the Tracker route</td></tr><tr><td>Ticket</td><td>The ticket notice PDF</td></tr><tr><td>Speeding</td><td>The Tracker speed readings and map</td></tr><tr><td>Smoking, cleaning</td><td>The guided photos (3 or more) and a written description</td></tr><tr><td>Damage</td><td>The close-ups at the return, compared with the pickup photos</td></tr><tr><td>Non-return, improper return, theft</td><td>The Tracker, the notices, the tow, impound, police or repossession receipts</td></tr><tr><td>Tires and roadside</td><td>The provider&#39;s invoice and photos</td></tr><tr><td>Add-ons, young driver, delivery</td><td>The booking record and the signed clause</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee whose evidence is missing shows <b class="gd-ui">Needs evidence: not charged yet</b> on the booking&#39;s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled &quot;Field:&quot;), Fleet or Finance with exactly what to capture.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Until it is complete the fee stays off the renter&#39;s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin may press <b class="gd-ui">Charge without evidence</b> with the reason; it is kept on the line, in the booking&#39;s history and in a dispute pack.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">On the Money tab, <b class="gd-ui">Add a return charge</b> (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars&#39; revenue, not the owner&#39;s:</p><ul class="gd-ul"><li>Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.</li><li>Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.</li><li>Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.</li><li>Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter&#39;s. &quot;Roadside assistance included&quot; on the site stays true: the line is included, the service costs are the renter&#39;s.</li></ul><p class="gd-p">A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-before-an-offer-is-accepted" data-gd-task><h2 class="gd-h2">The licence before an offer is accepted</h2><p class="gd-p">Front, back and a selfie, from the request on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Review the images as usual with <b class="gd-ui">Review documents</b>: the card Renter documents is on Review and offer too.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The switch is in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Booking requests and offers: Booking licence required (on), with the selfie (on).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-reader" data-gd-task><h2 class="gd-h2">The licence reader</h2><p class="gd-p">Every licence photo is read on upload: the back&#39;s barcode first, else the vision model (within the day&#39;s AI allowance).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The renter&#39;s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Review documents</b> shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver&#39;s Ontario licence. Staff still approve.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Driver&#39;s licence reader: <b class="gd-ui">Approve automatically when every check passes</b> (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Primary driver must hold an Ontario licence</b> (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs &quot;Primary driver: Ontario licence needed&quot; and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, <b class="gd-ui">Admin: undo or let it go</b>: undo puts the first main driver back; let it go needs a reason.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-renter-documents-licence-and-proof-of-coverage" data-gd-task><h2 class="gd-h2">Renter documents: licence and proof of coverage</h2><p class="gd-p">A renter&#39;s licence photos, selfie and proof of coverage (OPCF 27 or a credit card&#39;s rental coverage) are checked before the handover. You check them yourself; no task is needed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A booking with documents waiting is a line on To do: &quot;Check &#39;s documents for booking &quot;, marked Now when the pickup is within two days. Press <b class="gd-ui">Review documents</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The pop-up shows each driver&#39;s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What to check is written once at the top. One wrong? Open <b class="gd-ui">Reject this one</b> under it, type the reason the renter reads and press <b class="gd-ui">Reject</b>: they are asked for a new one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Then press <b class="gd-ui">Approve all</b>: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under <b class="gd-ui">Other documents</b>. Anything the system refuses is named with the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The same pop-up is on the booking: the card Renter documents (<b class="gd-ui">Review documents</b>) on Overview and on Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has <b class="gd-ui">View</b>: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads <b class="gd-ui">Removed on</b> and the date, with nothing to open. Owners never see these documents.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Each opening of a renter&#39;s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says &quot;checked in person&quot;. Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer&#39;s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Payments</b>, the <b class="gd-ui">By day</b> tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method and for each day; cards read as the card and its last four digits, never a code.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cash drawer: expected (cash in less cash given back) against the count Finance records with <b class="gd-ui">Record the count</b>; a difference shows over or short.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere with the policy maths. <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the row, then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> for the bookkeeper.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-propose-a-change-to-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Propose a change to a confirmed booking</h2><p class="gd-p">The renter gets an email and answers on their booking. The calendar moves only when they accept.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking&#39;s Changes tab. Under Propose a change, set the new pickup, return or car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the Reason, for the renter. They read it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Preview the price</b>, then <b class="gd-ui">Send to the renter</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065?tab=changes</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/520"><img src="/guides/img/admin-05-booking-changes-desktop-97008b21.jpg" alt="" loading="lazy" decoding="async" width="1200" height="520"><span class="gd-pin" style="left:17.5%;top:33.7%" aria-hidden="true">1</span><span class="gd-pin" style="left:9.2%;top:50%" aria-hidden="true">2</span><span class="gd-pin" style="left:38.3%;top:71.2%" aria-hidden="true">3</span><span class="gd-pin" style="left:12.9%;top:91.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-who-a-booking-is-credited-to" data-gd-task><h2 class="gd-h2">Who a booking is credited to</h2><p class="gd-p">Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To give it to someone else, press <b class="gd-ui">Reassign</b>, choose who (or Nobody), say whether they sourced the client and write the reason. The booking&#39;s history and the audit log keep it, and the deal stays in the same week and month.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Someone said they sourced a website request? The credit line shows the claim: press <b class="gd-ui">Credit them</b> or <b class="gd-ui">Not theirs</b>, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press <b class="gd-ui">Mark reviewed</b> once you have looked at it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request keeps the lead-time adjustment of the moment it came in (&quot;Short-notice pricing +10%&quot; or &quot;Booked ahead −5%&quot;), through the offer and the payment. To change it, open the booking&#39;s review screen, <b class="gd-ui">More options</b>, <b class="gd-ui">Lead-time pricing (%)</b>: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The rental never goes below the car&#39;s minimum daily rate or above its maximum (its price limits, set by the owner or on the car&#39;s Rates tab), whatever the discount, promo code or lead-time pricing: a line &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot; brings it back. Only an Admin allows a price outside them: <b class="gd-ui">More options</b>, <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b>, with the reason.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-review-requests" data-gd-task><h2 class="gd-h2">Review requests</h2><p class="gd-p">Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Message</th><th scope="col">When</th></tr></thead><tbody><tr><td>Mid-trip check</td><td>Rentals of 2 days or more, 24 hours after the pickup: &quot;How is the car? Reply or call if anything is off.&quot; No review ask.</td></tr><tr><td>Review request</td><td>1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google.</td></tr><tr><td>Reminder</td><td>24 hours after the request.</td></tr><tr><td>Final follow-up</td><td>7 days after the request. Nothing more after it.</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Ask for a review</b> sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press <b class="gd-ui">Send anyway</b> to send it now.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Mark reviewed</b> stops the messages when the renter tells you they already reviewed.</div></li></ol></div><p class="gd-p">The messages also stop by themselves when the renter presses &quot;I already left a review&quot;, leaves a review on the site, unsubscribes, or a Google review is matched to them. <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Reviews</b> has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees &quot;Something wasn&#39;t right? Tell us directly&quot;.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-what-the-owner-sees-and-owner-deductions" data-gd-task><h2 class="gd-h2">What the owner sees, and owner deductions</h2><p class="gd-p">Each booking on an owner&#39;s or partner&#39;s car shows the card What the owner sees at the top of its page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Hide from the owner</b> keeps the booking&#39;s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Show to the owner</b> shows it now. Approving the statement shows every hidden booking on it by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder&#39;s or the owner&#39;s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a rental and Send an offer have What the owner sees. It starts from Settings &gt; Program, Owners and fleet: Owners see a booking&#39;s revenue (right away by default).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On the Money tab, Owner deductions on this booking: <b class="gd-ui">Add a booking expense</b> (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Set the Revenue Share for this booking</b> applies within the car&#39;s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. <b class="gd-ui">Back to the car&#39;s terms</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Add a rental has the same under The car&#39;s owner.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The owner&#39;s statement carries each booking that counts toward the owner&#39;s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with &quot;Counts toward the owner&#39;s revenue&quot; off. The booking page says when a booking is not part of the owner&#39;s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-email-the-renter-or-the-adjuster" data-gd-task><h2 class="gd-h2">Email the renter or the adjuster</h2><p class="gd-p">Press <b class="gd-ui">Email the renter</b> at the top of a booking, or open its <b class="gd-ui">Messages &amp; history</b> section.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Write a <b class="gd-ui">Subject</b> and a <b class="gd-ui">Message</b>, or pick a <b class="gd-ui">Quick reply</b> to start from (Settings &gt; Quick replies keeps them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Email the renter</b>. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On a booking an insurer pays, choose <b class="gd-ui">From</b>: CarmaCars, or Blind Spot Car Rental (insurance). <b class="gd-ui">Email the adjuster</b> writes to the adjuster&#39;s email on the booking (Insurance claim), always from Blind Spot Car Rental.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Messages &amp; history</b> section is the booking&#39;s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Emails go out through the same daily limit as every email (the line under the form shows today&#39;s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from <b class="gd-ui">People</b> &gt; <b class="gd-ui">Renters</b>, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.</div></aside><h3 class="gd-h3">Record the pickup or the return now (details later)</h3><p class="gd-p">When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking&#39;s <b class="gd-ui">Check-in, check-out and signing</b> card has <b class="gd-ui">Record the pickup now (details later)</b> on a confirmed booking and <b class="gd-ui">Record the return now (details later)</b> while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task <b class="gd-ui">Add the photos and readings for CC-...</b>. A car overdue or due back today also has <b class="gd-ui">Returned</b>: on the To do list (Check-ins and check-outs today), on Bookings &gt; Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter&#39;s signature on the check-in report an Admin&#39;s reason too. Later, <b class="gd-ui">Add the check-in (or check-out) photos and readings</b> opens the usual checklist (photos, readings, your signature): the task closes when it is saved.</p><p class="gd-p">The Agreement card says <b class="gd-ui">Waiting for the renter&#39;s details</b> when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.</p><h3 class="gd-h3">Find a booking</h3><p class="gd-p"><b class="gd-ui">Bookings</b> has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter&#39;s or a driver&#39;s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.</p><h3 class="gd-h3">Record a card payment taken outside the site</h3><p class="gd-p">A card taken in the Stripe Dashboard, or on a card reader, is recorded on the booking&#39;s <b class="gd-ui">Money</b> tab with <b class="gd-ui">Record card payment</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose what it paid: <b class="gd-ui">Rental and fees</b>, <b class="gd-ui">Rental</b>, <b class="gd-ui">Fees</b>, <b class="gd-ui">Later charges</b> or <b class="gd-ui">Deposit hold</b>, and where it was taken.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Last 4 digits</b> and the amount. A Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard) is optional for a payment: press <b class="gd-ui">Look up</b> and the amount and last 4 digits are checked against Stripe.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record it</b>. A payment confirms a booking waiting for payment, as any payment does.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A deposit hold needs its Stripe payment id, so it can be captured or released from <b class="gd-ui">Settle the deposit</b>. It is recorded as held, with the usual release reminders. A hold on a reader lapses after 2 days, one made online after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.</div></aside><h3 class="gd-h3">Link a payment taken outside the platform</h3><p class="gd-p">A charge or a card deposit taken in the Stripe Dashboard or through a Stripe payment link is linked to its booking by an Admin, on the booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Link a payment taken outside the platform</b>, in the rental panel or the deposit panel.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Paste the Stripe payment id (pi_... or ch_..., from the payment in the Stripe Dashboard). <b class="gd-ui">Look up</b> shows what Stripe says: the amount, paid or a hold, and the card.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Link as a rental payment</b> or <b class="gd-ui">Link as the deposit</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured. <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Unlinked Stripe</b> lists, every night, the Stripe payments of the last 60 days that no booking knows, with a best guess of the booking.</div></aside><h3 class="gd-h3">Charge or hold the deposit on the card reader</h3><p class="gd-p">With the S700 paired (Settings &gt; Card reader), the <b class="gd-ui">Money</b> tab has <b class="gd-ui">Charge on reader</b> (everything open, the rental, the fees or a later charge) and <b class="gd-ui">Hold deposit on reader</b>. Press <b class="gd-ui">Send to the reader</b>: the amount shows on the reader and the renter taps, inserts or swipes the card. The screen updates by itself; <b class="gd-ui">Cancel</b> stops the reader and nothing is charged. A deposit hold is captured or released from Settle the deposit like any hold.</p><h3 class="gd-h3">Credit card coverage: the same card</h3><p class="gd-p">When the renter&#39;s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; on the reader it is refused before the money is taken; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box <b class="gd-ui">This is the same card</b>. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press <b class="gd-ui">Allow another card</b> and give the reason (an Admin).</p></section><section class="gd-task" id="requests-offers-and-bookings-booked-as-soon-as-the-renter-accepts-release-28" data-gd-task><h2 class="gd-h2">Booked as soon as the renter accepts (release 28)</h2><p class="gd-p">A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car&#39;s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: <b class="gd-ui">Booked, payment due</b> and <b class="gd-ui">Pickup not recorded</b>. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.</p><ul class="gd-ul"><li><b class="gd-ui">Booked, payment due</b> To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.</li><li>Record the pickup To do: a pickup time that passed with nothing recorded, as before.</li></ul><p class="gd-p">When you send an offer, <b class="gd-ui">The offer as the renter sees it</b> sits right under <b class="gd-ui">Send the offer</b>: check it before you press it.</p></section><section class="gd-task" id="requests-offers-and-bookings-changes-after-signing-an-amended-agreement-no-new-signature" data-gd-task><h2 class="gd-h2">Changes after signing: an amended agreement, no new signature</h2><p class="gd-p">The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked <b class="gd-ui">Amended</b> with the date, carrying the renter&#39;s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).</p></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen</h2><p class="gd-p">On the booking page, <b class="gd-ui">Check in (pickup)</b> and <b class="gd-ui">Check out (return)</b> are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) tick themselves as photos are tagged. Nothing is required but the time; the renter&#39;s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.</p></section><section class="gd-task" id="requests-offers-and-bookings-type-into-the-blind-spot-agreement" data-gd-task><h2 class="gd-h2">Type into the Blind Spot agreement</h2><p class="gd-p">On the <b class="gd-ui">Rental agreements</b> card, <b class="gd-ui">Type into the Blind Spot agreement</b> shows each box as the form prints it. Change a value and <b class="gd-ui">Save the corrections</b>: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. <b class="gd-ui">Preview the filled form</b> opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&amp;LDW and PAP/PEC. A box you typed shows the <b class="gd-ui">Original</b> the form printed, and <b class="gd-ui">Edit log</b> lists every change with who made it and when. Typed charges do not change the totals: change the booking&#39;s fees to change what is billed.</p></section><section class="gd-task" id="requests-offers-and-bookings-reopen-an-expired-offer-release-28" data-gd-task><h2 class="gd-h2">Reopen an expired offer (release 28)</h2><p class="gd-p">An expired offer reopens in one click: <b class="gd-ui">Reopen offer</b> on the booking or on the <b class="gd-ui">Expired</b> filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press <b class="gd-ui">Ask to reopen this offer</b>: you get the To do &quot;Renter wants expired offer reopened&quot; and an alert, as for a new request.</p><p class="gd-p">An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say <b class="gd-ui">Pickup time has passed: update it</b> and do not send until you move the pickup.</p></section><section class="gd-task" id="requests-offers-and-bookings-one-booking-page-six-sections-release-31" data-gd-task><h2 class="gd-h2">One booking page, six sections (release 31)</h2><p class="gd-p">A booking has six sections: <b class="gd-ui">Overview</b> (the next step; the review and offer while it is being arranged), <b class="gd-ui">Money</b>, <b class="gd-ui">Drivers &amp; documents</b> (with the agreement), <b class="gd-ui">Car &amp; handovers</b> (the check-in and check-out, the photo report, signing on this device, what the owner sees), <b class="gd-ui">Messages &amp; history</b> (with the review request) and <b class="gd-ui">Claims &amp; extras</b> (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.</p><p class="gd-p">Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have <b class="gd-ui">Claims &amp; extras</b>; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.</p><p class="gd-p">Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. <b class="gd-ui">Clear</b> removes every filter; the last one you used comes back next time on this device.</p></section><section class="gd-task" id="requests-offers-and-bookings-charge-the-renter-after-the-return" data-gd-task><h2 class="gd-h2">Charge the renter after the return</h2><p class="gd-p">Once the car is back, the Money tab has one action for everything owed after the trip: <b class="gd-ui">Charge the renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Charge the renter</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the <b class="gd-ui">Reason</b> from the list and add a note if it helps (Other needs its note). Enter the <b class="gd-ui">Amount</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Charge $...</b>. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Release</b> stays its own button. The renter&#39;s receipt shows the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-deposit-charged-to-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A deposit charged to a debit or prepaid card</h2><p class="gd-p">When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the <b class="gd-ui">Card processing fee for a debit deposit</b> (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab&#39;s history and the receipt show it; the deposit refund returns the deposit only.</p></section><section class="gd-task" id="requests-offers-and-bookings-what-the-renter-sees-still-to-do" data-gd-task><h2 class="gd-h2">What the renter sees still to do</h2><p class="gd-p">While a booking waits to be signed and paid, the Next step quotes the renter&#39;s own Sign and pay card, for example: The renter sees: &quot;Two steps left: sign the rental agreement, then pay $...&quot;. Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.</p></section><section class="gd-task" id="requests-offers-and-bookings-override-a-pickup-or-a-return-that-must-go-ahead-release-33" data-gd-task><h2 class="gd-h2">Override a pickup or a return that must go ahead (release 33)</h2><p class="gd-p">Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show <b class="gd-ui">What stops the pickup now</b> (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement&#39;s claim details, the tracker; at a return, an odometer lower than at pickup.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Override and record the pickup</b> (or the return).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking&#39;s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.</div></li></ol></div><p class="gd-p">When staff (Fleet, customer service, Sales, field staff) need it, they press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press <b class="gd-ui">Approve</b> (one tap) and it is recorded with the time they entered, or <b class="gd-ui">Decline</b> with a note. The request also shows on the booking page, with Approve and Decline.</p></section><section class="gd-task" id="requests-offers-and-bookings-record-a-past-trip-release-33" data-gd-task><h2 class="gd-h2">Record a past trip (release 33)</h2><p class="gd-p">A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press <b class="gd-ui">Record a past trip</b>. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in <b class="gd-ui">Returned</b>, the late return charges follow the actual return time, and the deposit can be settled. The car&#39;s status today is left as it is, and the renter is not sent a &quot;your rental started&quot; email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-it-now-an-offer-that-is-a-booking-at-once-release-33" data-gd-task><h2 class="gd-h2">Book it now: an offer that is a booking at once (release 33)</h2><p class="gd-p">When you send an offer (answering a request, or <b class="gd-ui">Send an offer</b> without one), tick <b class="gd-ui">Book it now (no renter approval)</b> above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the <b class="gd-ui">Sign and pay</b> page to sign and pay (the &quot;approve your offer&quot; email is not sent). To have them sign and pay with you, open the booking: <b class="gd-ui">Sign now on this device</b>, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: <b class="gd-ui">Approve</b> in one tap books it the same way. The booking&#39;s history says who booked it and that the renter did not approve it.</p><p class="gd-p">Already sent the offer? Tell Claude or the assistant: &quot;Book the offer of CC-10482 now, the renter agreed by phone&quot;. Claude&#39;s connector has the tool <b class="gd-ui">Book an offer now</b>, and <b class="gd-ui">Send an offer</b> and <b class="gd-ui">Make an offer</b> take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-request-replaced-by-a-newer-one" data-gd-task><h2 class="gd-h2">A request replaced by a newer one</h2><p class="gd-p">When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: <b class="gd-ui">Replaced by #CC-10483</b> on the old one and <b class="gd-ui">Replaces #CC-10482</b> on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-protection-release-41" data-gd-task><h2 class="gd-h2">Change protection (release 41)</h2><p class="gd-p">How damage to the car is covered is one control on the booking page: the <b class="gd-ui">Protection</b> card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Change protection</b>. A small window lists the three options: <b class="gd-ui">Own insurance (OPCF 27)</b>, <b class="gd-ui">Credit card coverage</b> and <b class="gd-ui">Protection Plan</b>, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The rule is the same as on the renter&#39;s page: credit card coverage needs the renter&#39;s card picked from the coverage list, a card that covers this car, and the renter&#39;s confirmation that they pay with it; OPCF 27 needs the renter&#39;s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the reason (required; the renter reads it) and press <b class="gd-ui">Change protection</b>.</div></li></ol></div><p class="gd-p">What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.</p><p class="gd-p">A renter&#39;s request to leave the Protection Plan shows on the same card with their proof (<b class="gd-ui">Open the proof</b>). Customer service or an Admin presses <b class="gd-ui">Approve</b> (the change is made and the coverage confirmed) or <b class="gd-ui">Decline</b> with a note the renter reads. The task &quot;The renter asks to leave the Protection Plan&quot; opens the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-before-pickup" data-gd-task><h2 class="gd-h2">Change the car before pickup</h2><p class="gd-p">On a request, an offer or a confirmed booking that is not picked up yet, press <b class="gd-ui">Change the car</b> at the top of the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Say why the car changes, then press <b class="gd-ui">Change the car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price comes from the new car&#39;s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer is sent again with the new car: that offer is the renter&#39;s one email.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On a confirmed booking, more to pay is left open: the renter sees <b class="gd-ui">Pay the balance</b> on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, <b class="gd-ui">Booking updated</b>, with the new car and the money.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The booking&#39;s history and the audit log keep who changed it, from which car, to which car and why.</div></li></ol></div><p class="gd-p">Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use <b class="gd-ui">Swap vehicle</b> instead.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-accident-card-of-a-booking" data-gd-task><h2 class="gd-h2">The accident card of a booking</h2><p class="gd-p">Every booking from confirmation to the return shows its <b class="gd-ui">Accident card</b>: the steps after an accident and the coverage this booking uses.</p><ul class="gd-ul"><li>OPCF 27: the renter&#39;s own insurer and policy number, from the proof they uploaded.</li><li>Credit card coverage: the card and its coverage provider, from their proof.</li><li>Protection Plan: the provider, the policy number and the claims phone from Settings &gt; Program (Tolls and damage), with the renter&#39;s plan reference.</li></ul><p class="gd-p">Press <b class="gd-ui">Print the card</b> for the printable card. The renter has the same card on their booking. It never shows the fleet policy.</p></section><section class="gd-task" id="requests-offers-and-bookings-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Bookings</b> shows a banner when trips have ended and are not closed; <b class="gd-ui">Close ended trips</b> lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tick one or several, then <b class="gd-ui">Mark them</b>: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the deposit: <b class="gd-ui">Deduct the balance owed</b>, <b class="gd-ui">Deduct the late fee</b>, or <b class="gd-ui">Release in full</b>. A card hold that has expired is marked settled at once (released by expiry: no money moves).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">If no deposit was taken, an Admin fills <b class="gd-ui">Admin: deposit not taken, waive it because</b> (the same field is in Record a past trip).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Nothing is released by itself: the decision waits under <b class="gd-ui">Deposit decisions waiting for an Admin</b>, and an Admin presses <b class="gd-ui">Release</b> (or <b class="gd-ui">Release now (tolls window)</b>).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges-2" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">A late return is charged per started extra day at the booking&#39;s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking&#39;s <b class="gd-ui">Money</b> tab, each renter line not on a statement yet has <b class="gd-ui">Change amount</b> (lower) and <b class="gd-ui">Waive</b>, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="requests-offers-and-bookings-switching-a-booking-to-the-protection-plan-release-43" data-gd-task><h2 class="gd-h2">Switching a booking to the Protection Plan (release 43)</h2><p class="gd-p"><b class="gd-ui">Change protection</b> &gt; <b class="gd-ui">Protection Plan</b> uses the car&#39;s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-protection-plan-priced-from-rentalcover-release-35" data-gd-task><h2 class="gd-h2">The Protection Plan priced from RentalCover (release 35)</h2><p class="gd-p">The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b> changes it). The request form asks for the quote once the renter&#39;s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.</p><p class="gd-p">RentalCover covers up to $50,000 an incident, so the plan is offered only for a car worth less. The value used: your override under <b class="gd-ui">Value for the Protection Plan</b> on the car&#39;s page when set, else the car&#39;s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (<b class="gd-ui">Refresh the AI estimate</b> asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.</p></section><section class="gd-task" id="requests-offers-and-bookings-extensions-at-the-all-in-price-a-day-release-35" data-gd-task><h2 class="gd-h2">Extensions at the all-in price a day (release 35)</h2><p class="gd-p">An extension costs what the renter already pays, averaged per day: the booking&#39;s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Where</th><th scope="col">What happens</th></tr></thead><tbody><tr><td>The renter&#39;s <b class="gd-ui">Extend</b> page</td><td>Each option shows the total and the price a day before paying</td></tr><tr><td><b class="gd-ui">Edit</b> on a confirmed or on-trip booking, made longer</td><td>The booking&#39;s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference</td></tr><tr><td>The next period of a long rental</td><td>Keeps the rate of the booked period (the rental a day, per-trip fees scaled)</td></tr><tr><td>An insurer-billed booking</td><td>Priced as before</td></tr></tbody></table></div><p class="gd-p">The extension is one line on the booking, &quot;Extension: 3 days at $104.19/day (all-in)&quot;, HST included. Its HST is the booking&#39;s own share of HST, so invoices and the books never add HST on top. Type a rental charge in <b class="gd-ui">Edit</b> to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-fixed-amount-per-payment-release-35" data-gd-task><h2 class="gd-h2">A fixed amount per payment (release 35)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, an Admin can set <b class="gd-ui">Fixed amount per payment</b> in <b class="gd-ui">Change the plan</b>. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).</p></section><section class="gd-task" id="requests-offers-and-bookings-a-payment-plan-s-first-payment-confirms-the-booking-release-" data-gd-task><h2 class="gd-h2">A payment plan&#39;s first payment confirms the booking (release 48)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-of-a-booking-partly-paid-release-48" data-gd-task><h2 class="gd-h2">Change the car of a booking partly paid (release 48)</h2><p class="gd-p">A booking waiting for payment that already has a payment can be changed with <b class="gd-ui">Edit</b> on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking&#39;s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Claude&#39;s connector does the same with <span class="gd-url">change_booking</span>, and lets a main driver keep a licence from outside Ontario on one booking with <span class="gd-url">licence_let_go</span> (your <b class="gd-ui">Let it go</b>, with the reason). Both show a preview first.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-request-as-sent-and-every-offer-release-35" data-gd-task><h2 class="gd-h2">The request as sent and every offer (release 35)</h2><p class="gd-p">On a request or a booking, <b class="gd-ui">Original request, as the renter sent it</b> shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. <b class="gd-ui">Offer history</b> lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To go back to an old version, press <b class="gd-ui">Revert to this offer</b> on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the price, then send it in step 3. Nothing changes until you send.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Coverage</b> line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-in-three-steps-release-35" data-gd-task><h2 class="gd-h2">Send an offer in three steps (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Car and dates</b>: the renter, the dates, the car and where they pick it up and return it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Price</b>: filled in from the rate sheet with the checkout&#39;s fees and discounts. Change it only if you agreed another price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Review and send</b>: what changed, the message and how the link goes.</div></li></ol></div><p class="gd-p">Rarely used options (billing an insurer, how it is paid, the calendar) are under <b class="gd-ui">More options</b>. Send waits while the price is being worked out again after a date change, and one tap sends once.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-instantly-or-request-to-book-release-50" data-gd-task><h2 class="gd-h2">Book instantly or Request to book (release 50)</h2><p class="gd-p">Renters choose on the car page and in the booking form. <b class="gd-ui">Request to book</b> lands in your requests as always. <b class="gd-ui">Book instantly</b> (Gold Rewards renters only) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip <b class="gd-ui">Asked to book instantly</b> and the reason on hover: answer it first, with a pay link or an offer.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-owner-s-own-trip-instant-bookings-and-book-it-now-releas" data-gd-task><h2 class="gd-h2">The owner&#39;s own trip, instant bookings and Book it now (release 35)</h2><ul class="gd-ul"><li><b class="gd-ui">Owner&#39;s own trip ($0)</b>: the owner booked their own car. There is nothing to price or send; get the car ready.</li><li><b class="gd-ui">Instant (repeat renter)</b>: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. An Admin can take a renter&#39;s instant booking away with <b class="gd-ui">Take instant booking away</b>, on the booking page or on the renter&#39;s page.</li><li><b class="gd-ui">Any car, any time</b> (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter&#39;s confirmed booking for it. The task closes when the request is answered.</li><li><b class="gd-ui">Book it now</b> pressed by staff waits for an Admin&#39;s one-tap approval.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-secondary-contact-and-rideshare-documents-release-35" data-gd-task><h2 class="gd-h2">Secondary contact and rideshare documents (release 35)</h2><p class="gd-p">The booking shows the renter&#39;s <b class="gd-ui">Secondary contact</b> when they gave one: call them when the renter cannot be reached. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes <b class="gd-ui">rideshare documents</b> (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.</p></section><section class="gd-task" id="requests-offers-and-bookings-offers-coverage-delivery-and-fuel-releases-35-and-36" data-gd-task><h2 class="gd-h2">Offers, coverage, delivery and fuel (releases 35 and 36)</h2><ul class="gd-ul"><li>Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter&#39;s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.</li><li>Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.</li><li>Card coverage is checked against the car: the card, the car&#39;s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.</li><li>Delivery is priced by distance from the company&#39;s address (1940 Eglinton Ave E, Scarborough): a base, the kilometres included and a rate per km, all in Program settings; a car&#39;s own fee stays as an override.</li><li>The fuel line at the return is suggested from the car&#39;s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.</li><li>Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.</li><li>Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.</li><li>Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.</li><li>A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside><p class="gd-p">On <b class="gd-ui">Close ended trips</b>, marking a trip returned late and choosing <b class="gd-ui">Deduct the late fee</b> is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or <b class="gd-ui">Deposit not taken: let the car go owing it</b> before the full check-in). The booking goes on rent and shows <b class="gd-ui">Deposit pending $X</b> beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do <b class="gd-ui">Deposit still owed</b> and an urgent alert, both opening the booking&#39;s Money tab. Taken, waived or the car back: it ends by itself. Program settings, <b class="gd-ui">A car out with the deposit owed: try the saved card each morning, then send the deposit link</b>, turns the morning tries off. From Claude&#39;s connector: record_handover with <span class="gd-url">deposit_pending: true</span> and <span class="gd-url">deposit_pending_reason</span>, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-long-term-rentals-paid-weekly" data-gd-task><h2 class="gd-h2">Long-term rentals paid weekly</h2><p class="gd-p">For a renter who keeps the car week after week and pays each week:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking (confirmed, or the car already out). On the Overview or Money tab, the <b class="gd-ui">Long-term, paid weekly</b> card: press <b class="gd-ui">Turn on</b>. If the car has another booking or a block after the return, the card names it: move that first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each week, when the renter pays cash or e-Transfer, use <b class="gd-ui">Record a payment</b> for the rental as usual: the amount is the next week&#39;s price, and the return moves 7 days.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">48 hours before the return (Program settings, <b class="gd-ui">Long-term weekly rentals: hours before the return</b>), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">When the renter gives notice, press <b class="gd-ui">End rental on</b> and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Turn off</b> makes it a normal booking again: the car shows free after the current return.</div></li></ol></div><p class="gd-p">Claude&#39;s connector does the same: <span class="gd-url">change_booking</span> with <span class="gd-url">changes.rolling_weekly</span> true or false, and <span class="gd-url">changes.rolling_end_on</span> for the last day; <span class="gd-url">record_payment</span> records the week.</p></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Documents</b> &gt; <b class="gd-ui">Approve</b> names what it approves (&quot;Approve the proof of coverage&quot;, &quot;Approve all 3: licence front, licence back and selfie&quot;). A booking with one driver reads <b class="gd-ui">No additional drivers</b> in the checklist, and <b class="gd-ui">Licence and selfie verified</b> ticks as soon as Documents shows every image approved.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t">Every tip, who got what and CarmaCars&#39; share: <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Tips</b>.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-possible-wrong-person-at-pickup" data-gd-task><h2 class="gd-h2">Possible wrong person at pickup</h2><p class="gd-p">At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A mismatch raises an urgent To do, <b class="gd-ui">Possible wrong person at pickup</b>, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Open <b class="gd-ui">Review the licence</b> on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press <b class="gd-ui">View</b> on each to compare them side by side.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On a rental covered by the renter&#39;s credit card, a card that is not in the renter&#39;s own name is also raised as <b class="gd-ui">Coverage problem at pickup</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses <b class="gd-ui">Renter sent an e-Transfer</b> on the booking&#39;s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, <b class="gd-ui">Confirm received</b> records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and <b class="gd-ui">Not received</b> sends it back to the rep with the reason. <b class="gd-ui">See the screenshot</b> opens the booking&#39;s Money tab. The connector&#39;s etransfer_check does the same, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-sample-car-requests-and-renter-notes-release-50" data-gd-task><h2 class="gd-h2">Sample-car requests and renter notes (release 50)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A request for a sample car (an example car on the site, not a real one) is in <b class="gd-ui">Requests and offers</b> with the other requests, marked <b class="gd-ui">Sample car: not a real car</b>, with up to three real cars free for the dates, the same class first. Press a car or <b class="gd-ui">Send an offer</b> to offer it with the renter&#39;s dates; <b class="gd-ui">Open the enquiry</b> opens the lead, where an outcome takes it off the queue.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renters add notes to an open request from their account. The latest shows on the request&#39;s row; every note is on the booking under The request as sent, as <b class="gd-ui">Notes added</b>. You get an alert for each one.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Who referred you?</b> on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking&#39;s history says who the renter named.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Give to</b> on an extension and <b class="gd-ui">Reassign</b> list every salesperson, field staff with Sales included.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use <b class="gd-ui">Give to</b> to give one to a salesperson.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-no-card-processor-confirm-pay-later-or-a-car-already-out" data-gd-task><h2 class="gd-h2">No card processor: confirm pay later, or a car already out</h2><p class="gd-p">While card payments are off (Settings: <b class="gd-ui">Card payments</b>), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (<b class="gd-ui">Invoices: how to pay CarmaCars</b>), and no card button.</p><ul class="gd-ul"><li><b class="gd-ui">Confirm, pay later</b> (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.</li><li><b class="gd-ui">Car already out: record the pickup</b> (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter&#39;s incident card works at once.</li><li>Set the coverage as usual on the booking (<b class="gd-ui">Protection</b>): with <b class="gd-ui">Own insurance (OPCF 27)</b> the renter is asked to upload the policy and the OPCF 27.</li><li>A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet&#39;s To do asks to record the handover and the return, or a no-show.</li></ul></section>');
select app.guide_release_section('admin', 'insurance-replacements-rates-and-billing', 'chapter', 'partners-company-cars-and-rentals-added-by-hand', 'Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer''s invoice follows it, and each insurer''s page shows what it was billed, paid and still owes.

## The rate sheet

Open **Bookings** > **Insurance** (the **Rates** tab).

1. One row for each insurer, one column for each car class (the list in Settings > Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.
2. Press **Set** (or **Change**) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press **Save the rate**.
3. A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. **End** stops a rate from a date.
4. Add an insurer, or change its billing contact and email, in Settings > Insurers.

> Good to know: A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car''s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.

## The rate on a rental

- Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.
- A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet''s rate again.
- The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.
- An insurer with no rate for the car: type the rate the adjuster authorized, as before.
- The booking''s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet''s, the caps, the days covered, what the insurer pays and its invoices.

## Charges to the insurer

VLF (vehicle licence fee), LDW, T&LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.

1. Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer''s details, **Charges to the insurer** has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.
2. A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer''s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.
3. A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. **Change the charges** (or **Add a charge**), type the rates, and press **Save the charges**. Each change is in the booking''s history and the changes to the fees.
4. Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.

> Good to know: They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot''s, VLF in box 43, LDW in 45, T&LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.

## Insurance replacements: one list

**Bookings** > **Insurance** > **Replacements** lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.

## Add one in a minute

1. Press **Add an insurance replacement**. Only the renter''s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.
2. To fill it from an email, paste the adjuster''s email or the claim notice in **Paste text** and press **Read it**. Check what was found, then press **Use these**.
3. The car: a car of the fleet, or **Not in the fleet (type it)** with its year, make, model and plate. A car typed in never shows in the fleet, on the calendars or to an owner.
4. **Off the calendar and owner notices** is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (**Take off the calendar**, **Put on the calendar**).
5. Press **Add the rental**. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with **Restore it**.

## Invoices, estimates and versions

- On the rental''s page every field of the invoice can be changed: each line with its days and rate, the fees (**Add the winter tire fee**), the HST, the notes, the dates, who it is billed to and the email it goes to. **Start from the booking''s figures** fills the lines from the booking again (after an extension or a new end of rental).
- **Send as an estimate** sends a version that bills nothing. **Send the invoice** sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. **Record as sent (no email)** keeps a version sent another way.
- **Extend** moves the return when the insurer authorizes more days; the renter''s card is never charged, and the invoice''s next version takes the new figures.
- Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.

## Getting paid

- **Record a payment**: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.
- **Approved amount**: what the adjuster approved. **Negotiating** records what the adjuster disputes.
- **Write off the rest** writes off what is left unpaid, with the reason.
- Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.

> Tip: The connector (Claude) does all of it with the same checks: `list_insurer_rentals`, `get_insurer_rental`, `insurer_rental_create`, `insurer_rental_update`, `insurer_rental_extend`, `insurer_invoice_edit`, `insurer_invoice_send` and `insurer_money`, each change previewed, then confirmed. The key''s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.

## Billing history

**Bookings** > **Insurance**, then the insurer''s name.

1. The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).
2. Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.
3. Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.
4. Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).
5. Choose Picked up from and to and press **Show** for a period. **Download CSV** saves the bookings of the period for a spreadsheet.

## Emails as Blind Spot Car Rental

Insurance emails go from **Blind Spot Car Rental <blindspotcarrental@carmacars.ca>** and replies come back to that address: the insurer invoice, **Email the adjuster**, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.

> Good to know: The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.

### VLF (vehicle licensing fee)
A default VLF a day can be set in **Settings** (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.

### Adjusters
Each insurer has its adjusters, and an invoice goes to the booking''s adjuster (else the insurer''s billing email, which is now optional).

1. On a booking, in **Insurance claim and adjuster**, press **Edit**. Choose the insurer, or **Not listed: add it** and type its name.
2. Choose a saved **Adjuster** of that insurer, or **Add the adjuster** and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.
3. On **Add a rental**, **Saved adjuster** fills the adjuster''s fields; a new one typed is saved the same way (matched by email, else by name).
4. On **Insurers**, open an insurer: Adjusters lists them (**Add an adjuster**, **Change**).

### What was billed
**Insurers** shows **Billed by insurer and class**: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST and the insurer''s total. Open an insurer for **Charged by class**, **Billing by car** and **Billing by adjuster**, and each booking with its car, adjuster and charges.


## Winter tire fee on a rental

Open the booking. The **Winter tire fee** card sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.', 'Insurance replacements: rates and billing', 'The rate sheet by insurer and car class, the rate on a rental, the invoices and the billing history.',
  'Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer''s invoice follows it, and each insurer''s page shows what it was billed, paid and still owes.

## The rate sheet

Open **Bookings** > **Insurance** (the **Rates** tab).

1. One row for each insurer, one column for each car class (the list in Settings > Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.
2. Press **Set** (or **Change**) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press **Save the rate**.
3. A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. **End** stops a rate from a date.
4. Add an insurer, or change its billing contact and email, in Settings > Insurers.

> Good to know: A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car''s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.

## The rate on a rental

- Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.
- A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet''s rate again.
- The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.
- An insurer with no rate for the car: type the rate the adjuster authorized, as before.
- The booking''s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet''s, the caps, the days covered, what the insurer pays and its invoices.

## Charges to the insurer

VLF (vehicle licence fee), LDW, T&LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.

1. Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer''s details, **Charges to the insurer** has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.
2. A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer''s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.
3. A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. **Change the charges** (or **Add a charge**), type the rates, and press **Save the charges**. Each change is in the booking''s history and the changes to the fees.
4. Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.

> Good to know: They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot''s, VLF in box 43, LDW in 45, T&LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.

## Insurance replacements: one list

**Bookings** > **Insurance** > **Replacements** lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.

## Add one in a minute

1. Press **Add an insurance replacement**. Only the renter''s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.
2. To fill it from an email, paste the adjuster''s email or the claim notice in **Paste text** and press **Read it**. Check what was found, then press **Use these**.
3. The car: a car of the fleet, or **Not in the fleet (type it)** with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.
4. What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.
5. The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.
6. **Off the calendar and owner notices** is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (**Take off the calendar**, **Put on the calendar**).
7. Press **Add the rental**. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with **Restore it**.

## Invoices, estimates and versions

- On the rental''s page every field of the invoice can be changed: each line with its days and rate, the fees (**Add the winter tire fee**), the HST, the notes, the dates, who it is billed to and the email it goes to. **Start from the booking''s figures** fills the lines from the booking again (after an extension or a new end of rental).
- **Send as an estimate** sends a version that bills nothing. **Send the invoice** sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. **Record as sent (no email)** keeps a version sent another way.
- **Extend** moves the return when the insurer authorizes more days, also to a date that has already passed; the renter''s card is never charged, and the invoice''s next version takes the new figures.
- **View PDF (latest)** shows the invoice with the latest changes, sent or not. **Agreement and invoice (one PDF)** downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version''s own PDF stays under **Versions sent**.
- When the booking''s days, rate or fees change after the invoice was made, the invoice says **This invoice differs from the booking**: press **Use the booking''s figures**, check the lines, then send.
- Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.

## Getting paid

- **Set the status** on the claim card: **Email sent**, **Payment issued** or **Still negotiating**, with an optional note. The list shows it under the stage, with the day it was set.
- **Record a payment**: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.
- **Approved amount**: what the adjuster approved. **Negotiating** records what the adjuster disputes.
- **Write off the rest** writes off what is left unpaid, with the reason.
- **Undo the write-off** (shown on a written-off invoice) makes it owed again, sent or part paid, with the reason in the history.
- When the booking''s charges change (an Admin edits the total, a fee is added or removed), the invoice''s next version is made from the booking by itself, unless someone edited it by hand. Send it as the new version; the agreement follows the booking too.
- **Send by fax** beside each version in Versions sent: type the insurer''s fax number. Without a paid fax account, a free fax site (FaxZero) opens from there: copy the number, the sender (Blind Spot Car Rental) and the cover text into it, download the PDF to attach, send it, then press **Mark faxed** so it is written in the history. With a fax account set up, **Send the fax** sends it for you and the history follows its status.
- Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.

> Tip: The connector (Claude) does all of it with the same checks: `list_insurer_rentals`, `get_insurer_rental`, `insurer_rental_create`, `insurer_rental_update`, `insurer_rental_extend`, `insurer_invoice_edit`, `insurer_invoice_send` and `insurer_money`, each change previewed, then confirmed. The key''s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.

## Billing history

**Bookings** > **Insurance**, then the insurer''s name.

1. The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).
2. Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.
3. Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.
4. Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).
5. Choose Picked up from and to and press **Show** for a period. **Download CSV** saves the bookings of the period for a spreadsheet.

## Emails as Blind Spot Car Rental

Insurance emails go from **Blind Spot Car Rental <blindspotcarrental@carmacars.ca>** and replies come back to that address: the insurer invoice, **Email the adjuster**, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.

> Good to know: The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.

### VLF (vehicle licensing fee)
A default VLF a day can be set in **Settings** (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.

### Adjusters
Each insurer has its adjusters, and an invoice goes to the booking''s adjuster (else the insurer''s billing email, which is now optional).

1. On a booking, in **Insurance claim and adjuster**, press **Edit**. Choose the insurer, or **Not listed: add it** and type its name.
2. Choose a saved **Adjuster** of that insurer, or **Add the adjuster** and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.
3. On **Add a rental**, **Saved adjuster** fills the adjuster''s fields; a new one typed is saved the same way (matched by email, else by name).
4. On **Insurers**, open an insurer: Adjusters lists them (**Add an adjuster**, **Change**).

### What was billed
**Insurers** shows **Billed by insurer and class**: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer''s total, billed and paid. **By insurer: rates charged and paid** shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for **Charged by class**, **Billing by car** and **Billing by adjuster** (each with what was paid), and each booking with its car, adjuster and charges.


## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer&#39;s invoice follows it, and each insurer&#39;s page shows what it was billed, paid and still owes.</p><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-sheet" data-gd-task><h2 class="gd-h2">The rate sheet</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> (the <b class="gd-ui">Rates</b> tab).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">One row for each insurer, one column for each car class (the list in Settings &gt; Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Set</b> (or <b class="gd-ui">Change</b>) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press <b class="gd-ui">Save the rate</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. <b class="gd-ui">End</b> stops a rate from a date.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add an insurer, or change its billing contact and email, in Settings &gt; Insurers.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car&#39;s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-on-a-rental" data-gd-task><h2 class="gd-h2">The rate on a rental</h2><ul class="gd-ul"><li>Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.</li><li>A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet&#39;s rate again.</li><li>The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.</li><li>An insurer with no rate for the car: type the rate the adjuster authorized, as before.</li><li>The booking&#39;s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet&#39;s, the caps, the days covered, what the insurer pays and its invoices.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-charges-to-the-insurer" data-gd-task><h2 class="gd-h2">Charges to the insurer</h2><p class="gd-p">VLF (vehicle licence fee), LDW, T&amp;LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer&#39;s details, <b class="gd-ui">Charges to the insurer</b> has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer&#39;s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. <b class="gd-ui">Change the charges</b> (or <b class="gd-ui">Add a charge</b>), type the rates, and press <b class="gd-ui">Save the charges</b>. Each change is in the booking&#39;s history and the changes to the fees.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot&#39;s, VLF in box 43, LDW in 45, T&amp;LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-insurance-replacements-one-list" data-gd-task><h2 class="gd-h2">Insurance replacements: one list</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> &gt; <b class="gd-ui">Replacements</b> lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-add-one-in-a-minute" data-gd-task><h2 class="gd-h2">Add one in a minute</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add an insurance replacement</b>. Only the renter&#39;s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To fill it from an email, paste the adjuster&#39;s email or the claim notice in <b class="gd-ui">Paste text</b> and press <b class="gd-ui">Read it</b>. Check what was found, then press <b class="gd-ui">Use these</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The car: a car of the fleet, or <b class="gd-ui">Not in the fleet (type it)</b> with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Off the calendar and owner notices</b> is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (<b class="gd-ui">Take off the calendar</b>, <b class="gd-ui">Put on the calendar</b>).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Press <b class="gd-ui">Add the rental</b>. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with <b class="gd-ui">Restore it</b>.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-invoices-estimates-and-versions" data-gd-task><h2 class="gd-h2">Invoices, estimates and versions</h2><ul class="gd-ul"><li>On the rental&#39;s page every field of the invoice can be changed: each line with its days and rate, the fees (<b class="gd-ui">Add the winter tire fee</b>), the HST, the notes, the dates, who it is billed to and the email it goes to. <b class="gd-ui">Start from the booking&#39;s figures</b> fills the lines from the booking again (after an extension or a new end of rental).</li><li><b class="gd-ui">Send as an estimate</b> sends a version that bills nothing. <b class="gd-ui">Send the invoice</b> sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. <b class="gd-ui">Record as sent (no email)</b> keeps a version sent another way.</li><li><b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date that has already passed; the renter&#39;s card is never charged, and the invoice&#39;s next version takes the new figures.</li><li><b class="gd-ui">View PDF (latest)</b> shows the invoice with the latest changes, sent or not. <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version&#39;s own PDF stays under <b class="gd-ui">Versions sent</b>.</li><li>When the booking&#39;s days, rate or fees change after the invoice was made, the invoice says <b class="gd-ui">This invoice differs from the booking</b>: press <b class="gd-ui">Use the booking&#39;s figures</b>, check the lines, then send.</li><li>Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-getting-paid" data-gd-task><h2 class="gd-h2">Getting paid</h2><ul class="gd-ul"><li><b class="gd-ui">Set the status</b> on the claim card: <b class="gd-ui">Email sent</b>, <b class="gd-ui">Payment issued</b> or <b class="gd-ui">Still negotiating</b>, with an optional note. The list shows it under the stage, with the day it was set.</li><li><b class="gd-ui">Record a payment</b>: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.</li><li><b class="gd-ui">Approved amount</b>: what the adjuster approved. <b class="gd-ui">Negotiating</b> records what the adjuster disputes.</li><li><b class="gd-ui">Write off the rest</b> writes off what is left unpaid, with the reason.</li><li><b class="gd-ui">Undo the write-off</b> (shown on a written-off invoice) makes it owed again, sent or part paid, with the reason in the history.</li><li>When the booking&#39;s charges change (an Admin edits the total, a fee is added or removed), the invoice&#39;s next version is made from the booking by itself, unless someone edited it by hand. Send it as the new version; the agreement follows the booking too.</li><li><b class="gd-ui">Send by fax</b> beside each version in Versions sent: type the insurer&#39;s fax number. Without a paid fax account, a free fax site (FaxZero) opens from there: copy the number, the sender (Blind Spot Car Rental) and the cover text into it, download the PDF to attach, send it, then press <b class="gd-ui">Mark faxed</b> so it is written in the history. With a fax account set up, <b class="gd-ui">Send the fax</b> sends it for you and the history follows its status.</li><li>Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.</li></ul><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The connector (Claude) does all of it with the same checks: <span class="gd-url">list_insurer_rentals</span>, <span class="gd-url">get_insurer_rental</span>, <span class="gd-url">insurer_rental_create</span>, <span class="gd-url">insurer_rental_update</span>, <span class="gd-url">insurer_rental_extend</span>, <span class="gd-url">insurer_invoice_edit</span>, <span class="gd-url">insurer_invoice_send</span> and <span class="gd-url">insurer_money</span>, each change previewed, then confirmed. The key&#39;s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-billing-history" data-gd-task><h2 class="gd-h2">Billing history</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b>, then the insurer&#39;s name.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Choose Picked up from and to and press <b class="gd-ui">Show</b> for a period. <b class="gd-ui">Download CSV</b> saves the bookings of the period for a spreadsheet.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-emails-as-blind-spot-car-rental" data-gd-task><h2 class="gd-h2">Emails as Blind Spot Car Rental</h2><p class="gd-p">Insurance emails go from <b class="gd-ui">Blind Spot Car Rental &lt;blindspotcarrental@carmacars.ca&gt;</b> and replies come back to that address: the insurer invoice, <b class="gd-ui">Email the adjuster</b>, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.</div></aside><h3 class="gd-h3">VLF (vehicle licensing fee)</h3><p class="gd-p">A default VLF a day can be set in <b class="gd-ui">Settings</b> (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.</p><h3 class="gd-h3">Adjusters</h3><p class="gd-p">Each insurer has its adjusters, and an invoice goes to the booking&#39;s adjuster (else the insurer&#39;s billing email, which is now optional).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking, in <b class="gd-ui">Insurance claim and adjuster</b>, press <b class="gd-ui">Edit</b>. Choose the insurer, or <b class="gd-ui">Not listed: add it</b> and type its name.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a saved <b class="gd-ui">Adjuster</b> of that insurer, or <b class="gd-ui">Add the adjuster</b> and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On <b class="gd-ui">Add a rental</b>, <b class="gd-ui">Saved adjuster</b> fills the adjuster&#39;s fields; a new one typed is saved the same way (matched by email, else by name).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On <b class="gd-ui">Insurers</b>, open an insurer: Adjusters lists them (<b class="gd-ui">Add an adjuster</b>, <b class="gd-ui">Change</b>).</div></li></ol></div><h3 class="gd-h3">What was billed</h3><p class="gd-p"><b class="gd-ui">Insurers</b> shows <b class="gd-ui">Billed by insurer and class</b>: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer&#39;s total, billed and paid. <b class="gd-ui">By insurer: rates charged and paid</b> shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for <b class="gd-ui">Charged by class</b>, <b class="gd-ui">Billing by car</b> and <b class="gd-ui">Billing by adjuster</b> (each with what was paid), and each booking with its car, adjuster and charges.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
select app.guide_release_section('va', 'finance', 'chapter', 'chauffeur-requests', 'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits**, **Reconciliation** and **Unlinked Stripe** (the Stripe payments of the last 60 days that no booking knows, checked every night, with a best guess of the booking: an Admin links one from the booking''s Money tab; put one aside with the reason when it is not a booking''s payment). **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix, and **Dispute** marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site and the card reader
On a booking''s **Money** tab: **Record card payment** records a card taken in the Stripe Dashboard or on a reader (the last 4 digits always; a Stripe payment id, pi_..., checks it, and a deposit hold needs it). **Charge on reader** and **Hold deposit on reader** send the amount to the S700; the renter taps the card and the screen updates by itself. On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Stripe and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. **Highway tolls**: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import, Stripe''s balance (available and pending) and its payouts on the way, and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in to a Stripe payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded.
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Maintenance and expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking. The **Winter tire fee** card sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make, model, plate) and stays off the calendar and owner notices.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days.
3. **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.', 'Finance', 'Payments, deposits and refunds, tolls and tickets, reconciliation, the Finance dashboard and Turo trips.',
  'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits**, **Reconciliation** and **Unlinked Stripe** (the Stripe payments of the last 60 days that no booking knows, checked every night, with a best guess of the booking: an Admin links one from the booking''s Money tab; put one aside with the reason when it is not a booking''s payment). **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix, and **Dispute** marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site and the card reader
On a booking''s **Money** tab: **Record card payment** records a card taken in the Stripe Dashboard or on a reader (the last 4 digits always; a Stripe payment id, pi_..., checks it, and a deposit hold needs it). **Charge on reader** and **Hold deposit on reader** send the amount to the S700; the renter taps the card and the screen updates by itself. On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Stripe and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. **Highway tolls**: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import, Stripe''s balance (available and pending) and its payouts on the way, and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in to a Stripe payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded.
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Maintenance and expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days, also to a date already passed. **View PDF (latest)** shows the latest changes; **Agreement and invoice (one PDF)** downloads the Blind Spot agreement and the invoice as one file. **This invoice differs from the booking** means the booking changed: press **Use the booking''s figures**.
3. **Set the status** on the claim (Email sent, Payment issued, Still negotiating, with a note): the list shows it. **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. <b class="gd-ui">Money</b> opens with a row of tabs on top, as in Admin: <b class="gd-ui">To handle</b> (payments, deposits, refunds), <b class="gd-ui">By day</b> (with Today, 7 days, 30 days and 90 days), <b class="gd-ui">All payments</b>, <b class="gd-ui">Refunds</b>, <b class="gd-ui">Deposits</b>, <b class="gd-ui">Reconciliation</b> and <b class="gd-ui">Unlinked Stripe</b> (the Stripe payments of the last 60 days that no booking knows, checked every night, with a best guess of the booking: an Admin links one from the booking&#39;s Money tab; put one aside with the reason when it is not a booking&#39;s payment). <b class="gd-ui">Owner money</b> lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.</p><section class="gd-task" id="finance-your-queue" data-gd-task><h2 class="gd-h2">Your queue</h2><p class="gd-p">Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.</p><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/940"><img src="/guides/img/va-finance-01-queue-desktop-2f37513d.jpg" alt="The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below." loading="lazy" decoding="async" width="1230" height="940"><span class="gd-pin" style="left:20.3%;top:24.3%" aria-hidden="true">1</span></div></div><figcaption>The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.</figcaption></figure></div></section><section class="gd-task" id="finance-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">By day</b> tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">At the end of the day count the drawer and press <b class="gd-ui">Record the count</b>. The difference shows &quot;balanced&quot;, or &quot;over&quot; or &quot;short&quot; with the amount.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the same row; above your limit it says an Admin approves. Approved: <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.</div></li></ol></div></section><section class="gd-task" id="finance-payments-deposits-refunds" data-gd-task><h2 class="gd-h2">Payments, deposits, refunds</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">To handle</b> tab.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Failed payments: each with the purpose, amount and the bank&#39;s reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Deposits to take before pickup, and deposits due back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Refunds in progress. Press <b class="gd-ui">Request the refund</b> and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Owner invoices that failed, and owner statements to prepare.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/money</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/865"><img src="/guides/img/va-finance-02-money-desktop-486a8fbc.jpg" alt="" loading="lazy" decoding="async" width="1230" height="865"><span class="gd-pin" style="left:10.6%;top:60.3%" aria-hidden="true">1</span><span class="gd-pin" style="left:72.4%;top:21.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:73.2%;top:33.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:11%;top:45.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="finance-a-payment-received-another-way" data-gd-task><h2 class="gd-h2">A payment received another way</h2><p class="gd-p">An owner or renter paid by e-Transfer, cheque, cash or bank transfer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Owner invoice: on <b class="gd-ui">Payments, deposits, refunds</b>, find it under Owner invoices owing and press <b class="gd-ui">Record payment</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renter: beside the failed payment, press <b class="gd-ui">Paid another way</b>. Or open the booking&#39;s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> and how it was paid, then record it. Each panel collects its own part only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the proof if you have it (a screenshot or a photo of the cheque), then press <b class="gd-ui">Record payment</b>.</div></li></ol></div><p class="gd-p">The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.</p><p class="gd-p">Each month&#39;s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.</p><p class="gd-p">A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking&#39;s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking&#39;s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.</p></section><section class="gd-task" id="finance-cards-holds-and-deposits-given-back" data-gd-task><h2 class="gd-h2">Cards, holds and deposits given back</h2><p class="gd-p">On the booking&#39;s Money tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After the return, <b class="gd-ui">Charge the renter</b>: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press <b class="gd-ui">Charge $...</b>. Before the return, Rental charges, <b class="gd-ui">A later charge</b>, with the same reason list on the renter&#39;s receipt. A deposit that cannot be held: Security deposit, <b class="gd-ui">Charge the card on file as the deposit</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A deposit hold, in the Security deposit panel: <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list (the rest is released), or <b class="gd-ui">Release</b>. <b class="gd-ui">Hold expired</b>: nothing can be kept from it; press <b class="gd-ui">Charge the card on file instead</b> (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div></section><section class="gd-task" id="finance-settle-a-deposit" data-gd-task><h2 class="gd-h2">Settle a deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: an Admin keeps the whole deposit (<b class="gd-ui">Keep the whole deposit (damage)</b>) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Stripe at once: the charges are collected and what is not owed is refunded or the hold released. A step Stripe refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="finance-read-a-toll-notice" data-gd-task><h2 class="gd-h2">Read a toll notice</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Tolls and tickets</b> and press <b class="gd-ui">Read a notice</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Read it</b>. Then check each line beside the notice and fix what was read wrong.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Checked against the notice</b> on each line (<b class="gd-ui">Leave out</b> to skip one), then <b class="gd-ui">Save as checked</b> and <b class="gd-ui">Confirm and import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls/read</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/580"><img src="/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg" alt="" loading="lazy" decoding="async" width="1230" height="580"><span class="gd-pin" style="left:19.5%;top:44.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.1%;top:64.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:4.1%;top:89.7%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>In the work queue, <b class="gd-ui">Match again</b> retries the match after a fix, and <b class="gd-ui">Dispute</b> marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg" alt="The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match." loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:23.6%;top:12.2%" aria-hidden="true">1</span></div></div><figcaption>The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match.</figcaption></figure></div></section><section class="gd-task" id="finance-reconciliation-and-turo-trips" data-gd-task><h2 class="gd-h2">Reconciliation and Turo trips</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Money</b>, the <b class="gd-ui">Reconciliation</b> tab: press <b class="gd-ui">Record a processor payout</b>, then <b class="gd-ui">Match</b> it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Turo trips</b>: press <b class="gd-ui">Add a trip</b> for one trip, or paste CSV rows and press <b class="gd-ui">Import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/turo</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg" alt="" loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:95.1%;top:14.8%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="finance-deposits-to-release" data-gd-task><h2 class="gd-h2">Deposits to release</h2><p class="gd-p">A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: &quot;Release the deposit for&quot; the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the task: it opens the booking&#39;s <b class="gd-ui">Money</b> tab.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The task closes by itself once nothing is left to give back.</div></li></ol></div><h3 class="gd-h3">Card payments outside the site and the card reader</h3><p class="gd-p">On a booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Record card payment</b> records a card taken in the Stripe Dashboard or on a reader (the last 4 digits always; a Stripe payment id, pi_..., checks it, and a deposit hold needs it). <b class="gd-ui">Charge on reader</b> and <b class="gd-ui">Hold deposit on reader</b> send the amount to the S700; the renter taps the card and the screen updates by itself. On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.</p></section><section class="gd-task" id="finance-deposit-holds-and-partner-invoices-release-28" data-gd-task><h2 class="gd-h2">Deposit holds and partner invoices (release 28)</h2><p class="gd-p">Deposits stay as holds with Stripe and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert <b class="gd-ui">Deposit hold not re-authorized</b>. A <b class="gd-ui">The deposit hold expires soon</b> To do opens the booking: <b class="gd-ui">Re-authorize the hold</b> places a new hold on the saved card and releases the old one; or <b class="gd-ui">Keep part (damage/fees)</b> for only what is owed. A deposit not taken yet: in the Security deposit panel, <b class="gd-ui">Hold on the card on file</b>. Under <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Partner invoices</b> you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.</p></section><section class="gd-task" id="finance-kickbacks-and-repairs" data-gd-task><h2 class="gd-h2">Kickbacks and repairs</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Kickbacks and repairs</b>: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under <b class="gd-ui">Partner invoices</b> and press <b class="gd-ui">Choose the car</b>. Add a repair cost with <b class="gd-ui">Add a repair cost</b>; Fleet adds them on the car&#39;s page too.</p><h3 class="gd-h3">A debit deposit&#39;s card fee</h3><p class="gd-p">A deposit charged (not held) on a debit or prepaid card carries the non-refundable <b class="gd-ui">Card processing fee for a debit deposit</b>, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.</p></section><section class="gd-task" id="finance-partners-the-timesheet-and-ended-trips" data-gd-task><h2 class="gd-h2">Partners, the timesheet and ended trips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Rental partners</b> and <b class="gd-ui">Referral partners</b> tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Hours</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Close ended trips</b>: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.</div></li></ol></div></section><section class="gd-task" id="finance-deposit-review-double-check-tolls-and-tickets-then-bill-or-r" data-gd-task><h2 class="gd-h2">Deposit review: double-check, tolls and tickets, then bill or release</h2><p class="gd-p">Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Deposit reviews</b> and open the booking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Double-check</b> on each item: read Fleet&#39;s finding and the photos, then <b class="gd-ui">OK</b> or <b class="gd-ui">Issue</b> with the amount to bill. Someone else double-checks an item you signed for Fleet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Highway tolls</b>: open the toll operator&#39;s site from the review, search the plate for the rental dates, then double-check the item.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Tickets</b>: open each place in the list (its official lookup link), search the plate, and press <b class="gd-ui">None found</b> or <b class="gd-ui">A ticket</b>. A ticket is logged in <b class="gd-ui">Tolls and tickets</b> with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Then open <b class="gd-ui">Money</b> on the booking: bill what is owed with the charge after the return, or release the deposit.</div></li></ol></div><h3 class="gd-h3">The sweep, Monday, Wednesday and Friday</h3><p class="gd-p">On each sweep day a To do <b class="gd-ui">Deposit check sweep</b> lists every plate returned since the last sweep and every booking still inside the toll and ticket window. <b class="gd-ui">Deposit reviews</b> &gt; <b class="gd-ui">This sweep</b> shows them by plate with every link, so you check them in one go. The days are in Program settings.</p><h3 class="gd-h3">Countdowns</h3><p class="gd-p"><b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Countdowns</b> (and the top of <b class="gd-ui">To handle</b>, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.</p><h3 class="gd-h3">Do sales too</h3><p class="gd-p">Under <b class="gd-ui">My numbers</b> &gt; <b class="gd-ui">Do sales too</b>, press <b class="gd-ui">I want to do sales too</b>: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.</p></section><section class="gd-task" id="finance-the-fuel-line-on-the-deposit-review-release-35" data-gd-task><h2 class="gd-h2">The fuel line on the deposit review (release 35)</h2><p class="gd-p">The fuel item shows <b class="gd-ui">Suggested</b> with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking&#39;s Money. A pump receipt still wins: enter it when the car was filled up.</p></section><section class="gd-task" id="finance-statements-and-payroll-release-35" data-gd-task><h2 class="gd-h2">Statements and payroll (release 35)</h2><ul class="gd-ul"><li>Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.</li><li>Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.</li><li>Field spending (release 50): each expense says whose money paid. You get an alert for each one. <b class="gd-ui">Approve</b>, or <b class="gd-ui">Decline</b> with the reason (the person sees it). Own money is then owed to the person: <b class="gd-ui">Reimbursements owed</b> on Payroll and Field spending lists it per person; press <b class="gd-ui">Mark paid back</b> once it is paid with their pay.</li><li>Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.</li></ul></section><section class="gd-task" id="finance-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="finance-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="finance-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li></ol></div></section><section class="gd-task" id="finance-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (<b class="gd-ui">Attach evidence</b>).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the evidence of a held fee arrives after the Check-out statement, you get <b class="gd-ui">Evidence attached: bill the fee that was waiting</b>: bill it from the Money tab.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Only an Admin charges a fee without its evidence, with the reason.</div></li></ol></div></section><section class="gd-task" id="finance-finance-dashboard-and-the-bank-release-49" data-gd-task><h2 class="gd-h2">Finance dashboard and the bank (release 49)</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Finance</b> is the money of the business on one page, read only: each figure opens the page where it is worked.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cash position</b>: the bank balance from the latest RBC import, Stripe&#39;s balance (available and pending) and its payouts on the way, and <b class="gd-ui">Free cash</b>: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week&#39;s download.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Money in</b> and <b class="gd-ui">Money out</b> for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Held for others</b>: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">HST</b> for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Renter balances overdue</b> (past the statement&#39;s 7 days) and <b class="gd-ui">Insurer invoices unpaid</b> by age (0 to 30, 31 to 60, 61 to 90, over 90 days).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Twelve months</b>: money in, money out and net by month, beside the monthly statement&#39;s net where one is built.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Bank lines</b> is the reconciliation:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In RBC online banking open the account, <b class="gd-ui">Download transactions</b>, CSV or OFX (OFX also has the balance), and drop the file on <b class="gd-ui">Import from RBC online banking</b>. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A line that fits exactly one record matches by itself: money in to a Stripe payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">No match</b>: <b class="gd-ui">Match</b> shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. <b class="gd-ui">Set aside</b> a bank fee or a transfer between CarmaCars accounts, saying what it is. <b class="gd-ui">Undo</b> takes a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.</div></li></ol></div></section><section class="gd-task" id="finance-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, <b class="gd-ui">Check e-Transfer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the To do: the booking opens on its <b class="gd-ui">Money</b> tab. The card shows the amount, what it covers, the sender, who reported it and <b class="gd-ui">Open the screenshot</b>, and says what <b class="gd-ui">Confirm received</b> will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In the bank: type the <b class="gd-ui">Bank reference (optional)</b>, then <b class="gd-ui">Confirm received</b>. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment&#39;s proof.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not there: <b class="gd-ui">Not received</b>, say why, <b class="gd-ui">Send back to the rep</b>. Nothing is recorded; the rep is told.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">You never check an e-Transfer you reported yourself.</div></li></ol></div><p class="gd-p">The bank&#39;s e-Transfer emails and the Interac texts to our phone line make the same <b class="gd-ui">Check e-Transfer</b> by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter&#39;s open e-Transfer request of that amount. Its card says it came from the bank email (with &quot;sender checked&quot; when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.</p></section><section class="gd-task" id="finance-match-e-transfer" data-gd-task><h2 class="gd-h2">Match e-Transfer</h2><p class="gd-p">An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the booking (the sender&#39;s name, the amount, the date), then press <b class="gd-ui">Match to a booking</b> and type its number. It becomes a <b class="gd-ui">Check e-Transfer</b> on that booking: confirm it there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Not for a booking (a refund from a supplier, the owner moving money): <b class="gd-ui">Not a booking payment</b>, say what it is. Nothing is recorded.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A <b class="gd-ui">Check e-Transfer</b> you send back with <b class="gd-ui">Not received</b> comes back here to match again, so no e-Transfer is left without a To do.</div></li></ol></div></section><section class="gd-task" id="finance-407-etr-statements" data-gd-task><h2 class="gd-h2">407 ETR statements</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line&#39;s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental&#39;s start or end, a person confirms who had it; nothing is charged by itself there.</div></li></ol></div></section><section class="gd-task" id="finance-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Maintenance and expenses</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick <b class="gd-ui">I paid with my own money</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="finance-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="finance-insurance-replacements" data-gd-task><h2 class="gd-h2">Insurance replacements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Insurance replacements</b> (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Add an insurance replacement</b>: the renter&#39;s name, the insurer and claim, and the dates are enough. <b class="gd-ui">Paste text</b> reads an adjuster&#39;s email for you to check (<b class="gd-ui">Use these</b>). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the rental, change any field of the invoice, then <b class="gd-ui">Send as an estimate</b> or <b class="gd-ui">Send the invoice</b>, as often as needed: each send is a version with its PDF and what changed. <b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date already passed. <b class="gd-ui">View PDF (latest)</b> shows the latest changes; <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot agreement and the invoice as one file. <b class="gd-ui">This invoice differs from the booking</b> means the booking changed: press <b class="gd-ui">Use the booking&#39;s figures</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Set the status</b> on the claim (Email sent, Payment issued, Still negotiating, with a note): the list shows it. <b class="gd-ui">Record a payment</b> (cheque, e-Transfer, direct deposit; part payments too), <b class="gd-ui">Approved amount</b>, <b class="gd-ui">Negotiating</b> and <b class="gd-ui">Write off the rest</b> with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.</div></li></ol></div></section><section class="gd-task" id="finance-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
-- GUIDES REQ600 END

-- ================================================================ 7. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['insurer_rental_create', 'insurer_rental_update', 'insurer_rental_update_pre5560', 'insurer_rentals_json',
                    'insurer_rentals_json_pre5560', 'insurer_rental_json', 'insurer_rental_json_pre5560', 'pdf_facts_pre5560'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
