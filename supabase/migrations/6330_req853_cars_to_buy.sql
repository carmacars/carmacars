-- 6330 (REQ-853): which cars to buy next. SCHEMA_MARKER 6330. No applied migration is edited.
-- Owner, Dec 9: "Also need a feature to track best type of cars to purchase based off the requests and views and bookings
-- and offers and calls and messages and emails and leads".
-- One read, cars_to_buy (admin_read, va_read): for each make and model of the fleet, over the last N days (30, 90, 180 or 365),
-- the cars we have of it and every demand signal the system already holds for those cars:
--   views     vehicle_interest_daily.views (kept when raw visitor events are deleted)
--   requests  bookings made (not owner or placeholder), offers = offered or later, bookings = confirmed or later
--   calls     inbound phone messages about the car
--   messages  inbound texts, WhatsApp and portal messages about the car, plus live chats opened on its page
--   emails    inbound emails about the car
--   leads     contact leads (not spam, not merged) whose vehicle text names the make and model
--   days      days on rent in the window, for utilisation
-- The ranking (weights, buy/hold/pass) is worked out in code (web/src/features/cars-to-buy/model.ts), so it is tested and
-- visible. Admins, Fleet and Growth only. Reads only; nothing is written.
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

create function app.cars_to_buy(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days int := case when coalesce(p ->> 'days', '') in ('30', '90', '180', '365') then (p ->> 'days')::int else 90 end;
  v_from timestamptz := now() - make_interval(days => v_days);
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'growth')) then
    raise exception 'Cars to buy is for Admins, Fleet and Growth' using errcode = '42501';
  end if;
  return jsonb_build_object('days', v_days, 'since', v_from, 'rows', coalesce((select jsonb_agg(r order by r ->> 'make', r ->> 'model') from (
    select jsonb_build_object('make', g.make, 'model', g.model, 'class', g.cls, 'cars', g.cars,
      'views', coalesce((select sum(i.views) from vehicle_interest_daily i join vehicles v on v.id = i.vehicle_id
                          where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and i.day > app.local_date(now()) - v_days), 0),
      'requests', (select count(*) from bookings b join vehicles v on v.id = b.vehicle_id
                    where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and b.created_at >= v_from and b.booking_type::text not in ('owner', 'placeholder')),
      'offers', (select count(*) from bookings b join vehicles v on v.id = b.vehicle_id
                  where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and b.created_at >= v_from and b.booking_type::text not in ('owner', 'placeholder')
                    and b.status::text in ('offered', 'pending_payment', 'confirmed', 'on_rent', 'returned', 'completed', 'closed')),
      'bookings', (select count(*) from bookings b join vehicles v on v.id = b.vehicle_id
                    where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and b.created_at >= v_from and b.booking_type::text not in ('owner', 'placeholder')
                      and b.status::text in ('confirmed', 'on_rent', 'returned', 'completed', 'closed')),
      'calls', (select count(*) from messages m join vehicles v on v.id = m.vehicle_id
                 where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and m.direction = 'inbound' and m.channel = 'phone' and m.occurred_at >= v_from),
      'messages', (select count(*) from messages m join vehicles v on v.id = m.vehicle_id
                    where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and m.direction = 'inbound' and m.channel in ('sms', 'whatsapp', 'portal') and m.occurred_at >= v_from)
                + (select count(*) from chat_conversations c join vehicles v on v.id = c.vehicle_id
                    where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and c.created_at >= v_from),
      'emails', (select count(*) from messages m join vehicles v on v.id = m.vehicle_id
                  where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and m.direction = 'inbound' and m.channel = 'email' and m.occurred_at >= v_from),
      'leads', (select count(*) from leads l
                 where l.kind = 'contact' and l.created_at >= v_from and l.merged_into is null and l.status <> 'spam'
                   and lower(coalesce(l.payload ->> 'vehicle', '')) like '%' || lower(g.make) || '%' || lower(g.model) || '%'),
      'days', (select coalesce(sum(greatest(0, extract(epoch from (least(b.return_at, now()) - greatest(b.pickup_at, v_from))) / 86400)), 0)::numeric(8,1)
                 from bookings b join vehicles v on v.id = b.vehicle_id
                where lower(v.make) = lower(g.make) and lower(v.model) = lower(g.model) and b.status::text in ('on_rent', 'returned', 'completed', 'closed')
                  and b.pickup_at < now() and b.return_at > v_from and b.booking_type::text not in ('owner', 'placeholder'))) r
      from (select min(v.make) make, min(v.model) model, (array_agg(v.class::text order by v.created_at))[1] cls, count(*) cars
              from vehicles v
             where v.retired_at is null and not coalesce(v.is_sample, false) and v.status in ('available', 'on_rent', 'cleaning')
             group by lower(v.make), lower(v.model)) g) x), '[]'::jsonb));
end $$;
comment on function app.cars_to_buy(uuid, jsonb) is 'Cars to buy (6330, REQ-853): per make and model of the fleet, the cars held and the views, requests, offers, bookings, calls, messages, emails, leads and days on rent of the last 30, 90, 180 or 365 days. Admins, Fleet and Growth only.';

revoke all on function app.cars_to_buy(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.cars_to_buy(uuid, jsonb) to service_role;

-- ================================================================ the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6310;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('va_read', 'admin_read') and p_name = 'cars_to_buy' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.cars_to_buy(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6310(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6310(uuid, text, text, text, jsonb)'::regprocedure);
