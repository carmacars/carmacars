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
2. After **Invite**, press **Fill in their agreement and send it to sign** to go straight to their agreement with its values filled from the staff profile and the defaults of their function.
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
  '<p class="gd-p">Let people in, help them back in when they are locked out, and see exactly what they see. Every step is recorded in the audit log.</p><section class="gd-task" id="people-and-access-portals-and-sign-in" data-gd-task><h2 class="gd-h2">Portals and sign-in</h2><p class="gd-p">Open <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Portals and view as</b>. Every portal has a card.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each card links to <b class="gd-ui">Its sign-in page</b>, the address to send that person.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a person in the list on the card.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Open as this person</b> to see that portal as they see it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The site&#39;s own test accounts (verify- addresses and Resend&#39;s test inboxes) are marked &quot;Test account&quot; in People who can sign in. They sign in like anyone, but no real work is ever given to them (see Data health).</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/820"><img src="/guides/img/admin-27-portals-desktop-0361bf61.jpg" alt="" loading="lazy" decoding="async" width="1440" height="820"><span class="gd-pin" style="left:65.9%;top:30.2%" aria-hidden="true">1</span><span class="gd-pin" style="left:58.1%;top:39.4%" aria-hidden="true">2</span><span class="gd-pin" style="left:51.6%;top:45.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-invite-a-person" data-gd-task><h2 class="gd-h2">Invite a person</h2><p class="gd-p">Invitations work for staff, field staff, owners and investors. The person gets our invitation email and chooses a password.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under Invite a person, choose the Role: Staff (assistant), Field staff, Owner on file or Investor on file. Admin is not offered: only rent@carmacars.ca can be an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Fill in the Name and Email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">For staff, pick the Main function, and tick Also covers for any other function they help with. For field staff, pick the Field function.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Invite</b>. The link in the email works for 24 hours.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/360"><img src="/guides/img/admin-27-portals-desktop-c10725cb.jpg" alt="" loading="lazy" decoding="async" width="1230" height="360"><span class="gd-pin" style="left:18.8%;top:40.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:50%;top:40.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:18.8%;top:66.7%" aria-hidden="true">3</span><span class="gd-pin" style="left:9.8%;top:87.8%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Someone who already signs in gets the new role at once, with no email. Owners and investors must be on file first: People &gt; Owners and People &gt; Partners and investors &gt; Investors also have a one-click invite for a record without a sign-in.</div></aside></section><section class="gd-task" id="people-and-access-add-an-investor" data-gd-task><h2 class="gd-h2">Add an investor</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">People</b> &gt; <b class="gd-ui">Partners and investors</b> &gt; <b class="gd-ui">Investors</b> and press <b class="gd-ui">Add an investor</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Fill in the Legal name and the Type: Individual, or Corporation with the Person who signs for the corporation. Then the Email, the Phone and the Address (start typing and choose it).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Optional: the Amount committed, and the Yearly return offered (the investor offer&#39;s, 30% unless you change it; the investment agreement sets the one that applies).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Invite now is ticked: press <b class="gd-ui">Add and invite</b>. The record is added and the investor gets the invitation to choose a password for the investor portal. Untick it to add the record only, and invite later from the list.</div></li></ol></div></section><section class="gd-task" id="people-and-access-send-a-password-link" data-gd-task><h2 class="gd-h2">Send a password link</h2><p class="gd-p">For anyone who forgot their password or let their invitation expire.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under People who can sign in, search by name or email.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On their row, press <b class="gd-ui">Send password link</b>. They get &quot;Reset your CarmaCars password&quot;, valid for 24 hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">View as (...)</b> on the same row opens their portal, read only.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/portals</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/440"><img src="/guides/img/admin-27-portals-desktop-ee9b3e94.jpg" alt="" loading="lazy" decoding="async" width="1230" height="440"><span class="gd-pin" style="left:74.8%;top:6.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:68.2%;top:28.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:84.1%;top:28.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-view-as-see-what-someone-sees" data-gd-task><h2 class="gd-h2">View as: see what someone sees</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A red banner says &quot;Viewing as Name (email), read only.&quot; on every page.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Click around their portal. Nothing can be changed: every save is refused.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Exit</b> to come back. A view also ends by itself after 30 minutes.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/owner</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/620"><img src="/guides/img/admin-28-view-as-desktop-f858e38c.jpg" alt="" loading="lazy" decoding="async" width="1440" height="620"><span class="gd-pin" style="left:48.6%;top:4.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.4%;top:4.5%" aria-hidden="true">3</span></div></div></figure></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Can&#39;t change anything in Admin? You may still be viewing as someone. Look for the red banner and press Exit.</div></aside></section><section class="gd-task" id="people-and-access-the-audit-log" data-gd-task><h2 class="gd-h2">The audit log</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Logs</b>, the <b class="gd-ui">Changes</b> tab, shows who changed what, and when.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Changes lists every change with the person, the action, the table and the record. Data access lists lookups of private data.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every View as is recorded (view_as_start), with the person viewed.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Search by table, record id or value.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/audit</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/560"><img src="/guides/img/admin-29-audit-desktop-b7504100.jpg" alt="" loading="lazy" decoding="async" width="1440" height="560"><span class="gd-pin" style="left:22.6%;top:31.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:39%;top:46.4%" aria-hidden="true">2</span><span class="gd-pin" style="left:89.6%;top:20.7%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-staff-and-roles" data-gd-task><h2 class="gd-h2">Staff and roles</h2><p class="gd-p"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Team</b> opens Staff and roles.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Invite staff here too: Role, Name, Email, Main function and Also covers, then <b class="gd-ui">Invite</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">After <b class="gd-ui">Invite</b>, press <b class="gd-ui">Fill in their agreement and send it to sign</b> to go straight to their agreement with its values filled from the staff profile and the defaults of their function.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The list shows current staff and the people waiting for approval. Inactive staff, previous hires and the automated verify accounts are hidden: tick <b class="gd-ui">Show previous hires and inactive</b> to see them. <b class="gd-ui">Find a person</b> searches the name, email, role and function, hidden or not.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Actions</b> on a row to open what you can do for that person: <b class="gd-ui">Send password link</b>, <b class="gd-ui">View as (...)</b>, Limits (how much they may approve or refund), <b class="gd-ui">Change name</b>, birthday, <b class="gd-ui">Record a resignation</b> and the rest.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A row that says <b class="gd-ui">Tag them in the team WhatsApp group</b> is waiting at the WhatsApp step: tag the person in the group first, then press <b class="gd-ui">Approve onboarding</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press <b class="gd-ui">End access</b> to close their staff portal at once. <b class="gd-ui">Restore</b> undoes it.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/settings/staff</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/780"><img src="/guides/img/admin-26-staff-desktop-72287d0b.jpg" alt="" loading="lazy" decoding="async" width="1440" height="780"><span class="gd-pin" style="left:20.8%;top:59%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.4%;top:86.7%" aria-hidden="true">2</span><span class="gd-pin" style="left:83.3%;top:92.6%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-admin-access" data-gd-task><h2 class="gd-h2">Admin access</h2><p class="gd-p"><b class="gd-ui">Settings</b>, then Admin access. Who may hold the Admin role.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The list holds rent@carmacars.ca, and verify-admin@carmacars.ca, the automated test account the site&#39;s nightly checks sign in with.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Below it: everyone who holds the Admin role now. Each must be on the list; the database refuses the Admin role to any other address.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Change the list only if the business&#39;s Admin address changes.</div></li></ol></div></section><section class="gd-task" id="people-and-access-staff-scorecards" data-gd-task><h2 class="gd-h2">Staff scorecards</h2><p class="gd-p">See how each assistant is doing against the targets.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a staff member&#39;s row in Staff and roles, press <b class="gd-ui">Scorecard</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">By week shows each measure (for example quote sent within 5 minutes) and the result for each week.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A task meets its target when it is done by its due time. Daily checks count when done by 9:00 and 18:00.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/scorecard</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/350"><img src="/guides/img/va-sales-05-scorecard-desktop-956a5a9e.jpg" alt="" loading="lazy" decoding="async" width="1230" height="350"><span class="gd-pin" style="left:21.1%;top:42.9%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="people-and-access-sales-by-staff-member" data-gd-task><h2 class="gd-h2">Sales by staff member</h2><p class="gd-p">See each person&#39;s commissions, quotes, offers, rentals added, bookings confirmed and booked revenue.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a staff member&#39;s row in Staff and roles, press <b class="gd-ui">Sales</b>. Press <b class="gd-ui">By week</b> or <b class="gd-ui">By month</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The tiles show the current week or month. By week (or By month) lists each period: quotes created, offers sent, rentals added, bookings confirmed, conversion and booked revenue.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Follow-ups due lists their open deals with the next step. Deals lists each booking they created, added or sent an offer on, with what it counts.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A deal credited to the wrong person, or marked sourced when it was not? Press <b class="gd-ui">Reassign</b> beside it, choose who, say whether they sourced the client, and write the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Commission rate</b> gives this person their own flat rate (empty: the Program settings). <b class="gd-ui">Reverse</b> beside a commission stops it, for example for a household rental found later.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Staff enter their own home address (at their first sign-in, before they sign their agreement, or in their profile). It is needed before they add a rental or earn a commission, and spots a household rental. <b class="gd-ui">Home address</b> here changes it if it is wrong.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The whole team: <b class="gd-ui">Today</b> &gt; <b class="gd-ui">Overview</b>, the Sales card at the bottom. Choose another month and press <b class="gd-ui">Show</b>.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Figure</th><th scope="col">How it is counted</th></tr></thead><tbody><tr><td>Credited to</td><td>Whoever created the quote or added the rental; for a website request, whoever sent its first offer. An Admin can reassign it.</td></tr><tr><td>Conversion</td><td>Of the deals credited in the period, the share confirmed so far.</td></tr><tr><td>Booked revenue</td><td>The rental charge before tax, after discounts, for bookings confirmed in the period. A cancelled booking counts only what was kept; refunds come off.</td></tr></tbody></table></div></section><section class="gd-task" id="people-and-access-sales-staff-in-person-or-remote" data-gd-task><h2 class="gd-h2">Sales staff: in person or remote</h2><p class="gd-p">Each Sales person works in person (Toronto) or remote (anywhere, a contractor). Staff and roles lists them under Sales staff: in person or remote.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Work mode</b> on a person (or on their Sales page), choose In person or Remote and give the reason. A new Sales person starts in person.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The list shows the mode, the rate now, the rate the month would end at, and for remote this month&#39;s touches against 400, the peak hours scheduled this week (20 needed, Thursday to Sunday afternoons) and the replies on time.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On a remote person&#39;s Sales page, Remote duties shows their checklist, touches, blocks and reply time. <b class="gd-ui">Void</b> beside a touch logged by mistake takes it off, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">When you approve a Sales month, its mode, rates, touches and any drop are locked: a later change of mode or settings does not change it. Their My sales shows each month in one line.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col"></th><th scope="col">Rule</th></tr></thead><tbody><tr><td>Rates</td><td>In person 10%, 15% from 50 rental days, 20% from 100. Remote 5 points lower on every tier: 5%, 10%, 15%</td></tr><tr><td>Credit</td><td>In person: walk-ins, handovers, partner visits and the rentals they source. Remote: only the rentals they source; a website request they answer with the first offer during their blocks is credited to them; a walk-in or a partner deal earns them nothing</td></tr><tr><td>Remote minimum</td><td>400 touches a month. Under it, when the month ends, the month&#39;s rate is one tier lower (5% becomes 2.5%). Settings &gt; Program settings, Staff commissions, changes the minimum, the drop and the floor</td></tr></tbody></table></div></section><section class="gd-task" id="people-and-access-an-admin-has-every-staff-page" data-gd-task><h2 class="gd-h2">An Admin has every staff page</h2><p class="gd-p">An Admin account is only an Admin: it already has every page of the staff portals, so no office or field role can be added to it, and the invite form and Staff and roles refuse it. To work as staff, use a separate account. An Admin can still be given a field job and opens it on the field portal.</p></section><section class="gd-task" id="people-and-access-two-records-of-one-person" data-gd-task><h2 class="gd-h2">Two records of one person</h2><p class="gd-p">When two renter records are clearly the same person (the same phone verified with a code, or the same name, date of birth and phone), the site merges them by itself within 15 minutes, into the record with more bookings. Bookings, licences, cards, payments, documents and messages move. The person can then sign in with either email or with their phone number and a code, and gets one short note: &quot;Your CarmaCars accounts are now one&quot;. A match on the name alone stays a task for you, and <b class="gd-ui">Merge into this record</b> under the renter still works as before.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the renter. The Merged records card lists each merge, automatic or by staff, with what moved and the emails that now sign in there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Two different people after all? Press <b class="gd-ui">Undo</b> and say why. Everything moved goes back and both records are as they were.</div></li></ol></div></section><section class="gd-task" id="people-and-access-new-staff-the-academy-then-the-agreement-then-the-portal" data-gd-task><h2 class="gd-h2">New staff: the academy, then the agreement, then the portal</h2><p class="gd-p">Every staff member (never an Admin) opens their portal in this order: their staff agreement first, then the academy, then everything else (release 48: the agreement moved before the academy; anyone who already passed the academy is only asked to sign). Until the agreement is signed they open only <b class="gd-ui">Welcome</b>, their profile, the guide and their documents to sign; after it, until the academy is passed, only the academy, the guide, their profile and Welcome.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The agreement is sent by itself to everyone without one, filled from their record and their hire&#39;s pay and start date: the Field Staff Agreement for field work, the contractor agreement for customer service, Fleet, Finance and Sales (in person or remote). One reminder goes 3 days after it was sent.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b>, <b class="gd-ui">Staff agreements</b>: who has not signed, what the automatic send waits for (for example a field hire&#39;s licence number), and <b class="gd-ui">Waive</b> with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Welcome also asks for the name they go by (the preferred name, shown across the portals and on the staff list), and, once the agreement and the academy are done, shows the team&#39;s WhatsApp group (Program settings, <b class="gd-ui">WhatsApp team group link</b> and <b class="gd-ui">WhatsApp Sales group link</b>; empty until you set them: while either is empty, Hiring warns and To do keeps an urgent task. Reset the invite link in WhatsApp, keep Add other members for admins only and Approve new participants on, then paste it). Each group shows the person&#39;s member tag (&quot;Name - Position&quot;) with Copy and the steps; I joined needs <b class="gd-ui">I set my member tag</b>. The same link goes by email, once.</div></li></ol></div></section><section class="gd-task" id="people-and-access-accounts-locked-for-inactivity" data-gd-task><h2 class="gd-h2">Accounts locked for inactivity</h2><p class="gd-p">A staff account with no sign-in or use for 10 days (Program settings, <b class="gd-ui">Staff inactive lock days</b>) is locked; the person is warned by email on day 7 and sees &quot;Account locked for inactivity&quot; when they sign in. You get an alert. On <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b> the row says <b class="gd-ui">Locked for inactivity</b>: press <b class="gd-ui">Unlock</b>. The staff list shows each person&#39;s last sign-in. Admin accounts are never locked.</p></section><section class="gd-task" id="people-and-access-hours-and-the-townhall" data-gd-task><h2 class="gd-h2">Hours and the townhall</h2><p class="gd-p"><b class="gd-ui">Team</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked (Clock in and out on their home page). Add hours someone forgot, or void a wrong entry, with the reason. A person not clocked in 15 minutes after their start time (customer service 9:00, Fleet 11:00, Toronto) is reminded.</p><p class="gd-p"><b class="gd-ui">Breaks and idle time (release 35).</b> Customer service, Fleet and Finance press <b class="gd-ui">Start break</b> and <b class="gd-ui">End break</b> next to the clock; breaks have no fixed length. On <b class="gd-ui">Timesheet</b>, each person&#39;s days show the hours clocked and worked, their breaks (how many, the total and the longest) and their idle time, with every break and idle stretch listed. <b class="gd-ui">Edit</b> or <b class="gd-ui">Remove</b> a break with the reason (in the audit log). Finance sees the breaks but never the idle time. A break open past 30 minutes reminds the person and you. Whether breaks are paid is <b class="gd-ui">Program settings</b> &gt; va_breaks_paid (on: salaried; off: breaks come off the hours on the payroll, where each line shows the period&#39;s breaks).</p><p class="gd-p">While someone is clocked in, not on a break and within their scheduled hours, the portal notes the fact of their activity (never keys, pages or screens), at most once a minute; their actions count too. With no activity for more than va_idle_alert_minutes (10), you get one alert, &quot;Name (role) inactive since 10:42, 12 min&quot;, and one more at va_idle_followup_minutes (30). A call they are on (their Quo user, set with <b class="gd-ui">Set Quo user</b> on Timesheet; the <b class="gd-ui">Call</b> button; a note in the caller pop-up) and the townhall (joined or present, to its end plus 10 minutes) pause it. <b class="gd-ui">KPIs</b> shows <b class="gd-ui">Idle minutes</b> against kpi_idle_minutes_week.</p><p class="gd-p"><b class="gd-ui">Meetings and Academy</b> &gt; <b class="gd-ui">Townhall</b>: the weekly staff call (Wednesdays at 6:30 pm Toronto). The deck builds itself every Sunday night from the week&#39;s data: the week, platform updates, fleet, staff, sales with the leaderboard, finances and claims (the last two for Admins only). Add a note to any slide; <b class="gd-ui">Build again</b> refreshes the numbers. With no call link in Program settings, <b class="gd-ui">Join the call</b> opens the call in the site; staff add the call to their calendar from the page.</p></section><section class="gd-task" id="people-and-access-the-townhall-day-attendance-and-the-team-slide-release-35" data-gd-task><h2 class="gd-h2">The townhall day, attendance and the team slide (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The townhall is every Wednesday at 6:30 pm Toronto time. To change it, press <b class="gd-ui">Change the day or time</b> on the Townhall page. Beside it, a table shows the website&#39;s visitor sessions of the last 8 weeks for each day, as information. Field applicants&#39; live calls always take the hour before.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every staff member is invited and reminded an hour before. <b class="gd-ui">Join the call</b> on the townhall page, or <b class="gd-ui">Check in</b> from 15 minutes before, counts them as there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the call ends, the people who missed it are recorded, the staff list shows &quot;Missed N townhalls&quot; for the last 8 weeks, and you get an alert with the names.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The deck&#39;s last slide is the team: a tile per person with their role&#39;s numbers for the week. Press <b class="gd-ui">Add a shout-out</b> on a tile to add yours.</div></li></ol></div></section><section class="gd-task" id="people-and-access-where-staff-live-release-35" data-gd-task><h2 class="gd-h2">Where staff live (release 35)</h2><p class="gd-p">Welcome asks every hire for their city and country. In the Toronto area Sales keep the mode they were hired in; elsewhere Sales is remote. The staff list shows the location.</p></section><section class="gd-task" id="people-and-access-staff-onboarding-breaks-and-shifts-release-35" data-gd-task><h2 class="gd-h2">Staff onboarding, breaks and shifts (release 35)</h2><ul class="gd-ul"><li>New staff open their portal after four steps in order: the staff agreement, the academy, confirming the team&#39;s WhatsApp groups, then an Admin&#39;s or a Fleet team member&#39;s approval (or a rejection with a reason the person sees). Everyone already working waits for the same approval once.</li><li>Each person&#39;s row on the Staff onboarding card in Settings and on the Fleet approvals list says exactly what is missing, for example &quot;Waiting on: Academy (3 of 11 sections), Staff agreement signature&quot;. <b class="gd-ui">Mark WhatsApp joined</b> records only the WhatsApp groups, at any step: it never passes the academy or signs the agreement, and it counts when the person reaches that step. Once the agreement and the academy are done, <b class="gd-ui">Confirm WhatsApp and approve</b> marks the groups and approves in one press (Admins only, recorded in the audit log).</li><li>Schedules: customer service, Fleet and Finance have a schedule per role, and an Admin can give one person their own. Today&#39;s duty board shows who is working, late or absent.</li><li>Breaks: office staff log a break from their home page, and the time on break is kept on their timesheet. While someone is on a break, on a call or in the townhall, the idle alert is paused; otherwise a person with no activity for a while on a shift gets an alert, then the Admins do.</li><li>Quiet hours: staff alerts held by a person&#39;s quiet hours arrive as one summary when they end, and no text goes to a renter at night (an answer asked for then arrives in the morning).</li><li>Field staff set their availability (mornings, afternoons and evenings for each weekday) on Welcome and later on My shifts or Profile; Fleet and Admin see it on the shift board.</li><li>Standing weekly shifts are claimed by themselves up to two weeks ahead; the minimum shifts a week is a Program setting (2 in 7 days), and anyone under it gets a reminder and a To do.</li><li>Shifts are published by themselves every hour from the shift template in Program settings (Field jobs and handovers: one shift of 10:00 to 17:00 for one person, every second day, up to 14 days ahead, only forward from the latest shift already published and never before the start date set there). A handover or return no shift covers gets a shift of its own, 90 minutes either side.</li><li>A published shift nobody has claimed 48 hours before it starts alerts Fleet and the Admins with the people to ask.</li><li>Payroll runs every two weeks: Finance prepares it, an Admin approves it and records the payments. KPIs per role are on Team, KPIs, each against a target in Program settings.</li><li>The townhall is every Wednesday at 6:30 pm Toronto time; two missed in a row lock the account until an Admin restores it. A townhall that did not happen (nobody attended, cancelled ahead, or marked by an Admin) counts nobody absent.</li></ul></section><section class="gd-task" id="people-and-access-work-chats-only" data-gd-task><h2 class="gd-h2">Work chats only</h2><p class="gd-p">All staff work communication happens in the group work chats (the Team group and the Sales group on WhatsApp, and the chats in the portal), never in private messages. It is in every staff guide and in the academy (Work chats). Answer a private work message in the group.</p></section><section class="gd-task" id="people-and-access-staff-rewards-release-48" data-gd-task><h2 class="gd-h2">Staff rewards (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff rewards</b> lists every staff member: whether they get rental perks and why not, their tier, their progress, their free days and what they used.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Rental perks are for in-person staff in Canada. Remote and international staff get none. Use <b class="gd-ui">Perks</b> to switch one person on or off by hand, with the reason they read.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">From day one (the academy and the agreement done): 15% off their own rentals. Sales earn 1 free day per 100 rental days booked, Field 1 per 100 handovers. Silver at 50 rental days booked in a month is 20% off; Gold at 100 is 25% off and 1 bonus free day. The month&#39;s top seller gets a free weekend.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A perk rental is picked up within 48 hours of booking and never on dates a renter asked for, never on exotic or partner cars, and the staff member must be the driver. A free day ends after 6 months. A suspended account&#39;s perks are frozen.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Free days go on CarmaCars&#39; and shareholders&#39; cars first. On a co-host owner&#39;s car the owner is paid as at the full rate. Each perk used is posted as a staff benefit expense (account 5300).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Add free days</b> gives a person free days by hand, with the reason. Every number is in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Staff rewards</b>.</div></li></ol></div></section><section class="gd-task" id="people-and-access-data-to-check-on-each-record-release-48" data-gd-task><h2 class="gd-h2">Data to check on each record (release 48)</h2><p class="gd-p">Every portal checks the person&#39;s own record and shows them a box with the fix: Settings &gt; Staff, Owners and Renters (renters with a booking in the last 90 days) list everyone with something open, in words. <b class="gd-ui">Send reminder</b> sends a staff member an alert; an owner or a renter sees the box again at their next page, even a warning they put off. A blocking item (the staff agreement waiting for the licence number or the home address, an expired licence of someone who drives) cannot be put off. In-person staff with a home address outside Ontario are asked to confirm it with the reason; what they wrote is kept.</p></section><section class="gd-task" id="people-and-access-updated-agreements-to-accept-release-48" data-gd-task><h2 class="gd-h2">Updated agreements to accept (release 48)</h2><p class="gd-p">When a document changes (the terms of use, the privacy policy, the rental agreement, the owner program agreement, the staff agreements), everyone it binds sees one box at their next sign-in: what changed in a few lines, the new text, and <b class="gd-ui">Accept and continue</b>. Accepting is recorded with the version, the time, the IP address and the device; nobody signs again. Declining keeps their portal closed and shows how to reach us. Admin settings, Terms, lists each version with how many accepted, declined or still wait, and who.</p><p class="gd-p">Release 48 published three: the rental agreement (the new return charges), the owner program agreement (owner use for someone else, the $150 Install Fee) and the staff agreements (confidentiality, non-solicitation for 12 months, data returned or deleted on exit, and a non-compete for contractors only: none for employees, as Ontario&#39;s Employment Standards Act requires).</p></section><section class="gd-task" id="people-and-access-people-on-the-live-map" data-gd-task><h2 class="gd-h2">People on the live map</h2><p class="gd-p">The live map (Visitors, and Cars &gt; Fleet tracking) has a <b class="gd-ui">People</b> layer: staff on shift or on a job, and renters and owners at a pickup or return, each with a marker by role. Use the role chips to show or hide each group. Staff appear only after they accept the electronic monitoring policy, and never off duty; renters and owners only with their phone&#39;s permission and only two hours either side of a pickup or return. Only the latest position is kept, plus a job&#39;s points for 30 days. Admins and Fleet see everyone; customer service and Sales see renters at a pickup or return; Finance and field staff see no one.</p></section><section class="gd-task" id="people-and-access-resignations-release-50" data-gd-task><h2 class="gd-h2">Resignations (release 50)</h2><p class="gd-p">Staff resign themselves on their <b class="gd-ui">Profile</b> (<b class="gd-ui">Resign</b>, the last section; on <b class="gd-ui">Welcome</b> while still in onboarding). You get an email and an alert, Finance too, and an Offboarding To do opens in the Admin queue.</p><p class="gd-p"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Staff and roles</b> shows <b class="gd-ui">Resigning: last day</b> with the day notice was given, the reason and the <b class="gd-ui">Offboarding To do</b> link. After the last day it shows Resigned, with the dates.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The To do lists what to do: final pay up to the last day (Finance), the keys, cards and equipment to collect (not tracked in the system), their open field jobs and shifts to reassign, and the leads, chats, To dos and claims to hand back.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Their field jobs and shifts after the last day go back to the queue at once; nobody can give them a shift or a job after it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Change last day</b> moves it earlier or later (from today); they are emailed the new day and the To do follows. <b class="gd-ui">Withdraw resignation</b> cancels it for them. <b class="gd-ui">End access now</b> ends it at once.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">After the last day their access ends by itself (the same as <b class="gd-ui">End access</b>), their open To dos and chats go back to the queues and their claims are released. <b class="gd-ui">Restore</b> gives access back if they return.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Someone who resigned by email or in person: <b class="gd-ui">Record a resignation</b> on their row, with the last day and the reason as they gave it. Today ends their access now.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The connector&#39;s <span class="gd-url">list_staff</span> shows each person&#39;s resignation.</div></li></ol></div></section><section class="gd-task" id="people-and-access-managers-and-their-teams-release-51" data-gd-task><h2 class="gd-h2">Managers and their teams (release 51)</h2><p class="gd-p">Open <b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b>. The <b class="gd-ui">Manager</b> column shows each person&#39;s manager, or the size of a manager&#39;s team.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Make manager</b> on the person who manages.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On each staff member, press <b class="gd-ui">Assign to a manager</b>, choose the manager and press <b class="gd-ui">Save</b>. Both are told.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Not a manager</b> ends it: their team is unassigned and told.</div></li></ol></div><p class="gd-p">A manager opens <b class="gd-ui">My team</b> in their portal and in the app (Profile, <b class="gd-ui">My team</b>): each member&#39;s hours in the last 7 days, academy progress, pay owed, field jobs and when they were last on; one member&#39;s KPIs, jobs, hours and last 20 actions. It is read only, with no pay details, addresses or customer numbers. Nobody manages themself, and a team never loops back.</p></section>');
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
  '<p class="gd-p">Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer&#39;s invoice follows it, and each insurer&#39;s page shows what it was billed, paid and still owes.</p><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-sheet" data-gd-task><h2 class="gd-h2">The rate sheet</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> (the <b class="gd-ui">Rates</b> tab).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">One row for each insurer, one column for each car class (the list in Settings &gt; Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Set</b> (or <b class="gd-ui">Change</b>) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press <b class="gd-ui">Save the rate</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. <b class="gd-ui">End</b> stops a rate from a date.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add an insurer, or change its billing contact and email, in Settings &gt; Insurers.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car&#39;s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-on-a-rental" data-gd-task><h2 class="gd-h2">The rate on a rental</h2><ul class="gd-ul"><li>Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.</li><li>A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet&#39;s rate again.</li><li>The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.</li><li>An insurer with no rate for the car: type the rate the adjuster authorized, as before.</li><li>The booking&#39;s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet&#39;s, the caps, the days covered, what the insurer pays and its invoices.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-charges-to-the-insurer" data-gd-task><h2 class="gd-h2">Charges to the insurer</h2><p class="gd-p">VLF (vehicle licence fee), LDW, T&amp;LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer&#39;s details, <b class="gd-ui">Charges to the insurer</b> has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer&#39;s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. <b class="gd-ui">Change the charges</b> (or <b class="gd-ui">Add a charge</b>), type the rates, and press <b class="gd-ui">Save the charges</b>. Each change is in the booking&#39;s history and the changes to the fees.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot&#39;s, VLF in box 43, LDW in 45, T&amp;LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-insurance-replacements-one-list" data-gd-task><h2 class="gd-h2">Insurance replacements: one list</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> &gt; <b class="gd-ui">Replacements</b> lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-add-one-in-a-minute" data-gd-task><h2 class="gd-h2">Add one in a minute</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add an insurance replacement</b>. Only the renter&#39;s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To fill it from an email, paste the adjuster&#39;s email or the claim notice in <b class="gd-ui">Paste text</b> and press <b class="gd-ui">Read it</b>. Check what was found, then press <b class="gd-ui">Use these</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The car: a car of the fleet, or <b class="gd-ui">Not in the fleet (type it)</b> with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Off the calendar and owner notices</b> is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (<b class="gd-ui">Take off the calendar</b>, <b class="gd-ui">Put on the calendar</b>).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Press <b class="gd-ui">Add the rental</b>. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with <b class="gd-ui">Restore it</b>.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-invoices-estimates-and-versions" data-gd-task><h2 class="gd-h2">Invoices, estimates and versions</h2><ul class="gd-ul"><li>On the rental&#39;s page every field of the invoice can be changed: each line with its days and rate, the fees (<b class="gd-ui">Add the winter tire fee</b>), the HST, the notes, the dates, who it is billed to and the email it goes to. <b class="gd-ui">Start from the booking&#39;s figures</b> fills the lines from the booking again (after an extension or a new end of rental).</li><li><b class="gd-ui">Send as an estimate</b> sends a version that bills nothing. <b class="gd-ui">Send the invoice</b> sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. <b class="gd-ui">Record as sent (no email)</b> keeps a version sent another way.</li><li><b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date that has already passed; the renter&#39;s card is never charged, and the invoice&#39;s next version takes the new figures.</li><li><b class="gd-ui">View PDF (latest)</b> shows the invoice with the latest changes, sent or not. <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version&#39;s own PDF stays under <b class="gd-ui">Versions sent</b>.</li><li>When the booking&#39;s days, rate or fees change after the invoice was made, the invoice says <b class="gd-ui">This invoice differs from the booking</b>: press <b class="gd-ui">Use the booking&#39;s figures</b>, check the lines, then send.</li><li>Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-getting-paid" data-gd-task><h2 class="gd-h2">Getting paid</h2><ul class="gd-ul"><li><b class="gd-ui">Set the status</b> on the claim card: <b class="gd-ui">Email sent</b>, <b class="gd-ui">Payment issued</b> or <b class="gd-ui">Still negotiating</b>, with an optional note. The list shows it under the stage, with the day it was set.</li><li><b class="gd-ui">Record a payment</b>: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.</li><li><b class="gd-ui">Approved amount</b>: what the adjuster approved. <b class="gd-ui">Negotiating</b> records what the adjuster disputes.</li><li><b class="gd-ui">Write off the rest</b> writes off what is left unpaid, with the reason.</li><li>Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.</li></ul><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The connector (Claude) does all of it with the same checks: <span class="gd-url">list_insurer_rentals</span>, <span class="gd-url">get_insurer_rental</span>, <span class="gd-url">insurer_rental_create</span>, <span class="gd-url">insurer_rental_update</span>, <span class="gd-url">insurer_rental_extend</span>, <span class="gd-url">insurer_invoice_edit</span>, <span class="gd-url">insurer_invoice_send</span> and <span class="gd-url">insurer_money</span>, each change previewed, then confirmed. The key&#39;s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-billing-history" data-gd-task><h2 class="gd-h2">Billing history</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b>, then the insurer&#39;s name.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Choose Picked up from and to and press <b class="gd-ui">Show</b> for a period. <b class="gd-ui">Download CSV</b> saves the bookings of the period for a spreadsheet.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-emails-as-blind-spot-car-rental" data-gd-task><h2 class="gd-h2">Emails as Blind Spot Car Rental</h2><p class="gd-p">Insurance emails go from <b class="gd-ui">Blind Spot Car Rental &lt;blindspotcarrental@carmacars.ca&gt;</b> and replies come back to that address: the insurer invoice, <b class="gd-ui">Email the adjuster</b>, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.</div></aside><h3 class="gd-h3">VLF (vehicle licensing fee)</h3><p class="gd-p">A default VLF a day can be set in <b class="gd-ui">Settings</b> (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.</p><h3 class="gd-h3">Adjusters</h3><p class="gd-p">Each insurer has its adjusters, and an invoice goes to the booking&#39;s adjuster (else the insurer&#39;s billing email, which is now optional).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking, in <b class="gd-ui">Insurance claim and adjuster</b>, press <b class="gd-ui">Edit</b>. Choose the insurer, or <b class="gd-ui">Not listed: add it</b> and type its name.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a saved <b class="gd-ui">Adjuster</b> of that insurer, or <b class="gd-ui">Add the adjuster</b> and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On <b class="gd-ui">Add a rental</b>, <b class="gd-ui">Saved adjuster</b> fills the adjuster&#39;s fields; a new one typed is saved the same way (matched by email, else by name).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On <b class="gd-ui">Insurers</b>, open an insurer: Adjusters lists them (<b class="gd-ui">Add an adjuster</b>, <b class="gd-ui">Change</b>).</div></li></ol></div><h3 class="gd-h3">What was billed</h3><p class="gd-p"><b class="gd-ui">Insurers</b> shows <b class="gd-ui">Billed by insurer and class</b>: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer&#39;s total, billed and paid. <b class="gd-ui">By insurer: rates charged and paid</b> shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for <b class="gd-ui">Charged by class</b>, <b class="gd-ui">Billing by car</b> and <b class="gd-ui">Billing by adjuster</b> (each with what was paid), and each booking with its car, adjuster and charges.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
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
