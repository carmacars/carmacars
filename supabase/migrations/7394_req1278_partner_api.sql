-- 7394 (REQ-1278): each partner company (01 Motors, Sauga City Rentals) gets its own read-only API key on the Channel API.
--   partner:availability  which cars are free on which days (the partner's own cars and CarmaCars' cars): free or busy only
--   partner:leads         the requests and bookings on the partner's OWN cars: car, pickup and return time, protection type,
--                         licence type, and a coarse status. Never a name, a phone, an email, an address, a price, a booking
--                         number, a plate, a VIN or a note.
-- The keys, the partner switch, the rate limit, the revoke button and the call log are the Channel API's (2304): Admin >
-- Settings > Channel partners. A partner key carries these two scopes only and is refused on every listing call.
--   channel_partners.partner_id   links a Channel API partner to its partner company (partners.id)
--   app.partner_api_cars          the cars a partner key may see, each under an opaque ref made for that partner
--   app.partner_api_availability / app.partner_api_leads / app.partner_api_call  the two calls and their guard
-- The output is built field by field (jsonb_build_object), so a new column on bookings or vehicles never leaks by itself.
set local check_function_bodies = off;

alter table channel_partners add column partner_id uuid unique references partners (id) on delete set null;
comment on column channel_partners.partner_id is '7394 (REQ-1278): the partner company this key holder is. Set: its keys may carry partner:availability and partner:leads. Empty: an ordinary listing partner.';

do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'channel_keys'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%availability:read%';
  if c is not null then execute format('alter table channel_keys drop constraint %I', c); end if;
end $$;
alter table channel_keys add constraint channel_keys_scopes_check check (
  cardinality(scopes) >= 1
  and scopes <@ array['availability:read', 'rates:read', 'bookings:create', 'bookings:cancel', 'partner:availability', 'partner:leads']
  and (not (scopes && array['partner:availability', 'partner:leads']) or scopes <@ array['partner:availability', 'partner:leads']));
comment on constraint channel_keys_scopes_check on channel_keys is '7394 (REQ-1278): a key with a partner scope carries partner scopes only: it can never read listing prices or send a booking.';

-- the two partner companies we have today, ready for a key in Admin > Settings > Channel partners
insert into channel_partners (name, status, calls_per_minute, partner_id)
select pr.business_name, 'active', 30, pr.id from partners pr
 where lower(pr.business_name) like '01 motors%' or lower(pr.business_name) like '%sauga%'
on conflict (name) do update set partner_id = coalesce(channel_partners.partner_id, excluded.partner_id);

-- ================================================================ the cars a partner key may see
-- An opaque ref (a hash of the partner and the car), never the car's id, plate, VIN or listing address.
create function app.partner_api_cars(p_pt channel_partners) returns table (vehicle_id uuid, ref text, yours boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select v.id, 'c' || substr(encode(sha256(convert_to(p_pt.id::text || ':' || v.id::text, 'UTF8')), 'hex'), 1, 12),
         (v.supply_type = 'partner' and v.partner_id = p_pt.partner_id)
    from vehicles v
   where p_pt.partner_id is not null
     and v.status::text not in ('onboarding', 'declined', 'exited', 'exit_notice', 'total_loss')
     and not coalesce(v.is_sample, false) and not app.subject_is_test(p_vehicle => v.id)
     and ((v.supply_type = 'partner' and v.partner_id = p_pt.partner_id)
          or (v.supply_type <> 'partner' and v.management_mode <> 'turo_only'
              and exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.status = 'published')))
$$;

create function app.partner_api_car_json(p_vehicle uuid, p_ref text, p_yours boolean) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('ref', p_ref, 'yours', p_yours, 'year', case when v.year_approximate then null else v.year end,
                            'make', v.make, 'model', v.model, 'trim', v.trim)
    from vehicles v where v.id = p_vehicle
$$;

-- ================================================================ availability: free or busy per day, nothing else
-- A day is busy when the car cannot take a rental for the whole of that Toronto day (a booking, a hold, the turnaround time, a
-- block, or a car still out): the same rule the website and Admin use (app.vehicle_is_available).
create function app.partner_api_availability(p_pt channel_partners, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from date := coalesce(nullif(p ->> 'from', '')::date, (now() at time zone 'America/Toronto')::date);
  v_to date := coalesce(nullif(p ->> 'to', '')::date, v_from + 29);
  v_ref text := nullif(left(p ->> 'ref', 40), '');
begin
  if v_to < v_from or v_to - v_from > 61 then raise exception 'from and to are dates, to on or after from, at most 62 days apart' using errcode = '22023'; end if;
  return jsonb_build_object('from', v_from, 'to', v_to, 'timezone', 'America/Toronto',
    'note', 'busy lists the days the car is not free for the whole day, as from and to dates (both included).',
    'cars', coalesce((
      select jsonb_agg(app.partner_api_car_json(c.vehicle_id, c.ref, c.yours) || jsonb_build_object('busy', coalesce(b.ranges, '[]'::jsonb)) order by c.yours desc, c.ref)
        from app.partner_api_cars(p_pt) c
        left join lateral (
          select jsonb_agg(jsonb_build_object('from', lo, 'to', hi) order by lo) ranges
            from (select min(d) lo, max(d) hi
                    from (select d, d - (row_number() over (order by d))::integer grp
                            from (select (g::date) d
                                    from generate_series(v_from::timestamp, v_to::timestamp, interval '1 day') g
                                   where not app.vehicle_is_available(c.vehicle_id, g at time zone 'America/Toronto', (g + interval '1 day') at time zone 'America/Toronto')) busy) x
                   group by grp) r) b on true
       where v_ref is null or c.ref = v_ref), '[]'::jsonb));
end $$;

-- ================================================================ leads: the partner's own cars only, five facts and a coarse status
create function app.partner_api_leads(p_pt channel_partners, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := coalesce(nullif(p ->> 'since', '')::timestamptz, now() - interval '30 days');
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 100), 1), 200);
  v_rows jsonb;
begin
  select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb) into v_rows from (
    select b.created_at at, jsonb_build_object(
      'lead', 'l' || substr(encode(sha256(convert_to(p_pt.id::text || ':' || b.id::text, 'UTF8')), 'hex'), 1, 16),
      'received_at', b.created_at,
      'status', case when b.status::text in ('tentative', 'pending_payment') then 'open' when b.status::text in ('requested', 'offered') then 'open'
                     when b.status::text in ('confirmed', 'on_rent', 'returned', 'closed') then 'booked' else 'closed' end,
      'car', app.partner_api_car_json(v.id, c.ref, true),
      'pickup_at', b.pickup_at, 'return_at', b.return_at,
      'protection', case b.coverage_option when 1 then 'own_insurance' when 2 then 'credit_card' when 3 then 'carmacars_protection_plan' when 4 then 'included_with_car' else 'not_chosen' end,
      'licence_type', case when r.licence_class is null then 'not_given' when upper(btrim(r.licence_class)) ~ '^[A-Z0-9]{1,3}$' then upper(btrim(r.licence_class)) else 'other' end) j
      from bookings b
      join vehicles v on v.id = b.vehicle_id and v.supply_type = 'partner' and v.partner_id = p_pt.partner_id
      join app.partner_api_cars(p_pt) c on c.vehicle_id = v.id
      left join lateral (select d.licence_class from booking_drivers d where d.booking_id = b.id and d.role = 'renter' limit 1) r on true
     where p_pt.partner_id is not null and b.booking_type::text <> 'owner' and b.created_at > v_since and not app.booking_is_test(b.id)
     order by b.created_at limit v_limit) x;
  return jsonb_build_object('leads', v_rows, 'count', jsonb_array_length(v_rows),
    'next_since', coalesce(v_rows -> (jsonb_array_length(v_rows) - 1) ->> 'received_at', v_since::text),
    'note', 'Send next_since as since to read only what is new. status: open (a request or offer), booked, closed.');
end $$;

-- the guard: a key not linked to a partner company is refused; any unexpected database error is replaced by one plain line
create function app.partner_api_call(p_pt channel_partners, p_call text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_pt.partner_id is null then raise exception 'This key is not linked to a partner company' using errcode = '22023'; end if;
  return case p_call when 'partner_availability' then app.partner_api_availability(p_pt, p) else app.partner_api_leads(p_pt, p) end;
exception
  when sqlstate '22023' then raise;
  when others then raise exception 'The partner API could not answer this call' using errcode = '55000';
end $$;

-- ================================================================ wire them into the Channel API entry point and its Admin screen
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7394: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.channel_api(text, text, jsonb)'::regprocedure,
  $o$when 'booking_cancel' then 'bookings:cancel' end;$o$,
  $n$when 'booking_cancel' then 'bookings:cancel'
                             when 'partner_availability' then 'partner:availability' when 'partner_leads' then 'partner:leads' end;$n$);
select pg_temp.patch_fn('public.channel_api(text, text, jsonb)'::regprocedure,
  $o$      v_out := jsonb_build_object('booking_number', p ->> 'booking_number', 'status', 'cancelled');
    end if;$o$,
  $n$      v_out := jsonb_build_object('booking_number', p ->> 'booking_number', 'status', 'cancelled');
    elsif p_call in ('partner_availability', 'partner_leads') then
      v_out := app.partner_api_call(pt, p_call, p);
    end if;$n$);

select pg_temp.patch_fn('app.channel_admin(uuid, text, jsonb)'::regprocedure,
  $o$'allowed_classes', c.allowed_classes, 'calls_per_minute', c.calls_per_minute,$o$,
  $n$'allowed_classes', c.allowed_classes, 'calls_per_minute', c.calls_per_minute, 'partner_id', c.partner_id,$n$);
select pg_temp.patch_fn('app.channel_admin(uuid, text, jsonb)'::regprocedure,
  $o$coalesce(p -> 'scopes', '["availability:read", "rates:read"]'::jsonb)$o$,
  $n$coalesce(p -> 'scopes', case when exists (select 1 from channel_partners cp where cp.id = (p ->> 'partner')::uuid and cp.partner_id is not null)
                                 then '["partner:availability", "partner:leads"]'::jsonb else '["availability:read", "rates:read"]'::jsonb end)$n$);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('partner_api_cars', 'partner_api_car_json', 'partner_api_availability', 'partner_api_leads', 'partner_api_call')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
