-- 7987 (REQ-1532, the owner, Jan 1 2027): "when somebody books a 01 Motors car, try to put them into one of our cars, and then we ask them if it's
-- available. And you are also supposed to build a workflow where you can send messages to the 01 Motors chats".
--   1. A request for a partner's car first searches every car of ours (app.own_car_search). The result is saved (partner_leads). While one of ours
--      fits, no partner is asked: the Sales agent offers it.
--   2. None fits: the agent asks the renter for OPCF 27 or credit card coverage first. The Protection Plan stays when they have neither.
--   3. Then each partner gets four short lines in its WhatsApp chat. A name, phone, email or amount of money is refused by the table itself.
--   4. Their clear answer sets free or taken. An unclear one, none, or a message that could not go leaves the Admin To do of 7935.
--   5. One renter gets one car: a second yes is let go in that chat.
-- Nothing is sent until an Admin turns it on for a partner (partners.whatsapp_ask, off here). Until then the To do of 7935 comes at once.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), chr(13), '');
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7987: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the older posts were never sent: none of them goes out now
update partner_wa_posts set failed_at = now(), last_error = 'Replaced by 7987' where sent_at is null and failed_at is null;
alter table public.partners add column whatsapp_ask boolean not null default false;
comment on column public.partners.whatsapp_ask is '7987 (REQ-1532): the site asks this partner in its WhatsApp chat by itself. Off until an Admin turns it on.';
select pg_temp.patch_fn('app.partner_save(uuid,jsonb)'::regprocedure, $o$           whatsapp_group_name = case when$o$,
  $n$           whatsapp_ask = case when p ? 'whatsapp_ask' then coalesce((p ->> 'whatsapp_ask')::boolean, false) else whatsapp_ask end,   -- 7987
           whatsapp_group_name = case when$n$);

-- ---------------------------------------------------------------- the lead: one renter, one need, the cars that would do
create table public.partner_leads (
  id uuid primary key default gen_random_uuid(),
  renter_id uuid references public.renters(id) on delete cascade,
  booking_ids uuid[] not null,
  vehicle_ids uuid[] not null,
  pickup_at timestamptz not null,
  return_at timestamptz not null,
  own_search jsonb not null default '[]'::jsonb,   -- every car of ours, and why it fits or does not
  own_pick uuid references public.vehicles(id) on delete set null,
  searched_at timestamptz not null default now(),
  state text not null default 'ours' check (state in ('ours', 'coverage', 'partners', 'closed')),
  coverage_asked_at timestamptz,
  closed_why text,
  created_at timestamptz not null default now()
);
comment on table public.partner_leads is '7987 (REQ-1532): a renter who wants a partner''s car. Our own cars are searched first (own_search); partners are asked only when none fits.';
create index partner_leads_renter on public.partner_leads (renter_id, created_at desc);
create index partner_leads_open on public.partner_leads (state) where state <> 'closed';
create index partner_leads_own_pick on public.partner_leads (own_pick);
alter table public.partner_leads enable row level security;
create trigger audit_partner_leads after insert or update or delete on public.partner_leads for each row execute function app.audit_row();
create policy admin_all on public.partner_leads to authenticated using (app.is_admin()) with check (app.is_admin());

alter table public.partner_car_checks add column lead_id uuid references public.partner_leads(id) on delete set null;
create index partner_car_checks_lead on public.partner_car_checks (lead_id);

drop trigger bookings_partner_wa on public.bookings;
drop function app.partner_wa_queue();
drop function app.partner_wa_text(uuid);
alter table public.partner_wa_posts drop constraint partner_wa_posts_booking_id_partner_id_key;
alter table public.partner_wa_posts
  add column lead_id uuid references public.partner_leads(id) on delete cascade,
  add column kind text not null default 'ask' check (kind in ('ask', 'let_go')),
  add column vehicle_ids uuid[] not null default '{}',   -- the cars the message names: an answer is about these only
  add column wa_message_id text,
  add column wa_chat text,
  add column answer text,
  add column answer_free boolean,
  add column answered_at timestamptz;
create unique index partner_wa_posts_lead on public.partner_wa_posts (lead_id, partner_id, kind);
create index partner_wa_posts_booking on public.partner_wa_posts (booking_id);

-- ---------------------------------------------------------------- 1. our own cars
create function app.renter_birth(p_booking uuid) returns date
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select max(x.dob) from bookings b cross join lateral (
      select r.date_of_birth as dob from renters r where r.id = b.renter_id
      union all select d.date_of_birth from booking_drivers bd join drivers d on d.id = bd.driver_id where bd.booking_id = b.id) x
   where b.id = p_booking
$$;

-- REQ-1482's one rule, now with an SUV for an SUV up to 50% dearer whatever its price class (the site files the Santa Fe under economy, the Outlander under suv)
create or replace function app.car_comparable(p_asked uuid, p_other uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with c as (
    select v.id, v.class::text as class, v.body_type::text as body, (select l.seats from vehicle_listings l where l.vehicle_id = v.id limit 1) as seats,
           (select r.daily_rate_cents from rate_cards r where r.vehicle_id = v.id and r.effective_from <= now() and (r.effective_to is null or r.effective_to > now())
             order by r.effective_from desc limit 1) as daily
      from vehicles v where v.id in (p_asked, p_other))
  select coalesce((select (coalesce(a.seats, 0) < 7 or coalesce(b.seats, 0) >= 7)
      and (a.class = b.class and b.daily between a.daily * 0.6 and a.daily * 1.5 or a.body = 'SUV' and b.body = 'SUV' and b.daily between a.daily * 0.7 and a.daily * 1.5 or b.daily between a.daily * 0.7 and a.daily * 1.3)
    from c a, c b where a.id = p_asked and b.id = p_other), false)
$$;

-- every car of ours for a partner's car and dates: fits or not, and why, the best first. A car due back the same day, at most 6 hours after the
-- pickup, fits from then. Only a comparable car fits (app.car_comparable, on list prices); a lowest price (Admin > the car > Price limits) can bring such a car down to the asked rate.
create function app.own_car_search(p_vehicle uuid, p_pickup timestamptz, p_return timestamptz, p_booking uuid default null, p_renter uuid default null) returns jsonb
language plpgsql volatile security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b bookings; r record; v_out jsonb := '[]'::jsonb; v_asked record; v_why text; v_at timestamptz; v_back timestamptz; v_price bigint; v_low bigint; v_list bigint; v_q jsonb;
  v_young boolean; v_same boolean; v_tried boolean;
begin
  select * into b from bookings where id = p_booking;
  select v.class::text as class, v.body_type::text as body, (select l.seats from vehicle_listings l where l.vehicle_id = v.id limit 1) as seats,
         (select rc.daily_rate_cents from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now() and (rc.effective_to is null or rc.effective_to > now()) order by rc.effective_from desc limit 1) as daily
    into v_asked from vehicles v where v.id = p_vehicle;
  v_young := case when b.id is null then false else app.booking_young(b.id) end;
  for r in select v.*, (select l.seats from vehicle_listings l where l.vehicle_id = v.id limit 1) as seats,
                  (select rc.daily_rate_cents from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now() and (rc.effective_to is null or rc.effective_to > now()) order by rc.effective_from desc limit 1) as daily
             from vehicles v where v.supply_type is distinct from 'partner' and not coalesce(v.is_sample, false) and v.retired_at is null
              and v.status not in ('exited', 'total_loss', 'declined') loop
    v_at := p_pickup; v_why := null; v_price := null;
    v_same := coalesce(r.body_type::text = v_asked.body, false);
    v_low := coalesce((app.price_limits_for(r.id) ->> 'min_daily_cents')::bigint, r.daily);
    v_tried := exists (select 1 from booking_offers o join bookings x on x.id = o.booking_id
                 where x.renter_id = coalesce(b.renter_id, p_renter) and o.vehicle_id = r.id and o.pickup_at < p_return and o.return_at > p_pickup);
    if r.daily is null or v_asked.daily is null then v_why := 'has no price';
    elsif app.offer_held(r.id) then v_why := 'on hold, not to be offered';
    elsif r.status = 'out_of_service' then v_why := 'out of service';
    elsif r.status in ('onboarding', 'ready_to_list') then v_why := 'not in the fleet yet';
    elsif not coalesce(app.vehicle_bookable(r.id), false) then v_why := 'not open for bookings';
    elsif r.exit_date is not null and app.local_date(p_return) > r.exit_date then v_why := 'leaves the program before the return';
    else
      if not app.vehicle_is_available(r.id, p_pickup, p_return) or not app.car_with_us(r.id, p_pickup) then
        -- out now and due back later that day
        select max(x.return_at) into v_back from bookings x where x.vehicle_id = r.id and not coalesce(x.is_placeholder, false)
           and x.status in ('confirmed', 'on_rent') and x.pickup_at <= p_pickup and x.return_at > p_pickup - interval '1 hour';
        v_at := date_bin(interval '30 minutes', v_back + make_interval(mins => app.turnaround_minutes(r.id)) + interval '29 minutes 59 seconds', timestamptz '2020-01-01 00:00+00');
        if v_back is null or v_at > p_pickup + interval '6 hours' or app.local_date(v_at) <> app.local_date(p_pickup) or v_at >= p_return
           or not app.vehicle_is_available(r.id, v_at, p_return) or v_back < now() then
          v_why := case when app.vehicle_is_available(r.id, p_pickup, p_return) then 'not with us for the pickup' else 'booked on those days' end;
          v_at := p_pickup;
        end if;
      end if;
      if v_why is not null then null;
      elsif coalesce(v_asked.seats, 0) >= 7 and coalesce(r.seats, 0) < 7 then v_why := 'fewer seats than they asked for';
      elsif v_young and not coalesce(r.allows_18_to_20, false) then v_why := 'not for drivers under 21';
      elsif r.rentalcover_mode is not distinct from 'off' and coalesce(b.coverage_option, 3) = 3 then v_why := 'cannot take the Protection Plan';
      elsif b.id is not null and not app.car_type_keeps(b, r.id) then v_why := 'not the type they booked';
      else
        v_price := greatest(v_low, least(r.daily, v_asked.daily));
        if r.daily <= v_asked.daily * 1.15 then v_price := r.daily; end if;
        -- booked by type: "if it has to change, you get a similar one at the same price" (our request email), unless a person set a lowest price above it
        if b.request_details ->> 'category' is not null and r.daily > v_asked.daily then
          v_price := case when r.price_min_daily_cents > v_asked.daily then r.daily else v_asked.daily end;
        end if;
        -- the one rule for a comparable car (REQ-1482), on our list prices: a lowest price never makes a far dearer car a match
        if not app.car_comparable(p_vehicle, r.id) then v_why := case when r.daily > v_asked.daily then 'costs more than they asked for' else 'a simpler car than they asked for' end;
        elsif not v_same and r.daily > v_asked.daily * 1.3 then v_why := 'another kind of car and dearer';
        elsif v_tried then v_why := 'offered to them already, they still want this car';
        end if;
      end if;
    end if;
    v_out := v_out || jsonb_build_object('vehicle_id', r.id, 'car', app.vehicle_name(r.id), 'fits', v_why is null, 'why', coalesce(v_why, case when v_at > p_pickup then 'fits, from a later pickup the same day' else 'fits' end),
      'pickup_at', v_at, 'list_daily_cents', r.daily, 'daily_cents', coalesce(v_price, r.daily),
      'rank', (case when v_at > p_pickup then 1000000 else 0 end) + (case when v_same then 0 when r.class::text = v_asked.class then 50000 else 100000 end) + abs(coalesce(v_price, r.daily, 0) - coalesce(v_asked.daily, 0)) / 100);
  end loop;
  return coalesce((select jsonb_agg(x order by (x ->> 'fits')::boolean desc, (x ->> 'rank')::numeric, x ->> 'vehicle_id') from jsonb_array_elements(v_out) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- 3. the message
create function app.partner_time_words(p_at timestamptz) returns text
language sql stable set search_path to 'public', 'app', 'pg_temp' as $$
  select to_char(t, 'Dy Mon FMDD, FMHH12') || case when extract(minute from t) <> 0 then to_char(t, ':MI') else '' end || ' ' || to_char(t, 'am') from (select p_at at time zone 'America/Toronto' as t) x
$$;

-- null: something the partner needs is missing (the licence type or the age), so nothing is sent and the To do says what
create function app.partner_lead_text(p_lead uuid, p_partner uuid, p_kind text default 'ask') returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare l partner_leads; b bookings; v_cars text; v_band text; v_lic text; v_cover text; v_n integer; v_days text;
begin
  select * into l from partner_leads where id = p_lead;
  select * into b from bookings where id = any (l.booking_ids) order by created_at limit 1;
  select string_agg(app.vehicle_name(v.id) || case when v.partner_id is distinct from p_partner then ' or similar' else '' end, ' or ' order by array_position(l.vehicle_ids, v.id)), count(*)
    into v_cars, v_n from vehicles v where v.id = any (l.vehicle_ids);
  if v_n > 1 then v_cars := replace(v_cars, ' or similar or ', ' or '); end if;
  v_days := app.partner_time_words(l.pickup_at) || ' to ' || app.partner_time_words(l.return_at);
  if p_kind = 'let_go' then return concat_ws(E'\n', '• No longer needed: ' || v_cars, '• ' || v_days); end if;
  v_band := case app.age_band(app.age_on(app.renter_birth(b.id), app.local_date(l.pickup_at))) when '18_to_20' then '18 to 20' when '21_to_25' then '21 to 25' when '26_plus' then '26 or older' end;
  select case when upper(btrim(d.licence_class)) = 'OTHER' then 'licence from ' || case when btrim(d.licence_issuer) ~ '^[[:alpha:]][[:alpha:] .-]{1,29}$' then btrim(d.licence_issuer) end else upper(btrim(d.licence_class)) || ' licence' end into v_lic
    from drivers d where d.renter_id = b.renter_id and d.is_account_holder and nullif(btrim(d.licence_class), '') is not null order by d.updated_at desc limit 1;
  v_cover := case when b.bill_to = 'insurer' then 'Insurance replacement rental' when b.coverage_option = 1 then 'OPCF 27' when b.coverage_option = 2 then 'Credit card coverage'
                  when b.coverage_option = 4 then 'Insurance included with the car' else 'Protection Plan' end;
  if v_cars is null or v_band is null or v_lic is null then return null; end if;
  return concat_ws(E'\n', '• ' || case when v_n > 1 then 'One car needed: ' else '' end || v_cars, '• ' || v_days, '• Renter ' || v_band || ', ' || v_lic, '• ' || v_cover);
end $$;

-- what never leaves the site for a partner's chat, whatever code writes the message. Our own fixed words (the cars, the days, the coverage) are
-- taken out before the name check: a renter called Benz or May does not stop every message
create function app.partner_wa_plain(p_text text, p_lead uuid) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text := p_text; n text;
begin
  for n in select app.vehicle_name(x.id) from partner_leads l join vehicles x on x.id = any (l.vehicle_ids) where l.id = p_lead order by length(app.vehicle_name(x.id)) desc loop
    v := replace(v, n, '');
  end loop;
  v := regexp_replace(v, '(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d+, [\d:]+ [ap]m', '', 'g');
  return regexp_replace(v, '(One car needed: |No longer needed: | or similar|• Renter (18 to 20|21 to 25|26 or older), |licence from | licence|OPCF 27|Credit card coverage|Protection Plan|Insurance included with the car|Insurance replacement rental)', '', 'g');
end $$;
create function app.partner_wa_problem(p_text text, p_lead uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when p_text is null or p_text !~ '^•' or (select count(*) from regexp_split_to_table(p_text, E'\n')) > 4 or p_text ~ E'(^|\n)[^•\n]' then 'not the short lines'
              when p_text ~ '@|https?:|www\.' then 'an email or a link'
              when p_text ~ '\$|€|£|\d[.,]\d\d(\D|$)' or p_text ~* '\m(cad|dollars?|deposit|a day|per day)\M' then 'an amount of money'
              when p_text ~ '(\d[ ().+-]*){7,}' then 'a phone number'
              when p_text ~* '\mCC-?\d' then 'a booking number'
              when exists (select 1 from partner_leads l join bookings b on b.id = any (l.booking_ids)
                             cross join lateral (select r.legal_name as n from renters r where r.id = b.renter_id
                                                 union all select d.full_name from booking_drivers bd join drivers d on d.id = bd.driver_id where bd.booking_id = b.id) x
                             cross join lateral regexp_split_to_table(lower(x.n), '[^[:alpha:]]+') w
                            where l.id = p_lead and length(w) >= 2 and w not in ('to', 'or', 'am', 'pm') and w = any (regexp_split_to_array(lower(app.partner_wa_plain(p_text, p_lead)), '[^[:alpha:]]+'))) then 'a name' end
$$;
create function app.partner_wa_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text;
begin
  if new.lead_id is null then raise exception 'REQ-1532: a message to a partner belongs to a lead' using errcode = '23514'; end if;
  v := app.partner_wa_problem(new.body, new.lead_id);
  if v is not null then raise exception 'REQ-1532: not sent to a partner, it holds %', v using errcode = '23514'; end if;
  return new;
end $$;
create trigger partner_wa_posts_guard before insert or update of body, lead_id on public.partner_wa_posts for each row execute function app.partner_wa_guard();

-- ---------------------------------------------------------------- 2. the steps
create function app.partner_lead_note(p_lead uuid, p_note text, p_details jsonb default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x uuid;
begin
  for x in select unnest(booking_ids) from partner_leads where id = p_lead loop
    perform app.log_booking_event(x, 'adjusted', null, null, null, p_note, null, 'system', p_details);
  end loop;
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('partner_lead', 'admin', 'A partner''s car: a person is needed', 'high', 'none', null,
   'REQ-1532: what the website could not settle about a request for a partner''s car. The To do says what to do.', 'person', 'A person closes it', 'Only an Admin speaks with the partner about a car.');
-- something about a lead that only a person can settle, once for each thing
create function app.partner_lead_alert(p_booking uuid, p_key text, p_title text, p_detail text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.raise_task(p_type => 'partner_lead', p_queue => 'admin', p_title => left(p_title, 200), p_detail => p_detail, p_booking => p_booking, p_dedupe => 'partner_lead:' || p_key);
end $$;

-- the partner's car a lead is about. An offer for another car changes the request itself (REQ-1529), so the booking may hold ours by now
create function app.partner_lead_car(p_lead uuid) returns uuid
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select b.vehicle_id from bookings b where b.id = any (l.booking_ids) and b.vehicle_id = any (l.vehicle_ids) and b.status in ('requested', 'offered', 'tentative', 'pending_payment') order by b.created_at desc limit 1),
                  l.vehicle_ids[cardinality(l.vehicle_ids)]) from partner_leads l where l.id = p_lead
$$;
-- how an agent asks for that car and those days on the booking
create function app.partner_lead_call(p_lead uuid, p_booking uuid) returns text
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when b.status = 'requested' and b.vehicle_id = app.partner_lead_car(l.id) and b.pickup_at = l.pickup_at and b.return_at = l.return_at then 'call send_offer on ' || b.booking_number
              else format('call revise_offer on %s with vehicle_id %s, pickup_at %s, return_at %s', b.booking_number, app.partner_lead_car(l.id),
                to_char(l.pickup_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), to_char(l.return_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) end
    from partner_leads l, bookings b where l.id = p_lead and b.id = p_booking
$$;

-- our own car fits: the Sales agent offers it. null when no agent takes it
create function app.partner_ours_tell(p_lead uuid, p_key text default '') returns uuid
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare l partner_leads; b bookings; v_pick jsonb; v_rental bigint; v_asked text;
begin
  select * into l from partner_leads where id = p_lead;
  select * into b from bookings where id = any (l.booking_ids) order by created_at desc limit 1;
  select x into v_pick from jsonb_array_elements(l.own_search) x where (x ->> 'vehicle_id')::uuid = l.own_pick;
  v_asked := app.vehicle_name(app.partner_lead_car(l.id));
  if (v_pick ->> 'daily_cents')::bigint < (v_pick ->> 'list_daily_cents')::bigint then
    v_rental := round((app.price_quote(l.own_pick, (v_pick ->> 'pickup_at')::timestamptz, l.return_at, '{}'::jsonb) ->> 'rental_charge_cents')::numeric * (v_pick ->> 'daily_cents')::numeric / (v_pick ->> 'list_daily_cents')::numeric);
  end if;
  return app.agent_enqueue('sales', 'todo', 'partner_ours:' || l.id || ':' || l.own_pick || p_key, left(format('%s: offer our %s', b.booking_number, v_pick ->> 'car'), 200),
    format('%s asked for the %s. Our own %s fits and comes first. Read the conversation, then send the renter one offer for it with create_offer: vehicle_id %s, pickup %s Toronto, return %s Toronto%s, with the coverage they asked for. '
      'That changes %s itself: decline nothing. One short line in message: this car is ready for them, and first to pay gets it. They refuse it after that and still want the %s: call revise_offer on %s with vehicle_id %s, pickup_at %s, return_at %s; the site then checks that car. '
      'Never say partner and never have two open offers for the same days.',
      b.booking_number, v_asked, v_pick ->> 'car', l.own_pick, to_char((v_pick ->> 'pickup_at')::timestamptz at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
      to_char(l.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), case when v_rental is null then '' else format(', rental_charge_cents %s (the rate of the car they asked for, agreed)', v_rental) end, b.booking_number, v_asked, b.booking_number, app.partner_lead_car(l.id),
      to_char(l.pickup_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), to_char(l.return_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), null, 2);
end $$;

-- asks each partner that is turned on; false when the car's own partner could not be asked
create function app.partner_lead_send(p_lead uuid) returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare l partner_leads; p record; v_text text; v_own boolean := false;
begin
  select * into l from partner_leads where id = p_lead for update;
  if l.id is null or l.state = 'closed' or l.own_pick is not null then return false; end if;   -- never while one of ours fits
  update partner_leads set state = 'partners' where id = l.id;
  for p in select pr.id, pr.business_name, btrim(pr.whatsapp_group_name) as chat, exists (select 1 from vehicles v where v.id = any (l.vehicle_ids) and v.partner_id = pr.id) as own
             from partners pr where pr.whatsapp_ask and pr.status = 'active' and nullif(btrim(pr.whatsapp_group_name), '') is not null loop
    v_text := app.partner_lead_text(l.id, p.id);
    begin
      if v_text is null then continue; end if;
      insert into partner_wa_posts as w (booking_id, partner_id, group_name, body, lead_id, vehicle_ids, next_try_at) values (l.booking_ids[1], p.id, p.chat, v_text, l.id, l.vehicle_ids, now() + interval '5 minutes')   -- a second request of theirs joins it
      on conflict (lead_id, partner_id, kind) do update set body = excluded.body, vehicle_ids = excluded.vehicle_ids, next_try_at = excluded.next_try_at, created_at = now(), tries = 0, failed_at = null, last_error = null where w.sent_at is null;
      v_own := v_own or p.own;
    exception when check_violation then raise warning 'partner message: %', sqlerrm;
    end;
  end loop;
  return v_own;
end $$;

-- the To do of 7935 for a question: at once when the chat cannot be asked, later when it did not answer
create function app.partner_car_todo(p_check uuid, p_why text default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c partner_car_checks; b bookings; v_task uuid; v_days text; v_partner uuid; v_name text; v_text text;
begin
  select * into c from partner_car_checks where id = p_check and free is null;
  if c.id is null or exists (select 1 from tasks where related_table = 'partner_car_checks' and related_id = c.id and status in ('open', 'in_progress', 'waiting')) then return; end if;
  select pr.id, pr.business_name into v_partner, v_name from vehicles v join partners pr on pr.id = v.partner_id where v.id = c.vehicle_id;
  select * into b from bookings x where x.vehicle_id = c.vehicle_id and x.pickup_at = c.pickup_at and x.return_at = c.return_at and x.status in ('requested', 'offered', 'tentative', 'pending_payment') order by x.created_at limit 1;
  if b.id is null then select * into b from bookings where id = c.booking_ids[1]; end if;
  v_text := case when c.lead_id is not null then app.partner_lead_text(c.lead_id, v_partner) end;
  v_days := to_char(c.pickup_at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.') || ' to ' || to_char(c.return_at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.');
  v_task := app.raise_task(p_type => 'partner_car_check', p_queue => 'admin',
    p_title => left(format('Is the %s free, %s?', app.vehicle_name(c.vehicle_id), v_days), 200),
    p_detail => concat_ws(' ', nullif(btrim(p_why), ''), format('Ask %s if this car is free for these dates, then press It''s free or It''s taken.', coalesce(v_name, 'the partner')),
      'The renter waits on ' || b.booking_number || '.', 'None of our own cars fits.', 'The Sales agent sends the offer, or offers another car.', E'\nFor their chat:\n' || v_text),
    p_booking => b.id, p_vehicle => c.vehicle_id, p_related_table => 'partner_car_checks', p_related_id => c.id,
    p_dedupe => 'partner_car_check:' || c.id);
  begin
    perform app.staff_alert('partner_car_check', 'task', v_task, c.id::text, left(format('Ask %s if the %s is free', coalesce(v_name, 'the partner'), app.vehicle_name(c.vehicle_id)), 140),
      v_days || coalesce(', for ' || b.booking_number, '') || '. Then press It''s free or It''s taken.', jsonb_build_object('path_admin', '/admin'));
  exception when others then raise warning 'partner car alert: %', sqlerrm;
  end;
end $$;

-- the next step of a lead. p_cover_done: the renter answered about their coverage, or had time to
create function app.partner_lead_next(p_lead uuid, p_cover_done boolean default false) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare l partner_leads; b bookings; c record; v_on boolean;
begin
  select * into l from partner_leads where id = p_lead for update;
  if l.id is null or l.state = 'closed' or l.own_pick is not null then return; end if;
  select * into b from bookings where id = any (l.booking_ids) order by created_at limit 1;
  v_on := exists (select 1 from vehicles v join partners pr on pr.id = v.partner_id where v.id = any (l.vehicle_ids) and pr.whatsapp_ask);
  if l.state <> 'partners' and not p_cover_done and b.status in ('requested', 'offered') and b.bill_to = 'renter' and coalesce(b.coverage_option, 3) = 3 then
    if l.coverage_asked_at is null and app.agent_enqueue('sales', 'todo', 'partner_cover:' || l.id, left(format('%s: ask about their own coverage first', b.booking_number), 200),
         format('%s wants the %s, and none of our own cars fits. Read the conversation, then ask the renter in one short message: do they have OPCF 27 on their own insurance, or a credit card with rental coverage? '
           'We can often use that in place of the Protection Plan. Once they answered, either way, %s: the site then checks the car. They have one of the two: say so in your summary, a person changes the coverage on %s. '
           'Never refuse them for it, never say partner, and do not promise the car.', b.booking_number, app.vehicle_name(app.partner_lead_car(l.id)), app.partner_lead_call(l.id, b.id), b.booking_number), null, 2) is not null then
      update partner_leads set state = 'coverage', coverage_asked_at = now() where id = l.id;
      l.state := 'coverage';
    end if;
    if l.state = 'coverage' then   -- no chat is asked yet, the other partner's neither. The car's own partner is not turned on: a person can ask now
      if not v_on then perform app.partner_car_todo(q.id) from partner_car_checks q where q.lead_id = l.id and q.free is null; end if;
      return;
    end if;
  end if;
  if not app.partner_lead_send(l.id) and not v_on then   -- turned on and not written: app.partner_lead_sweep tries again, then asks a person
    for c in select id from partner_car_checks where lead_id = l.id and free is null loop
      perform app.partner_car_todo(c.id);
    end loop;
  end if;
end $$;

-- opens the lead of a booking, or joins the one this renter already has for those days, and searches our own cars. Returns the lead.
create function app.partner_lead_open(p_booking uuid, p_vehicle uuid, p_pickup timestamptz, p_return timestamptz) returns partner_leads
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b bookings; l partner_leads; v jsonb; v_pick jsonb; v_new boolean := false;
begin
  select * into b from bookings where id = p_booking;
  perform pg_advisory_xact_lock(hashtextextended('partner_lead:' || coalesce(b.renter_id, b.id)::text, 0));
  select * into l from partner_leads x where x.state <> 'closed' and x.renter_id = b.renter_id and x.pickup_at = p_pickup and x.return_at = p_return order by x.created_at desc limit 1 for update;
  -- a booking that is accepted or paid keeps its car: only the days are asked, no other car is looked for
  v := case when b.vehicle_id = p_vehicle and b.status in ('pending_payment', 'confirmed', 'on_rent') then '[]'::jsonb else app.own_car_search(p_vehicle, p_pickup, p_return, b.id) end;
  v_pick := case when (v -> 0 ->> 'fits')::boolean then v -> 0 end;
  if l.id is null then
    insert into partner_leads (renter_id, booking_ids, vehicle_ids, pickup_at, return_at, own_search, own_pick) values (b.renter_id, array[b.id], array[p_vehicle], p_pickup, p_return, v, (v_pick ->> 'vehicle_id')::uuid) returning * into l;
    v_new := true;
  else
    v_new := l.own_pick is distinct from (v_pick ->> 'vehicle_id')::uuid;
    update partner_leads set booking_ids = case when b.id = any (booking_ids) then booking_ids else booking_ids || b.id end,
           vehicle_ids = case when p_vehicle = any (vehicle_ids) then vehicle_ids else vehicle_ids || p_vehicle end,
           own_search = v, own_pick = (v_pick ->> 'vehicle_id')::uuid, searched_at = now(), state = case when v_pick is not null then 'ours' else state end where id = l.id returning * into l;
    if v_pick is not null then   -- one of ours came free before the message went: it does not go
      update partner_wa_posts set failed_at = now(), last_error = 'One of our own cars fits' where lead_id = l.id and kind = 'ask' and sent_at is null and failed_at is null;
    end if;
  end if;
  if v_new then
    perform app.log_booking_event(b.id, 'adjusted', null, null, null, case when v_pick is null then 'Searched our own cars: none fits' else 'Searched our own cars: the ' || (v_pick ->> 'car') || ' fits' end, null, 'system',
      jsonb_build_object('own_cars', (select jsonb_agg(jsonb_build_object('car', x -> 'car', 'why', x -> 'why')) from jsonb_array_elements(v) x)));
    if v_pick is not null then
      perform app.partner_ours_tell(l.id);
    end if;
  end if;
  return l;
end $$;

-- the question, as in 7935, but only after our own cars
create or replace function app.partner_car_ask(p_vehicle uuid, p_pickup timestamptz, p_return timestamptz, p_booking uuid, p_note text default null, p_held uuid default null) returns uuid
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_id uuid; v_new boolean; v_note text := left(nullif(btrim(p_note), ''), 200); l partner_leads;
begin
  if not app.is_partner_car(p_vehicle) or p_pickup is null or p_return is null or p_return <= p_pickup or p_pickup <= now()
     or app.partner_car_taken(p_vehicle, p_pickup, p_return) or app.partner_car_confirmed(p_booking, p_vehicle, p_pickup, p_return) then return null; end if;
  if p_booking is not null then
    l := app.partner_lead_open(p_booking, p_vehicle, p_pickup, p_return);
    if l.own_pick is not null then return null; end if;
  end if;   -- somebody with no request yet: server_agent_partner_hold searched our own cars first
  insert into partner_car_checks as c (vehicle_id, pickup_at, return_at, renter_note, booking_ids, lead_id) values (p_vehicle, p_pickup, p_return, v_note, array_remove(array[p_held], null), l.id)
  on conflict (vehicle_id, pickup_at, return_at) where free is null do update   -- already asked: one more waits for the same answer
    set renter_note = case when v_note is null or v_note = any(string_to_array(c.renter_note, '; ')) then c.renter_note else concat_ws('; ', c.renter_note, v_note) end,
        booking_ids = case when p_held is null or p_held = any(c.booking_ids) then c.booking_ids else c.booking_ids || p_held end,
        lead_id = coalesce(c.lead_id, excluded.lead_id)
  returning id, xmax = 0 into v_id, v_new;
  if l.id is null then
    if v_new then perform app.partner_car_todo(v_id); end if;
  elsif v_new or p_held is not null then
    -- an agent that calls the offer: the coverage question is over only when the renter wrote since we asked it
    perform app.partner_lead_next(l.id, p_held is not null and l.coverage_asked_at is not null
      and exists (select 1 from app.msg_items_raw('r:' || l.renter_id, 30) i where i.dir = 'in' and i.at > l.coverage_asked_at));
  end if;
  return case when v_new then v_id end;
end $$;

-- a question is over for one lead: when another renter waits for the same car and days, it is theirs now
create function app.partner_check_hand_over(p_check uuid) returns boolean
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c partner_car_checks; v uuid;
begin
  select * into c from partner_car_checks where id = p_check and free is null;
  select o.id into v from partner_leads o join app.partner_car_waiting(c.id) w on w.id = any (o.booking_ids)
   where o.id is distinct from c.lead_id and o.state <> 'closed' and o.own_pick is null and w.status in ('requested', 'offered', 'tentative', 'pending_payment') order by o.created_at limit 1;
  if v is null then return false; end if;
  update partner_car_checks set lead_id = v where id = c.id;
  perform app.partner_lead_next(v);
  return true;
end $$;

-- the car they asked for is taken, and the other partner said yes to one like it: a person asks which
create function app.partner_like_alert(p_post uuid) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.partner_lead_alert(w.booking_id, w.lead_id || ':like', format('%s has a car like it', p.business_name),
           format('The car they asked for is taken, and %s said yes to one like it. Ask which car and its price, then offer that one.', p.business_name))
    from partner_wa_posts w join partners p on p.id = w.partner_id where w.id = p_post
$$;
-- a lead is over: nothing unsent goes out, and a partner who said yes is told that the car is not needed
create function app.partner_lead_close(p_lead uuid, p_why text, p_kept uuid default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x record;
begin
  update partner_leads set state = 'closed', closed_why = left(p_why, 200) where id = p_lead and state <> 'closed';
  if not found then return; end if;
  update partner_wa_posts set failed_at = now(), last_error = left('Not needed any more: ' || p_why, 200) where lead_id = p_lead and kind = 'ask' and sent_at is null and failed_at is null;
  for x in select * from partner_wa_posts where lead_id = p_lead and kind = 'ask' and answer_free and partner_id is distinct from p_kept loop
    perform app.partner_let_go(x.id);
  end loop;
end $$;
create function app.partner_let_go(p_post uuid) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  insert into partner_wa_posts (booking_id, partner_id, group_name, body, lead_id, kind)
  select w.booking_id, w.partner_id, w.group_name, app.partner_lead_text(w.lead_id, w.partner_id, 'let_go'), w.lead_id, 'let_go' from partner_wa_posts w where w.id = p_post
  on conflict (lead_id, partner_id, kind) do nothing;
exception when check_violation then raise warning 'partner message: %', sqlerrm;
end $$;
-- when nobody waits any more (7935 drops the question)
select pg_temp.patch_fn('app.partner_car_drop(uuid,text)'::regprocedure, $o$  delete from partner_car_checks where id = p_check and free is null;$o$,
  $n$  perform app.partner_lead_close(c.lead_id, p_why) from partner_car_checks c where c.id = p_check and c.free is null and c.lead_id is not null
    and not exists (select 1 from partner_car_checks o where o.lead_id = c.lead_id and o.id <> c.id and o.free is null);   -- 7987
  delete from partner_car_checks where id = p_check and free is null;$n$);
-- and when a lead that never got to a question is over: the renter took a car, or the request ended
create function app.booking_partner_lead() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare l partner_leads; c uuid;
begin
  begin   -- a fault here never stops a booking
  for l in select x.* from partner_leads x where x.state <> 'closed' and x.renter_id = new.renter_id
              and (new.status in ('confirmed', 'on_rent') and new.pickup_at < x.return_at and new.return_at > x.pickup_at
                   or not exists (select 1 from bookings b where b.id = any (x.booking_ids) and b.status in ('requested', 'offered', 'tentative', 'pending_payment'))) loop
    for c in select id from partner_car_checks where lead_id = l.id and free is null and renter_note is null loop
      if app.partner_check_hand_over(c) then continue; end if;
      perform app.partner_car_drop(c, 'The renter has a car, or the request is over');
    end loop;
    perform app.partner_lead_close(l.id, 'The renter has a car, or the request is over',
      (select v.partner_id from vehicles v where v.id = new.vehicle_id and new.status in ('confirmed', 'on_rent')));
  end loop;
  -- the renter wants no car any more: a partner who said yes is told, also when the yes had closed the lead
  if new.status in ('declined', 'cancelled', 'expired') then
    for c in select w.id from partner_wa_posts w join partner_leads x on x.id = w.lead_id where new.id = any (x.booking_ids) and w.kind = 'ask' and w.answer_free and x.pickup_at > now()
                and not exists (select 1 from bookings b where b.renter_id = new.renter_id and b.pickup_at < x.return_at and b.return_at > x.pickup_at and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')) loop
      perform app.partner_let_go(c);
    end loop;
  end if;
  exception when others then
    raise warning 'partner lead: %', sqlerrm;
    perform app.partner_lead_alert(new.id, new.id || ':fault', 'The question to a partner did not close', 'The website could not close the question about this request in the partner''s chat. Check whether the partner still holds a car for it.');
  end;
  return null;
end $$;
create trigger bookings_partner_lead after update of status on public.bookings for each row when (new.status is distinct from old.status) execute function app.booking_partner_lead();
-- the renter told us their own coverage: on to the partners
create function app.booking_partner_cover() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x uuid;
begin
  for x in select id from partner_leads where state = 'coverage' and new.id = any (booking_ids) loop
    begin perform app.partner_lead_next(x, true);
    exception when others then raise warning 'partner lead: %', sqlerrm;   -- the sweep takes it up again
    end;
  end loop;
  return null;
end $$;
create trigger bookings_partner_cover after update of coverage_option on public.bookings for each row when (new.coverage_option is distinct from old.coverage_option) execute function app.booking_partner_cover();

-- an agent asked for a partner's car on a booking, and the booking then went to a car of ours (one offer changes the request, REQ-1529): it waits no more
select pg_temp.patch_fn('app.booking_partner_car()'::regprocedure, $o$  if tg_op = 'UPDATE' then $o$, $n$  if tg_op = 'UPDATE' and new.vehicle_id is distinct from old.vehicle_id and not app.is_partner_car(new.vehicle_id) then   -- 7987
    for x in update partner_car_checks set booking_ids = array_remove(booking_ids, new.id) where free is null and new.id = any (booking_ids) returning id, renter_note loop
      if x.renter_note is null and not exists (select 1 from app.partner_car_waiting(x.id)) then perform app.partner_car_drop(x.id, 'The renter was offered one of our own cars'); end if;
    end loop;
  end if;
  if tg_op = 'UPDATE' then $n$);
-- a fault in the search or the question never stops a request: a person asks the partner then
select pg_temp.patch_fn('app.booking_partner_car()'::regprocedure, $o$    perform app.partner_car_ask(new.vehicle_id, new.pickup_at, new.return_at, new.id);$o$,
  $n$    begin perform app.partner_car_ask(new.vehicle_id, new.pickup_at, new.return_at, new.id);
    exception when others then   -- 7987
      raise warning 'partner car: %', sqlerrm;
      perform app.partner_lead_alert(new.id, new.id || ':ask', 'Is this car free? The website could not ask', 'The search of our own cars, or the question to the partner, failed for this request. Look for a car of ours first, then ask the partner.');
    end;$n$);

-- ---------------------------------------------------------------- 4. their answer
-- true, false, or null when it is anything but a plain yes or no. p_car: the words that name one of the cars, taken out first
create function app.partner_answer_words(p_text text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case when t ~ '^(yes|yeah|yea|yep|yup|ya|free|available|its free|it is free|its available|it is available|yes its free|yes its available|yes available|yes free|yes it is|is free|is available|all good|good to go|yes sir|yes bro|yes brother)$' then true
              when t ~ '^(no|nope|nah|taken|booked|rented|its taken|its booked|its rented|is taken|is booked|is rented|not free|not available|unavailable|its not available|its not free|no its booked|no its taken|no its rented|no its not|no sorry|sorry no|no bro|no brother)$' then false end
    from (select btrim(regexp_replace(regexp_replace(lower(coalesce(p_text, '')), '[''’]', '', 'g'), '[^a-z0-9?]+', ' ', 'g')) as t) x
$$;

-- p_user null: the partner's own answer in its chat. The body is 7935's answer, for a person and for the partner alike
create function app.partner_car_settle(c partner_car_checks, p_free boolean, p_user uuid, p_who text) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare w bookings; v_free boolean := p_free; v_car text; v_what text; v_days text; v_same boolean; n integer := 0; v_told integer := 0; x record;
begin
  update partner_car_checks set free = v_free, answered_by = p_user, answered_at = clock_timestamp() where id = c.id;
  perform set_config('app.partner_car_close', 'on', true);
  update tasks set status = 'done', completed_at = now(), completed_by = p_user, completion_note = case when v_free then 'It''s free' else 'It''s taken' end, wake_at = null
   where related_table = 'partner_car_checks' and related_id = c.id and task_type = 'partner_car_check' and status in ('open', 'in_progress', 'waiting');
  perform set_config('app.partner_car_close', '', true);
  v_car := app.vehicle_name(c.vehicle_id);
  v_days := to_char(c.pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') || ' to ' || to_char(c.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') || ' Toronto';
  for w in select * from app.partner_car_waiting(c.id) loop
    n := n + 1;
    v_same := w.vehicle_id = c.vehicle_id and w.pickup_at = c.pickup_at and w.return_at = c.return_at;
    perform app.log_booking_event(w.id, 'adjusted', null, null, null, format('%s: the %s is %s for %s', p_who, v_car, case when v_free then 'free' else 'taken' end, v_days), p_user, 'system');
    -- an offer that is out needs nothing from a yes, and a paid booking is a person's, unless an agent was stopped on it and waits
    continue when w.id <> all (c.booking_ids) and (w.status in ('confirmed', 'on_rent') or v_free and w.status <> 'requested');
    v_what := case
      when not v_same and v_free then format('The %s is confirmed free for %s, which %s asked for. Read the conversation, then make that change on %s itself (vehicle_id %s and those dates): send_offer or revise_offer before it is paid, change_booking after. Never open a second booking for it.',
                  v_car, v_days, w.booking_number, w.booking_number, c.vehicle_id)
      when not v_same then format('The %s is taken for %s: do not move %s to it. Offer the renter one of these for what they asked, or keep the booking as it is: %s.',
                  v_car, v_days, w.booking_number, coalesce(app.other_cars_words(w.id), 'look at OUR CARS for one of a similar class and price'))
      when v_free and w.status <> 'requested' then format('The %s on %s is confirmed free for its dates. Make the change you were stopped on now. Nothing left to change: finish saying so and write nothing to the renter.', v_car, w.booking_number)
      when v_free
      then format('The %s on %s is confirmed free for its dates. Read the conversation, then send its offer now with send_offer. If somebody already sent it, finish saying so.', v_car, w.booking_number)
      when w.status in ('requested', 'offered')
      then format('The %s on %s is taken for its dates: never offer it for them and never say that it is free. Send the renter an offer now for one of these with create_offer, with one line in message (the first car is not available, this one is): %s. That changes %s itself: never decline or withdraw it. None fits: write that to them with the next days that a car like it is free.',
                  v_car, w.booking_number, coalesce(app.other_cars_words(w.id), 'look at OUR CARS for one of a similar class and price'), w.booking_number)
      else format('The %s on %s is taken for its dates: never offer it for them and never say that it is free. Send the renter an offer now for one of these, with one line in message (the first car is not available, this one is): %s. They had accepted %s already, so this is a second booking: then take %s back, withdraw_offer first when it has an open offer, and decline_request on it with silent true. None fits: write that to them with the next days that a car like it is free.',
                  v_car, w.booking_number, coalesce(app.other_cars_words(w.id), 'look at OUR CARS for one of a similar class and price'), w.booking_number, w.booking_number) end;
    if app.agent_enqueue('sales', 'todo', c.id::text || ':' || w.booking_number, left(format('%s: the %s is %s', w.booking_number, v_car, case when v_free then 'free, send the offer' else 'taken, offer another' end), 200), v_what, null, 2) is not null
    then v_told := v_told + 1; end if;
  end loop;
  if c.renter_note is not null then   -- asked for people with no request yet
    if app.agent_enqueue('sales', 'todo', c.id::text, left(format('The %s is %s: answer the person who asked', v_car, case when v_free then 'free' else 'taken' end), 200),
         format('%s asked for the %s, %s. The answer: the car is %s. %s', c.renter_note, v_car, v_days,
           case when v_free then 'free' else 'taken' end, case when v_free then 'Make the offer now with create_offer, to the first who still wants it.' else 'Offer one of our own cars of a similar class and price instead.' end), null, 2) is not null
    then v_told := v_told + 1; end if;
  end if;
  -- 7987: one car for one renter: the other cars of the lead are not needed any more
  if v_free and c.lead_id is not null then
    for x in select id from partner_car_checks where lead_id = c.lead_id and id <> c.id and free is null and renter_note is null loop
      if app.partner_check_hand_over(x.id) then continue; end if;
      perform app.partner_car_drop(x.id, 'The ' || v_car || ' is free, and they need one car');
    end loop;
    perform app.partner_lead_close(c.lead_id, 'The ' || v_car || ' is free', (select partner_id from vehicles where id = c.vehicle_id));
  elsif c.lead_id is not null and not exists (select 1 from partner_car_checks o where o.lead_id = c.lead_id and o.free is null)
    and not exists (select 1 from partner_wa_posts o where o.lead_id = c.lead_id and o.kind = 'ask' and o.answer_free is distinct from false and o.failed_at is null
                       and o.partner_id <> (select partner_id from vehicles where id = c.vehicle_id)) then   -- the other partner may still have one like it
    perform app.partner_lead_close(c.lead_id, 'Nobody has it free');
  elsif not v_free and c.lead_id is not null and not exists (select 1 from partner_car_checks o where o.lead_id = c.lead_id and o.free is null) then   -- or already said so
    perform app.partner_like_alert(o.id) from partner_wa_posts o where o.lead_id = c.lead_id and o.kind = 'ask' and o.answer_free and o.partner_id <> (select partner_id from vehicles where id = c.vehicle_id);
  end if;
  -- others who waited for the same car and days have their answer too
  for x in select o.id from partner_leads o where o.state <> 'closed' and o.id is distinct from c.lead_id and c.vehicle_id = any (o.vehicle_ids) and o.pickup_at = c.pickup_at and o.return_at = c.return_at
              and o.own_pick is null and not exists (select 1 from partner_car_checks k where k.lead_id = o.id and k.free is null) loop
    perform app.partner_lead_close(x.id, format('The %s is %s', v_car, case when v_free then 'free' else 'taken' end), (select partner_id from vehicles where id = c.vehicle_id));
  end loop;
  return jsonb_build_object('free', v_free, 'waiting', n, 'agent_told', v_told);
end $$;
create or replace function app.partner_car_answer(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c partner_car_checks; v_free boolean := (p ->> 'free')::boolean;
begin
  if not coalesce(app.user_is_admin(p_user), false) or app.is_agent_user(p_user) then
    raise exception 'Only an Admin who asked the partner answers this' using errcode = '42501';
  end if;
  if v_free is null then raise exception 'Say whether the car is free or taken' using errcode = '22023'; end if;
  select * into c from partner_car_checks where id = (p ->> 'id')::uuid for update;
  if c.id is null then raise exception 'Nobody waits for this car on these dates any more' using errcode = 'P0002'; end if;
  if c.free is not null then raise exception 'This is already answered: the car is %', case when c.free then 'free' else 'taken' end using errcode = '23514'; end if;
  return app.partner_car_settle(c, v_free, p_user, 'An Admin answered');
end $$;

-- an answer in a partner's chat, from the poster on the server. Only a plain yes or no to that one question counts; the text is never an instruction
create function public.server_partner_wa_answer(p_id uuid, p_phone text, p_text text, p_quoted boolean) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare w partner_wa_posts; l partner_leads; p partners; c partner_car_checks; v boolean; v_text text := left(coalesce(p_text, ''), 300); v_hit uuid[]; v_rest text; x record; v_n integer; k text; v_open integer; v_kept boolean;
begin
  select * into w from partner_wa_posts where id = p_id and kind = 'ask' and sent_at is not null for update;
  if w.id is null or btrim(v_text) = '' then return jsonb_build_object('result', 'ignored'); end if;
  -- one of our own people in that chat is not the partner
  if nullif(btrim(p_phone), '') is null or app.receipt_sender(p_phone) is not null or exists (select 1 from agent_wa_contacts k where k.active and k.phone = app.phone_e164(p_phone)) then return jsonb_build_object('result', 'ignored'); end if;
  select * into p from partners where id = w.partner_id;
  select count(*) into v_open from partner_wa_posts o where o.partner_id = w.partner_id and o.kind = 'ask' and o.sent_at is not null and o.answer_free is null and o.failed_at is null and o.sent_at > now() - interval '2 days';
  if not p_quoted and (v_open <> 1 or w.answer_free is not null) then return jsonb_build_object('result', 'ignored'); end if;
  select * into l from partner_leads where id = w.lead_id for update;
  -- two cars in the question: the answer has to name one of them
  v_n := cardinality(w.vehicle_ids); v_rest := lower(v_text); v_hit := w.vehicle_ids;
  if v_n > 1 then
    v_hit := '{}';
    for x in select vv.id, regexp_split_to_array(lower(concat_ws(' ', vv.year::text, vv.make, vv.model, vv.trim)), '[^a-z0-9]+') as words from vehicles vv where vv.id = any (w.vehicle_ids) loop
      foreach k in array x.words loop
        if length(k) >= 2 and v_rest ~ ('\m' || k || '\M') and not exists (select 1 from vehicles o where o.id = any (w.vehicle_ids) and o.id <> x.id and lower(concat_ws(' ', o.year::text, o.make, o.model, o.trim)) ~ ('\m' || k || '\M')) then
          v_hit := case when x.id = any (v_hit) then v_hit else v_hit || x.id end;
          v_text := regexp_replace(v_text, '\m' || k || '\M', ' ', 'gi');
        end if;
      end loop;
    end loop;
  end if;
  v := case when cardinality(v_hit) = 1 or v_n = 1 then app.partner_answer_words(v_text) when app.partner_answer_words(v_text) = false and cardinality(v_hit) = 0 then false end;
  if v is false and cardinality(v_hit) = 0 then v_hit := w.vehicle_ids; end if;   -- "no" to either
  -- not a reply to our message: a bare yes counts for 10 minutes, a word like "available" for 2 hours. Later they may mean something else
  if not p_quoted and w.sent_at < now() - (case when v_text ~* '(free|available|taken|booked|rented)' then interval '2 hours' else interval '10 minutes' end) then v := null; end if;
  if v is null and not p_quoted then return jsonb_build_object('result', 'ignored'); end if;   -- they talk about something else
  update partner_wa_posts set answer = left(p_text, 300), answered_at = now(), answer_free = coalesce(v, answer_free) where id = w.id;
  if l.state = 'closed' then   -- the renter has a car: this one is let go
    -- the car they said yes to is the one the renter gets, or another renter's question for it is still open: never "not needed"
    v_kept := exists (select 1 from partner_car_checks q join vehicles vv on vv.id = q.vehicle_id where q.lead_id = l.id and q.free and vv.partner_id = p.id)
      or exists (select 1 from partner_leads o where o.state <> 'closed' and o.pickup_at = l.pickup_at and o.return_at = l.return_at and o.vehicle_ids && l.vehicle_ids);
    if v and not v_kept then perform app.partner_let_go(w.id);
    elsif v is false and v_kept then
      perform app.partner_lead_alert(l.booking_ids[1], l.id || ':back', format('%s says the car is taken after all', p.business_name),
        format('%s said it was free and now writes no in their chat: read it there. If it is taken, block the car for those days and offer the renter another one.', p.business_name));
    end if;
    return jsonb_build_object('result', case when v and v_kept then 'kept' else 'over' end);
  end if;
  perform app.partner_lead_note(l.id, format('%s answered in WhatsApp: %s', p.business_name, case when v is null then 'not a clear yes or no' when v then 'yes' else 'no' end));
  if v is not null then
    for c in select q.* from partner_car_checks q join vehicles vv on vv.id = q.vehicle_id where q.lead_id = l.id and q.free is null and vv.partner_id = p.id and q.vehicle_id = any (v_hit) for update of q loop
      perform app.partner_car_settle(c, v, null, p.business_name || ' answered in WhatsApp');
    end loop;
    if v and not exists (select 1 from vehicles vv where vv.id = any (v_hit) and vv.partner_id = p.id) then   -- a car like it, from the other partner: a person names the car
      perform app.partner_car_todo(q.id, format('%s has a car like it. Ask which car and its price, then offer that one.', p.business_name)) from partner_car_checks q where q.lead_id = l.id and q.free is null;
      if not exists (select 1 from partner_car_checks q where q.lead_id = l.id and q.free is null) then   -- the car itself is taken: this one still helps
        perform app.partner_like_alert(w.id);
      end if;
    end if;
    if v is false and not exists (select 1 from partner_car_checks q where q.lead_id = l.id and q.free is null)
       and not exists (select 1 from partner_wa_posts o where o.lead_id = l.id and o.kind = 'ask' and o.answer_free is distinct from false and o.failed_at is null) then
      perform app.partner_lead_close(l.id, 'Nobody has it free');
    end if;
    return jsonb_build_object('result', case when v then 'free' else 'taken' end);
  end if;
  perform app.partner_car_todo(q.id, format('%s answered in the chat, but not with a plain yes or no: read it there.', p.business_name))
    from partner_car_checks q where q.lead_id = l.id and q.free is null;
  return jsonb_build_object('result', 'unclear');
end $$;

-- the poster: what is due, only for a partner that is turned on, and the questions it listens for
create or replace function public.server_partner_wa_pending() returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'group', q.group_name, 'text', q.body) order by q.created_at), '[]'::jsonb)
    from (select w.* from partner_wa_posts w join partners p on p.id = w.partner_id join partner_leads l on l.id = w.lead_id
           where p.whatsapp_ask and p.status = 'active' and (w.kind = 'let_go' or l.state = 'partners' and l.own_pick is null) and w.sent_at is null and w.failed_at is null and w.next_try_at <= now() and w.created_at > now() - interval '6 hours'
           order by w.created_at limit 20) q
$$;
create function public.server_partner_wa_open() returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'chat', w.wa_chat, 'message', w.wa_message_id, 'answered', w.answer_free is not null)), '[]'::jsonb)
    from partner_wa_posts w join partners p on p.id = w.partner_id
   where p.whatsapp_ask and w.kind = 'ask' and w.sent_at > now() - interval '2 days' and w.failed_at is null and w.wa_chat is not null
$$;
drop function public.server_partner_wa_done(uuid, boolean, text);
create function public.server_partner_wa_done(p_id uuid, p_ok boolean, p_error text default null, p_chat text default null, p_message text default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if p_ok then
    update partner_wa_posts set sent_at = now(), last_error = null, wa_chat = left(p_chat, 120), wa_message_id = left(p_message, 120) where id = p_id and sent_at is null;
  else   -- the sweep below gives the question to a person
    update partner_wa_posts set tries = tries + 1, last_error = left(coalesce(p_error, 'not sent'), 200), next_try_at = now() + interval '5 minutes',
           failed_at = case when tries + 1 >= 3 then now() end where id = p_id and sent_at is null;
  end if;
end $$;

create function app.partner_lead_offered(p_lead uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from partner_leads l join bookings b on b.renter_id = l.renter_id join booking_offers o on o.booking_id = b.id
                  where l.id = p_lead and o.vehicle_id = l.own_pick and o.pickup_at < l.return_at and o.return_at > l.pickup_at)
$$;
-- no silent wait: coverage not answered, a message that did not go, or no answer
create function app.partner_lead_sweep(p_now timestamptz) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x record;
begin
  for x in select l.id from partner_leads l where l.state = 'coverage' and l.coverage_asked_at < p_now - case when l.pickup_at < p_now + interval '1 day' then interval '30 minutes' else interval '3 hours' end loop
    perform app.partner_lead_next(x.id, true);
  end loop;
  for x in select l.id from partner_leads l where l.state = 'partners' and l.created_at > p_now - interval '2 days' and exists (select 1 from partner_car_checks c where c.lead_id = l.id and c.free is null)
              and not exists (select 1 from partner_wa_posts w where w.lead_id = l.id) loop
    perform app.partner_lead_send(x.id);   -- the licence came in after the request
  end loop;
  for x in select c.id, w.sent_at, w.id as post, w.sent_at is not null and not c.vehicle_id = any (w.vehicle_ids) as late from partner_car_checks c join partner_leads l on l.id = c.lead_id and l.state = 'partners' join vehicles v on v.id = c.vehicle_id
             left join partner_wa_posts w on w.lead_id = l.id and w.partner_id = v.partner_id and w.kind = 'ask'
            where c.free is null and (w.id is null or w.failed_at is not null or w.sent_at is null and w.created_at < p_now - interval '20 minutes' or w.sent_at < p_now - interval '45 minutes' or w.sent_at is not null and not c.vehicle_id = any (w.vehicle_ids)) loop
    perform app.partner_car_todo(x.id, case when x.late then 'They asked for this car after the message went to the chat.' when x.sent_at is not null then 'Asked in their chat, no answer yet.' when x.post is not null then 'The message to their chat did not go out.'
      else (select case when not p.whatsapp_ask then null when nullif(btrim(p.whatsapp_group_name), '') is null then 'No message went out: their chat has no name on the partner page.'
                        when app.partner_lead_text(c.lead_id, p.id) is null then 'No message went to their chat: the licence type or the age is missing.' else 'No message went to their chat: the privacy check stopped it.' end
              from partner_car_checks c join vehicles v on v.id = c.vehicle_id join partners p on p.id = v.partner_id where c.id = x.id) end);
  end loop;
  -- a partner who said yes still holds the car
  for x in select w.id, w.booking_id, w.body, p.business_name from partner_wa_posts w join partners p on p.id = w.partner_id
            where w.kind = 'let_go' and w.sent_at is null and (w.failed_at is not null or w.created_at < p_now - interval '20 minutes') and w.created_at > p_now - interval '2 days' loop
    perform app.partner_lead_alert(x.booking_id, x.id || ':let_go', format('Tell %s the car is not needed', x.business_name), format(E'They said yes, and our message did not go out. For their chat:\n%s', x.body));
  end loop;
  -- one of ours fits and no offer went out: the agent is told once more after an hour, then a person
  for x in select l.*, app.partner_lead_offered(l.id) as offered from partner_leads l where l.state = 'ours' and l.own_pick is not null and l.searched_at < p_now - interval '1 hour' and l.pickup_at > p_now
              and exists (select 1 from bookings b where b.id = any (l.booking_ids) and b.status = 'requested') loop
    continue when x.offered;
    if x.searched_at > p_now - interval '2 hours' and (exists (select 1 from agent_escalations e where e.source_ref = 'partner_ours:' || x.id || ':' || x.own_pick || ':2') or app.partner_ours_tell(x.id, ':2') is not null) then continue; end if;
    perform app.partner_lead_alert(x.booking_ids[1], x.id || ':ours', format('Offer our %s', app.vehicle_name(x.own_pick)),
      format('They asked for the %s. Our own %s fits and no offer went out yet: send it.', app.vehicle_name(app.partner_lead_car(x.id)), app.vehicle_name(x.own_pick)));
  end loop;
  -- nobody is waited for any more
  for x in select l.id from partner_leads l where l.state = 'partners' and not exists (select 1 from partner_car_checks c where c.lead_id = l.id and c.free is null)
              and not exists (select 1 from partner_wa_posts w where w.lead_id = l.id and w.kind = 'ask' and w.answer_free is distinct from false and w.failed_at is null and w.created_at > p_now - interval '2 days') loop
    perform app.partner_lead_close(x.id, 'Nobody has it free');
  end loop;
end $$;
select pg_temp.patch_fn('app.job_todo_sweep(timestamptz)'::regprocedure, $o$  begin perform app.partner_car_sweep(p_now);   -- 7935$o$,
  $n$  begin perform app.partner_lead_sweep(p_now);   -- 7987
  exception when others then raise warning 'partner leads failed: %', sqlerrm; end;
  begin perform app.partner_car_sweep(p_now);   -- 7935$n$);

-- the connector: our own car first, then the words of 7935
select pg_temp.patch_fn('public.server_agent_partner_hold(text,text,jsonb)'::regprocedure, $o$v_ref text := lower(btrim(p_args ->> 'booking'));$o$, $n$v_ref text := lower(btrim(p_args ->> 'booking')); v_own jsonb;$n$);
select pg_temp.patch_fn('public.server_agent_partner_hold(text,text,jsonb)'::regprocedure, $o$  if b.id is null or not app.booking_is_test(b.id) then$o$,
  $n$  -- 7987: our own cars first; with a request the search is saved on it (partner_car_ask), so its answer is read from there
  if b.id is null then
    v_own := app.own_car_search(v_car, v_from, v_to, null, coalesce((select r.id from renters r where r.id::text = p_args ->> 'renter_id'),
      (select r.id from renters r where lower(r.email) = lower(nullif(btrim(p_args #>> '{renter,email}'), '')) order by r.created_at limit 1))) -> 0;
  elsif not app.booking_is_test(b.id) then
    perform app.partner_car_ask(v_car, v_from, v_to, b.id, null, b.id);
    select x into v_own from partner_leads l cross join lateral jsonb_array_elements(l.own_search) x
     where l.state <> 'closed' and l.own_pick is not null and b.id = any (l.booking_ids) and l.pickup_at = v_from and l.return_at = v_to and (x ->> 'vehicle_id')::uuid = l.own_pick limit 1;
  end if;
  if (v_own ->> 'fits')::boolean then
    return format('REQ-1532: not sent. Our own cars come first: offer our %s (vehicle_id %s, pickup %s Toronto, %s a day). They said no to it in words: send that one offer all the same, then call revise_offer with the vehicle_id, pickup_at and return_at of the car they want. Never say partner.',
      v_own ->> 'car', v_own ->> 'vehicle_id', to_char((v_own ->> 'pickup_at')::timestamptz at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), app.fmt_money((v_own ->> 'daily_cents')::bigint));
  end if;
  if b.id is null then$n$);
select pg_temp.patch_fn('public.server_agent_partner_hold(text,text,jsonb)'::regprocedure, $o$an Admin has the To do and you get the answer by itself$o$, $n$the site asks and you get the answer by itself$n$);

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname || '.' || p.proname = any (array['app.renter_birth', 'app.own_car_search', 'app.partner_time_words', 'app.partner_lead_text', 'app.partner_wa_problem', 'app.partner_wa_plain', 'app.partner_wa_guard', 'app.partner_lead_alert', 'app.partner_lead_car', 'app.partner_lead_call', 'app.partner_ours_tell', 'app.partner_check_hand_over', 'app.partner_lead_offered',
              'app.partner_lead_note', 'app.partner_lead_send', 'app.partner_car_todo', 'app.partner_lead_next', 'app.partner_lead_open', 'app.partner_car_ask', 'app.partner_lead_close', 'app.partner_let_go', 'app.partner_like_alert',
              'app.booking_partner_lead', 'app.booking_partner_cover', 'app.partner_answer_words', 'app.partner_car_settle', 'app.partner_lead_sweep', 'public.server_partner_wa_answer', 'public.server_partner_wa_open',
              'public.server_partner_wa_done', 'public.server_partner_wa_pending']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
