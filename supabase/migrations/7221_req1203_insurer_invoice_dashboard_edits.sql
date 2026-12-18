-- 7221 (REQ-1203, Abbas Dec 14 2026, held until the usage reset): the insurance replacement invoice and dashboard edits.
--   1. Invoice lines say what they are, never the days or the rate in the words ("Replacement rental", "VLF (vehicle
--      licence fee)", "Winter tires"): the days and the rate are the line's own fields (app.insurer_from_booking wrapped;
--      app.insurer_refresh_days keeps a fee line's days and rate when the booking's figures change).
--   2-4. One Days field for every line a day, amount = rate x days unless typed, Add a line from every fee: the editor
--      (web), with the fees listed here (fee_options).
--   5. The insurer's claims phone is saved on the insurer and fills in when that insurer is picked (insurer_phone).
--   6. Adjusters (0234, saved from every rental) are listed with their email and phone (extension included) so picking
--      one fills them in.
--   7. Past authorizations per insurer by class and by vehicle authorized (app.insurer_billing gets authorizations).
--   8. At fault (yes, no, unknown) and the claim outcome (repair, write_off) on the rental.
--   9. The policy's rental budget, with what is left after the invoice (a warning when the invoice goes over it).
--   10. The adjuster's emails (rent@ inbox, 6393) on the rental, and the list shows the adjuster's email.
-- No applied migration is edited: functions are wrapped (_pre7221) or replaced from their live definition.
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

-- ================================================================ 1. the columns (8, 9)
alter table bookings add column if not exists insurer_at_fault text check (insurer_at_fault in ('yes', 'no', 'unknown'));
alter table bookings add column if not exists insurer_claim_outcome text check (insurer_claim_outcome in ('repair', 'write_off'));
alter table bookings add column if not exists insurer_rental_budget_cents bigint check (insurer_rental_budget_cents is null or insurer_rental_budget_cents between 0 and 100000000);
comment on column bookings.insurer_at_fault is 'REQ-1203 (7221): the renter at fault in the accident (yes, no, unknown). Null: not recorded.';
comment on column bookings.insurer_claim_outcome is 'REQ-1203 (7221): the renter''s own car is repaired or written off. Null: not known yet.';
comment on column bookings.insurer_rental_budget_cents is 'REQ-1203 (7221): the rental budget of the renter''s policy (the most the insurer pays for the rental, HST included).';

-- ================================================================ 2. plain line words (1)
-- "Replacement rental, 30 day(s)" is "Replacement rental", 30 days; "VLF (vehicle licence fee): 30 days at $2.50 a day" is
-- "VLF (vehicle licence fee)", 30 days at $2.50; "Winter tires, 30 days" is "Winter tires", 30 days. A rate is given only
-- when the days times it is the amount to the cent.
create function app.insurer_line_plain(l jsonb) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  d text := coalesce(l ->> 'description', '');
  m text[];
  q numeric := nullif(l ->> 'quantity', '')::numeric;
  a bigint := nullif(l ->> 'amount_cents', '')::numeric::bigint;
begin
  m := regexp_match(d, '^(.+?)\s*[:,]\s*([0-9]+(?:\.[0-9]+)?)\s+days?(?:\s*\([^)]*\))?(?:\s+at\s+\$[0-9,.]+\s+a\s+day)?\s*$', 'i');
  if m is null then m := regexp_match(d, '^(Replacement rental)\s*,\s*([0-9]+)\s+day\(s\)\s*$', 'i'); end if;
  if m is null then return l; end if;
  q := coalesce(q, m[2]::numeric);
  l := l || jsonb_build_object('description', btrim(m[1]), 'quantity', q);
  if nullif(l ->> 'rate_cents', '') is null and q > 0 and a is not null and a % q = 0 then
    l := l || jsonb_build_object('rate_cents', (a / q)::bigint);
  end if;
  return l;
end $$;
revoke all on function app.insurer_line_plain(jsonb) from public, anon, authenticated;
grant execute on function app.insurer_line_plain(jsonb) to service_role;

alter function app.insurer_from_booking(uuid) rename to insurer_from_booking_pre7221;
create function app.insurer_from_booking(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare f jsonb := app.insurer_from_booking_pre7221(p_booking);
begin
  return f || jsonb_build_object('lines', (select coalesce(jsonb_agg(app.insurer_line_plain(e) order by n), '[]'::jsonb)
                                             from jsonb_array_elements(coalesce(f -> 'lines', '[]'::jsonb)) with ordinality x(e, n)));
end $$;
select pg_temp.copy_grants('app.insurer_from_booking(uuid)'::regprocedure, 'app.insurer_from_booking_pre7221(uuid)'::regprocedure);

-- the next version follows the booking: the rental line's days and rate, and a fee line of the booking its days, rate
-- and amount (a line typed by hand stays as typed)
create or replace function app.insurer_refresh_days(p_booking uuid, w jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s record;
  fb jsonb := app.insurer_from_booking(p_booking);
  l jsonb;
  m jsonb;
  v_out jsonb := '[]'::jsonb;
  v_rate bigint;
  v_rental boolean := false;
  v_line jsonb;
begin
  select * into b from bookings where id = p_booking;
  select * into s from app.booking_insurer_share(p_booking);
  for l in select value from jsonb_array_elements(coalesce(w -> 'lines', '[]'::jsonb)) loop
    if not v_rental and l ->> 'description' ilike 'Replacement rental%' then
      v_rental := true;
      v_rate := coalesce(nullif(l ->> 'rate_cents', '')::bigint, b.insurer_authorized_daily_rate_cents);
      v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('description', 'Replacement rental',
        'quantity', s.covered_days, 'rate_cents', v_rate, 'amount_cents', case when v_rate is not null then v_rate * s.covered_days else s.rental_share_cents end,
        'taxable', coalesce((l ->> 'taxable')::boolean, true))));
    else
      select x into m from jsonb_array_elements(fb -> 'lines') x
       where x ->> 'description' = app.insurer_line_plain(l) ->> 'description' and x ->> 'description' not ilike 'Replacement rental%' limit 1;
      v_out := v_out || jsonb_build_array(case when m is not null
        then app.insurer_line_plain(l) - 'quantity' - 'rate_cents' || jsonb_strip_nulls(jsonb_build_object('quantity', m -> 'quantity', 'rate_cents', m -> 'rate_cents', 'amount_cents', m -> 'amount_cents'))
        else l end);
    end if;
  end loop;
  if not v_rental then
    v_rate := b.insurer_authorized_daily_rate_cents;
    v_line := jsonb_strip_nulls(jsonb_build_object('description', 'Replacement rental', 'quantity', s.covered_days, 'rate_cents', v_rate,
      'amount_cents', case when v_rate is not null then v_rate * s.covered_days else s.rental_share_cents end, 'taxable', true));
    v_out := jsonb_build_array(v_line) || v_out;
  end if;
  return w || jsonb_build_object('lines', v_out,
    'hst_cents', round((select coalesce(sum((e ->> 'amount_cents')::bigint), 0) from jsonb_array_elements(v_out) e where coalesce((e ->> 'taxable')::boolean, true)) * b.hst_bps / 10000.0)::bigint,
    'period_start', coalesce(w -> 'period_start', fb -> 'period_start'), 'period_end', fb -> 'period_end');
end $$;

-- ================================================================ 3. writing: the claim fields (5, 8, 9)
-- p: adjuster_id (a saved adjuster of the insurer: its name, email and phone; on the claim only), insurer_phone (the insurer's claims phone, saved on the insurer), at_fault (yes, no, unknown; empty clears it),
-- claim_outcome (repair, write_off; empty clears it), rental_budget_cents (empty clears it). Returns what changed.
create function app.insurer_claim_extra_set(p_by uuid, p_booking uuid, p jsonb) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v text;
  v_budget bigint;
  v_changed text[] := '{}';
begin
  select * into b from bookings where id = p_booking for update;
  if p ? 'insurer_phone' then
    v := nullif(btrim(coalesce(p ->> 'insurer_phone', '')), '');
    if char_length(coalesce(v, '')) > 40 then raise exception 'insurer_phone: at most 40 characters' using errcode = '22023'; end if;
    if v is not null then
      update insurers set claims_phone = v, updated_at = now() where id = b.insurer_id and claims_phone is distinct from v;
      if found then v_changed := v_changed || 'insurer phone'::text; end if;
    end if;
  end if;
  if p ? 'at_fault' then
    v := nullif(btrim(coalesce(p ->> 'at_fault', '')), '');
    if v is not null and v not in ('yes', 'no', 'unknown') then raise exception 'at_fault: yes, no or unknown (empty clears it)' using errcode = '22023'; end if;
    if v is distinct from b.insurer_at_fault then update bookings set insurer_at_fault = v where id = b.id; v_changed := v_changed || 'at fault'::text; end if;
  end if;
  if p ? 'claim_outcome' then
    v := nullif(btrim(coalesce(p ->> 'claim_outcome', '')), '');
    if v is not null and v not in ('repair', 'write_off') then raise exception 'claim_outcome: repair or write_off (empty clears it)' using errcode = '22023'; end if;
    if v is distinct from b.insurer_claim_outcome then update bookings set insurer_claim_outcome = v where id = b.id; v_changed := v_changed || 'repair or write-off'::text; end if;
  end if;
  if p ? 'rental_budget_cents' then
    begin v_budget := nullif(btrim(coalesce(p ->> 'rental_budget_cents', '')), '')::numeric::bigint;
    exception when others then raise exception 'rental_budget_cents: the budget in cents' using errcode = '22023'; end;
    if v_budget is not null and (v_budget < 0 or v_budget > 100000000) then raise exception 'rental_budget_cents: the budget in cents' using errcode = '22023'; end if;
    if v_budget is distinct from b.insurer_rental_budget_cents then update bookings set insurer_rental_budget_cents = v_budget where id = b.id; v_changed := v_changed || 'rental budget'::text; end if;
  end if;
  return v_changed;
end $$;
revoke all on function app.insurer_claim_extra_set(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_claim_extra_set(uuid, uuid, jsonb) to service_role;

alter function app.insurer_rental_update(uuid, jsonb) rename to insurer_rental_update_pre7221;
create function app.insurer_rental_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  b bookings;
  v jsonb;
  v_x text[] := '{}';
  v_rest jsonb := q - 'insurer_phone' - 'at_fault' - 'claim_outcome' - 'rental_budget_cents' - 'adjuster_id';
  a insurer_adjusters;
begin
  perform app.insurer_assert(p_by);
  b := app.insurer_booking(q ->> 'booking');
  -- 6: a saved adjuster picked fills the name, email and phone (with its extension)
  if nullif(q ->> 'adjuster_id', '') is not null then
    select * into a from insurer_adjusters x where x.id::text = q ->> 'adjuster_id' and x.insurer_id = b.insurer_id;
    if a.id is null then raise exception 'adjuster_id: not an adjuster of this rental''s insurer' using errcode = 'P0002'; end if;
    v_rest := v_rest || jsonb_strip_nulls(jsonb_build_object('adjuster_name', a.name, 'adjuster_email', a.email, 'adjuster_phone', a.phone));
  end if;
  -- the budget is the insurer's money: Finance, customer service or an Admin (7110)
  if q ? 'rental_budget_cents' then perform app.insurer_invoices_assert(p_by); end if;
  if (select count(*) from jsonb_object_keys(v_rest)) > 1 then
    v := app.insurer_rental_update_pre7221(p_by, v_rest);
  else
    v := jsonb_build_object('booking_number', b.booking_number, 'changed', '[]'::jsonb);
  end if;
  -- the form sends the phone it showed: when the insurer changed, that is the old insurer's phone, never the new one's
  v_x := app.insurer_claim_extra_set(p_by, b.id,
    case when nullif(q ->> 'insurer_id', '') is not null and (q ->> 'insurer_id') is distinct from b.insurer_id::text then q - 'insurer_phone' else q end);
  if cardinality(v_x) > 0 then
    perform app.insurer_log(p_by, b.id, 'Changed: ' || array_to_string(v_x, ', '));
    v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || to_jsonb(v_x));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_update(uuid, jsonb)'::regprocedure, 'app.insurer_rental_update_pre7221(uuid, jsonb)'::regprocedure);

alter function app.insurer_rental_create(uuid, jsonb) rename to insurer_rental_create_pre7221;
create function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  v jsonb := app.insurer_rental_create_pre7221(p_by, q - 'insurer_phone' - 'at_fault' - 'claim_outcome' - 'rental_budget_cents');
begin
  if nullif(v ->> 'booking_id', '') is not null then
    perform app.insurer_claim_extra_set(p_by, (v ->> 'booking_id')::uuid, q - case when app.insurer_invoices_may(p_by) then '' else 'rental_budget_cents' end);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_create(uuid, jsonb)'::regprocedure, 'app.insurer_rental_create_pre7221(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. reading (2-10)
-- the fees an invoice line can be (Add a line): every fee of the fee list but the rental, deposit and expense ones
create function app.insurer_fee_options() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', ft.label, 'per_day', ft.unit = 'per_day', 'code', ft.code) order by ft.sort_order), '[]'::jsonb)
    from fee_types ft where ft.family in ('fee', 'damage', 'pass_through') and ft.code not in ('card_processing_fee', 'declined_payment', 'interest')
$$;
revoke all on function app.insurer_fee_options() from public, anon, authenticated;
grant execute on function app.insurer_fee_options() to service_role;

-- an insurer's adjusters, for the pickers (the newest first)
create function app.insurer_adjusters_of(p_insurer uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'phone', a.phone) order by a.updated_at desc), '[]'::jsonb)
    from insurer_adjusters a where a.insurer_id = p_insurer and a.is_active
$$;
revoke all on function app.insurer_adjusters_of(uuid) from public, anon, authenticated;
grant execute on function app.insurer_adjusters_of(uuid) to service_role;

alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre7221;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_rental_json_pre7221(p_user, p);
  b bookings;
  i insurers;
  v_total bigint;
begin
  select * into b from bookings where id = (x #>> '{booking,id}')::uuid;
  select * into i from insurers where id = b.insurer_id;
  x := jsonb_set(x, '{claim}', (x -> 'claim') || jsonb_build_object('at_fault', b.insurer_at_fault, 'outcome', b.insurer_claim_outcome,
         'insurer_claims_phone', i.claims_phone, 'insurer_claims_email', i.claims_email));
  x := x || jsonb_build_object('adjusters', app.insurer_adjusters_of(b.insurer_id), 'fee_options', app.insurer_fee_options(),
    -- the emails with the adjuster or the insurer (rent@ inbox), newest first
    'adjuster_emails', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.received_at, 'from', coalesce(nullif(e.from_name, ''), e.from_address),
                        'from_address', e.from_address, 'subject', e.subject, 'excerpt', left(regexp_replace(coalesce(e.body, ''), '\s+', ' ', 'g'), 400)) order by e.received_at desc)
                      from (select * from inbound_emails e where e.booking_id = b.id
                               or lower(e.from_address) in (select lower(z) from unnest(array[b.insurer_adjuster_email, i.claims_email, i.billing_email]) z where z is not null)
                             order by e.received_at desc limit 20) e), '[]'::jsonb));
  if x ? 'rates' then
    v_total := coalesce((x #>> '{invoice,total_cents}')::bigint, 0);
    x := jsonb_set(x, '{rates,budget}', jsonb_build_object('budget_cents', b.insurer_rental_budget_cents, 'billed_cents', v_total,
           'left_cents', b.insurer_rental_budget_cents - v_total, 'over', coalesce(v_total > b.insurer_rental_budget_cents, false)));
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre7221(uuid, jsonb)'::regprocedure);

alter function app.insurer_rentals_json(uuid, jsonb) rename to insurer_rentals_json_pre7221;
create function app.insurer_rentals_json(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rentals_json_pre7221(p_user, p);
begin
  x := x || jsonb_build_object('rows', (select coalesce(jsonb_agg(e.value || jsonb_build_object('adjuster_email', b.insurer_adjuster_email) order by e.ordinality), '[]'::jsonb)
    from jsonb_array_elements(x -> 'rows') with ordinality e left join bookings b on b.booking_number = e.value ->> 'booking_number'));
  if x ? 'insurers' then
    x := x || jsonb_build_object('insurers', (select coalesce(jsonb_agg(e.value || jsonb_build_object('claims_phone', i.claims_phone, 'adjusters', app.insurer_adjusters_of(i.id)) order by e.ordinality), '[]'::jsonb)
      from jsonb_array_elements(x -> 'insurers') with ordinality e left join insurers i on i.id = (e.value ->> 'id')::uuid));
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.insurer_rentals_json(uuid, jsonb)'::regprocedure, 'app.insurer_rentals_json_pre7221(uuid, jsonb)'::regprocedure);

-- 7: every authorization of the insurer in the period, by class and by vehicle authorized (the class authorized, else
-- the class of the car driven; the vehicle authorized, else the car driven)
alter function app.insurer_billing(uuid, jsonb) rename to insurer_billing_pre7221;
create function app.insurer_billing(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_billing_pre7221(p_by, p);
  v_from date := nullif(x ->> 'from', '')::date;
  v_to date := nullif(x ->> 'to', '')::date;
begin
  return x || jsonb_build_object('authorizations', coalesce((
    select jsonb_agg(jsonb_build_object('class_code', g.class_code, 'class_label', (select vc.label from vehicle_classes vc where vc.code = g.class_code),
             'vehicle', g.vehicle, 'lines', g.n, 'bookings', g.bookings, 'min_rate_cents', g.lo, 'max_rate_cents', g.hi, 'last_rate_cents', g.last_rate, 'last_on', g.last_on)
             order by g.class_code nulls last, g.vehicle)
      from (select coalesce(a.class_code, v.class::text) as class_code, coalesce(a.vehicle, app.vehicle_name(bk.vehicle_id)) as vehicle,
                   count(*) as n, count(distinct a.booking_id) as bookings, min(a.daily_rate_cents) as lo, max(a.daily_rate_cents) as hi,
                   (array_agg(a.daily_rate_cents order by a.seq desc))[1] as last_rate, max(coalesce(a.authorized_on, app.local_date(a.created_at))) as last_on
              from insurer_authorizations a join bookings bk on bk.id = a.booking_id left join vehicles v on v.id = bk.vehicle_id
             where bk.insurer_id = (x #>> '{insurer,id}')::uuid and a.daily_rate_cents is not null
               and (v_from is null or app.local_date(bk.pickup_at) >= v_from) and (v_to is null or app.local_date(bk.pickup_at) <= v_to)
             group by 1, 2) g), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.insurer_billing(uuid, jsonb)'::regprocedure, 'app.insurer_billing_pre7221(uuid, jsonb)'::regprocedure);
