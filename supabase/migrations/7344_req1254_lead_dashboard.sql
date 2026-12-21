-- 7344 (REQ-1249 and REQ-1254, Dec 16 2026, Abbas): "I want to be able to look at game lead or game plays or whatever, not just for
-- 30 days, but also by the day, 7 days on a chart, 90 days, all time" and "I should also be able to see these stats for phone
-- number boxes and for incomplete profiles and for referral codes and whatever else. It should just be a central lead
-- dashboard area."
--
-- app.lead_dashboard(p_by, {range}) is the one read behind the Leads dashboard (People > Renters > Leads, the staff Renter
-- leads page, and the figures of Settings > Discount games). range is today, 7, 30, 90 or all (30 by default); a day is a
-- Toronto day, so "today" starts at Toronto midnight and "7" is today and the six days before. It returns:
--   sources: one row per way a person reaches us, each with
--     seen        plays of a game (games only)
--     captured    a name, email or phone left (a game code claimed, a phone number box, a form typed, a profile begun)
--     followed    a staff member took it up (contacted, qualified or converted), or the form was finished
--     requested   a booking request followed within 60 days (the renter found by the same email or phone, or the code on it)
--     booked      that request is a confirmed, on-rent, returned or closed booking
--     revenue     the rental charge of those bookings after discounts, discounts the discounts given on them
--   totals, series (per hour, day or month: seen, captured, requested, booked) and games (the game by game and prize by
--   prize figures that sat in Settings > Discount games).
-- Sources: game plays and claims; every row of leads (live chat, contact form, phone number box, unfinished booking form, owner
--   forms, missed calls ...) named as the Sales list names it (app.sl_source); contacts typed into a form with no lead;
--   renters whose profile is not complete (app.renter_profile_complete); bookings that carry a referral code; and the
--   promo codes by campaign (game codes are in Discount games). A lead is counted once: spam and merged duplicates are left out.
-- The old Last 30 days tiles read app.game_report; that function stays (the cost basis and its test use it).

create or replace function app.lead_dashboard(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_range text := case when p ->> 'range' in ('today', '7', '30', '90', 'all') then p ->> 'range' else '30' end;
  v_tz constant text := 'America/Toronto';
  v_today date := (now() at time zone 'America/Toronto')::date;
  v_from timestamptz;
  v_unit text;
  v jsonb;
begin
  perform app.assert_live_staff(p_by);
  v_from := case v_range when 'today' then v_today::timestamp at time zone v_tz
                         when 'all' then '2000-01-01'::timestamptz
                         else (v_today - (v_range::integer - 1))::timestamp at time zone v_tz end;
  v_unit := case v_range when 'today' then 'hour' when 'all' then 'month' else 'day' end;
  with
  -- a game play (seen) and a game claim (captured; the code, its request and its booking are exact, by the code)
  gp as (select g.id, g.game, g.created_at, g.revealed_at from game_plays g where g.created_at >= v_from),
  gc as (select c.id, c.created_at, c.lead_id, g.game, g.prize, c.marketing_consent, c.promo_code_id
           from game_claims c join game_plays g on g.id = c.play_id where c.created_at >= v_from),
  gred as (select c.id as claim_id, r.status,
                  r.discount_cents as discount,
                  b.rental_charge_cents - b.discount_cents - b.staff_discount_cents - b.promo_discount_cents as net
             from gc c join promo_redemptions r on r.promo_code_id = c.promo_code_id and r.status in ('applied', 'redeemed')
             join bookings b on b.id = r.booking_id),
  -- people who left something that is not a game: leads, contacts typed into forms, renters with a profile not complete
  people as (
    select l.id::text as pid, app.sl_source(l) as label, 1 as grp, l.created_at as at,
           (l.first_contact_at is not null or l.status in ('contacted', 'qualified', 'converted')) as followed,
           l.email as email, l.phone as phone, null::uuid as rid
      from leads l
     where l.created_at >= v_from and l.source <> 'discount_game' and l.status <> 'spam' and l.merged_into is null
    union all
    select 'c' || c.id::text, 'Typed into the ' || replace(c.form, '_', ' ') || ' form', 2, c.first_at, c.done_at is not null, c.email, c.phone, c.renter_id
      from contact_captures c
     where c.first_at >= v_from and c.lead_id is null
    union all
    select 'r' || r.id::text, 'Incomplete profiles', 3, r.created_at, false, null, null, r.id
      from renters r
     where r.created_at >= v_from and not app.renter_profile_complete(r.id)),
  -- the keys that tie a person to a renter: the lower-case email and the last ten digits of a phone
  pk as (select p.pid, p.at, k.k
           from people p cross join lateral unnest(array[nullif(lower(btrim(coalesce(p.email, ''))), ''), nullif(right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10), '')]) k(k)
          where p.rid is null and k.k is not null and (k.k like '%@%' or k.k ~ '^\d{10}$')),
  rk as (select r.id, k.k
           from renters r cross join lateral unnest(array[nullif(lower(btrim(coalesce(r.email, ''))), ''), nullif(right(regexp_replace(coalesce(r.mobile, ''), '\D', '', 'g'), 10), '')]) k(k)
          where k.k is not null and (k.k like '%@%' or k.k ~ '^\d{10}$')),
  cand as (
    select pk.pid, pk.at, rk.id as renter_id from pk join rk on rk.k = pk.k
    union
    select p.pid, p.at, p.rid from people p where p.rid is not null),
  best as (
    select distinct on (cand.pid) cand.pid, b.status::text as st,
           b.rental_charge_cents - b.discount_cents - b.staff_discount_cents - b.promo_discount_cents as net,
           b.discount_cents + b.staff_discount_cents + b.promo_discount_cents as disc
      from cand join bookings b on b.renter_id = cand.renter_id and b.requested_at is not null
                                and b.requested_at >= cand.at and b.requested_at < cand.at + interval '60 days'
     order by cand.pid, (b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')) desc, b.requested_at),
  ev as (
    select 'Discount games'::text as label, 0 as grp, gp.created_at as at, 1 as seen, 0 as captured, 0 as followed, 0 as requested, 0 as booked, 0::bigint as revenue, 0::bigint as discount from gp
    union all
    select 'Discount games', 0, c.created_at, 0, 1, case when l.status in ('contacted', 'qualified', 'converted') or l.first_contact_at is not null then 1 else 0 end,
           case when r.claim_id is not null then 1 else 0 end, case when r.status = 'redeemed' then 1 else 0 end,
           case when r.status = 'redeemed' then r.net else 0 end, case when r.status = 'redeemed' then r.discount else 0 end
      from gc c left join leads l on l.id = c.lead_id left join gred r on r.claim_id = c.id
    union all
    select p.label, p.grp, p.at, 0, 1, case when p.followed then 1 else 0 end, case when b.pid is not null then 1 else 0 end,
           case when b.st in ('confirmed', 'on_rent', 'returned', 'closed') then 1 else 0 end,
           case when b.st in ('confirmed', 'on_rent', 'returned', 'closed') then b.net else 0 end,
           case when b.st in ('confirmed', 'on_rent', 'returned', 'closed') then b.disc else 0 end
      from people p left join best b on b.pid = p.pid
    union all
    select 'Referral codes', 4, b.requested_at, 0, 1, 0, 1, case when b.status::text in ('confirmed', 'on_rent', 'returned', 'closed') then 1 else 0 end,
           case when b.status::text in ('confirmed', 'on_rent', 'returned', 'closed') then b.rental_charge_cents - b.discount_cents - b.staff_discount_cents - b.promo_discount_cents else 0 end,
           case when b.status::text in ('confirmed', 'on_rent', 'returned', 'closed') then b.discount_cents + b.staff_discount_cents + b.promo_discount_cents else 0 end
      from bookings b where b.requested_at >= v_from and nullif(btrim(coalesce(b.referred_by_code, '')), '') is not null
    union all
    select 'Promo codes: ' || replace(pc.source, '_', ' '), 5, r.applied_at, 0, 1, 0, 1, case when r.status = 'redeemed' then 1 else 0 end,
           case when r.status = 'redeemed' then b.rental_charge_cents - b.discount_cents - b.staff_discount_cents - b.promo_discount_cents else 0 end,
           case when r.status = 'redeemed' then r.discount_cents else 0 end
      from promo_redemptions r join promo_codes pc on pc.id = r.promo_code_id join bookings b on b.id = r.booking_id
     where r.applied_at >= v_from and r.status in ('applied', 'redeemed') and pc.source <> 'discount_game'),
  src as (select label, min(grp) as grp, sum(seen)::int as seen, sum(captured)::int as captured, sum(followed)::int as followed, sum(requested)::int as requested,
                 sum(booked)::int as booked, coalesce(sum(revenue), 0)::bigint as revenue_cents, coalesce(sum(discount), 0)::bigint as discount_cents
            from ev group by label),
  first_at as (select case when v_range = 'all' then coalesce((select min(at) from ev), now()) else v_from end as t),
  buckets as (select gs as b from generate_series(date_trunc(v_unit, (select t from first_at) at time zone v_tz), date_trunc(v_unit, now() at time zone v_tz), ('1 ' || v_unit)::interval) gs),
  ser as (select bk.b, coalesce(sum(e.seen), 0)::int as seen, coalesce(sum(e.captured), 0)::int as captured, coalesce(sum(e.requested), 0)::int as requested, coalesce(sum(e.booked), 0)::int as booked
            from buckets bk left join ev e on date_trunc(v_unit, e.at at time zone v_tz) = bk.b group by bk.b)
  select jsonb_build_object(
    'range', v_range, 'unit', v_unit, 'from', case when v_range = 'all' then null else v_from end,
    'sources', coalesce((select jsonb_agg(jsonb_build_object('label', label, 'seen', seen, 'captured', captured, 'followed', followed, 'requested', requested, 'booked', booked,
                         'revenue_cents', revenue_cents, 'discount_cents', discount_cents) order by grp, captured desc, label) from src), '[]'::jsonb),
    'totals', jsonb_build_object('seen', coalesce((select sum(seen) from src), 0), 'captured', coalesce((select sum(captured) from src), 0), 'followed', coalesce((select sum(followed) from src), 0),
                         'requested', coalesce((select sum(requested) from src), 0), 'booked', coalesce((select sum(booked) from src), 0),
                         'revenue_cents', coalesce((select sum(revenue_cents) from src), 0), 'discount_cents', coalesce((select sum(discount_cents) from src), 0)),
    'series', coalesce((select jsonb_agg(jsonb_build_object('at', to_char(b, 'YYYY-MM-DD"T"HH24:MI'), 'seen', seen, 'captured', captured, 'requested', requested, 'booked', booked) order by b) from ser), '[]'::jsonb),
    'games', jsonb_build_object(
      'plays', (select count(*) from gp), 'revealed', (select count(*) from gp where revealed_at is not null), 'claims', (select count(*) from gc),
      'with_consent', (select count(*) from gc where marketing_consent), 'on_requests', (select count(*) from gred), 'bookings', (select count(*) from gred where status = 'redeemed'),
      'by_game', (select coalesce(jsonb_agg(jsonb_build_object('game', k, 'plays', (select count(*) from gp where game = k), 'claims', (select count(*) from gc where game = k),
                    'bookings', (select count(*) from gc c2 join gred r on r.claim_id = c2.id where c2.game = k and r.status = 'redeemed')) order by o), '[]'::jsonb)
                    from unnest(app.game_kinds()) with ordinality u(k, o)),
      'by_prize', (select coalesce(jsonb_agg(jsonb_build_object('prize', app.game_prize_label(x), 'claims', (select count(*) from gc where prize ->> 'key' = x ->> 'key'),
                    'bookings', (select count(*) from gc c3 join gred r on r.claim_id = c3.id where c3.prize ->> 'key' = x ->> 'key' and r.status = 'redeemed')) order by o), '[]'::jsonb)
                    from jsonb_array_elements((app.settings()).game_prizes) with ordinality t(x, o))))
    into v;
  return v;
end $$;
revoke all on function app.lead_dashboard(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.lead_dashboard(uuid, jsonb) to service_role;

-- ================================================================ the door: Admins and staff read it like game_report
do $$ begin
  if exists (select 1 from pg_proc where proname = 'door_pre7344' and pronamespace = 'app'::regnamespace) then raise exception '7344 ran twice'; end if;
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
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre7344;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('va_read', 'admin_read', 'ops_read') and p_name = 'lead_dashboard' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.lead_dashboard(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre7344(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre7344(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre7344(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre7344(uuid, text, text, text, jsonb) to service_role;
