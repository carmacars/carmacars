-- 7875 (REQ-1470, the owner, Dec 26): "Requests are coming in, leads are coming in, and they're not getting responded to... It should all
-- get auto responses from code, and then from out to AI, and then the agents, and then it should go to me."
-- 1. An agent's key can read bookings, requests and owners. Its send check reads the booking first, so without this no agent could write
--    or send an offer to anybody with a booking.
-- 2. A new request gets its offer from code in about two minutes, when the car is free, the price is the same and no person has to decide.
--    The renter still approves, uploads the licence, signs and pays.
-- 3. What code cannot offer goes to the Sales agent after 3 minutes, before other To do's, and recent leads get one follow-up.
-- 4. An open To do 'offer_hold' on a car: neither code nor an agent offers it. A person still can. Closing the To do ends the hold.
-- 5. A car whose Protection Plan switch is off (vehicles.rentalcover_mode, 5820) is offered only on the renter's own insurance or a credit
--    card with rental coverage. Until now that switch was read when the coverage was picked, not when a booking moved to such a car.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7875: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the agents' keys: reading only, no new right to change anything
update api_keys k set scopes = (select array_agg(distinct s order by s) from unnest(k.scopes || array['bookings:read', 'requests:read', 'owners:read']) s)
  from agent_roles r where r.user_id = k.user_id and k.kind = 'key' and k.revoked_at is null and k.name like 'office agent %';
select pg_temp.patch_fn('app.agent_setup_make(uuid,jsonb)'::regprocedure,
  $q$array['admin:read', 'admin:write']$q$, $q$array['admin:read', 'admin:write', 'bookings:read', 'requests:read', 'owners:read'] /* 7875 */$q$);

-- 4. a car on hold
create function app.offer_held(p_vehicle uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from tasks t where t.vehicle_id = p_vehicle and t.task_type = 'offer_hold' and t.status in ('open', 'in_progress', 'waiting'))
$$;
select pg_temp.patch_fn('app.vehicle_instant_ok(uuid)'::regprocedure, $q$where v.id = p_vehicle), false)$q$,
  $q$where v.id = p_vehicle), false) and not app.offer_held(p_vehicle)$q$);
select pg_temp.patch_fn('app.issue_offer(uuid,uuid,text,timestamptz)'::regprocedure,
  $q$  select * into v from vehicles where id = b.vehicle_id;
$q$, $q$  select * into v from vehicles where id = b.vehicle_id;
  if app.offer_held(b.vehicle_id) and (p_sent_by is null or exists (select 1 from agent_roles r where r.user_id = p_sent_by)) then   -- 7875
    raise exception 'This car is on hold: only a person offers it now. Offer another car' using errcode = '23514';
  end if;
  if v.rentalcover_mode = 'off' and b.booking_type <> 'owner' and b.bill_to = 'renter' and (b.coverage_option = 3 or b.coverage_option is null
       and (p_sent_by is null or exists (select 1 from agent_roles r where r.user_id = p_sent_by))) then
    raise exception 'This car is rented only with the renter''s own insurance or a credit card with rental coverage: set that coverage on the booking first' using errcode = '23514';
  end if;
$q$);
-- the owner, Dec 26, on the A35 AMG: "it requires them to have their own insurance. or to have a credit card with the rental coverage"
update vehicles set rentalcover_mode = 'off' where id = 'f99a3016-00ce-41f5-9356-0bf214d7695b' and rentalcover_mode is distinct from 'off';
do $$
begin
  if exists (select 1 from vehicles where id = '47c81699-7bfb-46e3-87d3-4a08a2379757') then
    perform app.raise_task(p_type => 'offer_hold', p_queue => 'admin', p_title => 'GMC Yukon: close this once its tires are confirmed',
      p_detail => 'Until this To do is closed, the site and the agents do not offer this car. A person can still send an offer.',
      p_vehicle => '47c81699-7bfb-46e3-87d3-4a08a2379757', p_priority => 'high', p_dedupe => 'offer_hold:47c81699-7bfb-46e3-87d3-4a08a2379757');
  end if;
end $$;

-- 2. the offer from code. Every stop of app.request_instant_path holds here too: a car booked by request, a person already answering,
--    an ID doubt, a changed price, an earlier offer.
create function app.request_auto_offer(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b bookings; w jsonb; v_version integer;
begin
  select * into b from bookings where id = p_booking for update skip locked;
  if b.id is null or b.status <> 'requested' then return jsonb_build_object('offered', false, 'reason', 'Not a standard request'); end if;
  if app.booking_is_test(b.id) then return jsonb_build_object('offered', false, 'reason', 'Test booking'); end if;
  w := app.request_to_instant(b.id);   -- the profile is complete: an instant booking, as before
  if (w ->> 'instant')::boolean then return jsonb_build_object('offered', true, 'offer_version', w -> 'offer_version'); end if;
  w := app.request_instant_path(b.id);
  if w ->> 'state' = 'no' then return jsonb_build_object('offered', false, 'reason', w ->> 'reason'); end if;
  begin
    v_version := app.issue_offer(b.id, null, 'The car is free for your dates. Approve, sign and pay to book it. First to pay gets it.', null);
  exception when others then
    return jsonb_build_object('offered', false, 'reason', sqlerrm);
  end;
  update tasks set status = 'done', completed_at = now(), completion_note = 'The site sent the offer by itself (7875)'
   where booking_id = b.id and task_type = 'booking_request' and status in ('open', 'in_progress', 'waiting');
  return jsonb_build_object('offered', true, 'offer_version', v_version);
end $$;

create function app.job_request_offers(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare x record; n integer := 0;
begin
  for x in select b.id, b.booking_number from bookings b
            where b.status = 'requested' and b.created_at between p_now - interval '30 minutes' and p_now - interval '1 minute'
              and nullif(btrim(b.request_note), '') is null   -- they asked something: an agent reads it first
              and exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'booking_request' and t.status = 'open' and t.assigned_to is null)
              and not exists (select 1 from booking_offers o where o.booking_id = b.id)
            order by b.created_at limit 20 loop
    begin
      if (app.request_auto_offer(x.id) ->> 'offered')::boolean then n := n + 1; end if;
    exception when others then raise warning 'request offer not sent for %: %', x.booking_number, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- 3. the agents' queue
create function app.agent_lead_todo(p_type text, p_created timestamptz, p_now timestamptz) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select p_type = 'booking_request' or p_type in ('capture_follow_up', 'game_lead_follow_up', 'expired_offer_lead', 'chat_contact', 'chase_offer')
                                       and p_created > p_now - interval '3 days'
$$;
select pg_temp.patch_fn('app.agent_todo_role(text,text)'::regprocedure, $q$when p_type in ('booking_request', 'next_rental') then 'sales'$q$,
  $q$when p_type in ('booking_request', 'next_rental', 'capture_follow_up', 'game_lead_follow_up', 'expired_offer_lead', 'chat_contact', 'chase_offer') then 'sales' /* 7875 */$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$t.created_at < p_now - interval '20 minutes' and$q$,
  $q$t.created_at < p_now - case when t.task_type = 'booking_request' then interval '3 minutes' else interval '20 minutes' end /* 7875 */ and$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$t.task_type not in ('live_chat_waiting', 'chat_contact')$q$, $q$t.task_type <> 'live_chat_waiting'$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$and (t.task_type in ('extend_ask', 'next_rental', 'deposit_review_sweep',$q$,
  $q$and (app.agent_lead_todo(t.task_type, t.created_at, p_now) or t.task_type in ('extend_ask', 'next_rental', 'deposit_review_sweep',$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$and (t.task_type in ('extend_ask', 'next_rental') or tr.to_role not in$q$,
  $q$and (app.agent_lead_todo(t.task_type, t.created_at, p_now) or t.task_type in ('extend_ask', 'next_rental') or tr.to_role not in$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$order by case t.priority when 'urgent' then 0$q$,
  $q$order by t.task_type <> 'booking_request', not app.agent_lead_todo(t.task_type, t.created_at, p_now), case t.priority when 'urgent' then 0$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$>= 3 and x.task_type not in ('extend_ask', 'next_rental') then$q$,
  $q$>= 3 and x.task_type not in ('extend_ask', 'next_rental', 'booking_request') then$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$case when x.task_type = 'extend_ask' or x.priority = 'urgent' then 2 when x.priority = 'high' then 3$q$,
  $q$case when x.task_type in ('extend_ask', 'booking_request') or x.priority = 'urgent' then 2 when x.priority = 'high' or app.agent_lead_todo(x.task_type, x.created_at, p_now) then 3$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $q$t.task_type, t.due_at, t.priority, b.booking_number, tr.to_role$q$,
  $q$t.task_type, t.created_at, t.due_at, t.priority, b.booking_number, tr.to_role$q$);

-- 6. the website's own answer in a chat does not hold back an agent for an hour: the check reads who wrote (plain-words.mjs, notYourTurn)
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure,
  $q$'items', coalesce((select jsonb_agg(jsonb_build_object('dir', i.dir, 'channel', i.channel, 'at', i.at,$q$,
  $q$'items', coalesce((select jsonb_agg(jsonb_build_object('dir', i.dir, 'channel', i.channel, 'at', i.at, 'by', i.by,$q$);

revoke all on function app.offer_held(uuid), app.request_auto_offer(uuid), app.job_request_offers(timestamptz), app.agent_lead_todo(text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function app.offer_held(uuid), app.request_auto_offer(uuid), app.job_request_offers(timestamptz), app.agent_lead_todo(text, timestamptz, timestamptz)
  to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-request-offers', '* * * * *', $q$select app.job_request_offers()$q$);
  end if;
end $$;
