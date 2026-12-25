-- REQ-1364 (Abbas, Dec 24 2026: "You never built out the dynamic island stuff and did all the notification mapping for the
-- app. Make sure you do that ASAP."): what the Dynamic Island cards read, the phones they may be started on, and the page
-- each alert opens.
--   live_facts                  what a person's Lock Screen card can count down to: their open shift, their next job, a lead they
--                               claimed and have not contacted, an offer about to expire, a payment to finish. A booking number,
--                               a car and a time only: no name, no phone number, no address, no amount.
--   live_activity_*.app         the app version of the phone that sent the token (builds before 1.0.32 cannot draw a card and leave
--                               an empty black box, REQ-1123: the server starts nothing on them)
--   server_live_activity_*due   also the phone's Firebase address: Firebase holds Apple's push key and sends the update
--   live_activity_nudge         a new notice makes the person's cards due at once, so a card changes with its alert
--   alert_default_path          alerts written with no link open the page they are about, not the portal's home page
--   alert_path_for              a field-only staff member gets the field portal's page of the same name

create function pg_temp.lock_down(p_new regprocedure) returns void language plpgsql as $$
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  execute format('grant execute on function %s to service_role', p_new);
end $$;

-- 0. Two messages people act on that reached the inbox only
update notification_catalogue set push_topic = 'payments' where code = 'owner_weekly_summary' and push_topic is null;
update notification_catalogue set push_topic = 'alerts' where code = 'renter_game_code_reminder' and push_topic is null;

-- 1. The facts of the cards
create function app.live_facts(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    -- for the server's own job: the same handover list as the Today page, without the renter's name, and without counting as the
    -- staff member's own activity (a portal read marks them seen, which the inactivity lock goes by)
    'roles', jsonb_build_object('admin', app.user_is_admin(p_user), 'staff', exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active),
               'owner', exists (select 1 from owners o where o.user_id = p_user), 'renter', exists (select 1 from renters r where r.user_id = p_user)),
    'handovers', (select coalesce(jsonb_agg(h - 'renter' order by h ->> 'at'), '[]'::jsonb) from jsonb_array_elements(app.handovers_today(p_user)) h),
    'shift', (select jsonb_build_object('ends_at', p.ends_at,
                       'jobs_left', (select count(*) from field_jobs j where j.assigned_to = p_user and j.status in ('scheduled', 'acknowledged', 'in_progress')
                                        and app.local_date(j.scheduled_at) = app.today()))
                from field_shifts s
                join lateral (select fp.ends_at from field_shift_plans fp where fp.staff_id = s.staff_id and fp.cancelled_at is null
                                and fp.starts_at < s.started_at + interval '4 hours' and fp.ends_at > s.started_at order by fp.ends_at desc limit 1) p on true
               where s.staff_id = p_user and s.ended_at is null and s.voided_at is null and s.started_at > now() - interval '16 hours'
               order by s.started_at desc limit 1),
    'job', (select jsonb_build_object('id', j.id, 'kind', j.kind, 'at', j.scheduled_at, 'started', j.status = 'in_progress', 'vehicle', app.vehicle_name(j.vehicle_id),
                     'booking_number', (select b.booking_number from bookings b where b.id = j.booking_id))
              from field_jobs j where j.assigned_to = p_user and j.status in ('scheduled', 'acknowledged', 'in_progress')
               and j.scheduled_at between now() - interval '2 hours' and now() + interval '6 hours'
             order by (j.status = 'in_progress') desc, j.scheduled_at limit 1),
    'claim', (select jsonb_build_object('id', l.id, 'until', c.expires_at, 'owner', l.kind like 'owner%')
                from lead_claims c join leads l on l.id = c.lead_id
               where c.claimed_by = p_user and c.expires_at > now() and l.first_contact_at is null and l.handled_at is null
               order by c.expires_at limit 1),
    'offer', (select jsonb_build_object('number', b.booking_number, 'vehicle', app.vehicle_name(o.vehicle_id), 'until', o.expires_at)
                from booking_offers o join bookings b on b.id = o.booking_id join renters r on r.id = b.renter_id
               where r.user_id = p_user and b.status = 'offered' and o.status = 'sent' and o.expires_at > now()
               order by o.expires_at limit 1),
    'pay', (select jsonb_build_object('number', b.booking_number, 'vehicle', app.vehicle_name(b.vehicle_id), 'until', b.pickup_at)
              from bookings b join renters r on r.id = b.renter_id
             where r.user_id = p_user and b.status = 'pending_payment' and b.pickup_at > now()
             order by b.pickup_at limit 1))
$$;
select pg_temp.lock_down('app.live_facts(uuid)'::regprocedure);
create function public.server_live_facts(p_user uuid) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.live_facts(p_user) $$;
select pg_temp.lock_down('public.server_live_facts(uuid)'::regprocedure);

-- 2. The app version with each token, and the phone's Firebase address when a push is due
alter table live_activity_tokens add column app text check (length(app) <= 40);
alter table live_activity_starts add column app text check (length(app) <= 40);

drop function public.server_live_activity_register(uuid, text, text, text);
create function public.server_live_activity_register(p_user uuid, p_kind text, p_activity text, p_token text, p_app text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_kind not in ('trip', 'work') then raise exception 'Unknown activity' using errcode = '22023'; end if;
  delete from live_activity_tokens where created_at < now() - interval '8 hours';
  delete from live_activity_tokens where push_token = lower(p_token) and (user_id, kind, activity_id) is distinct from (p_user, p_kind, p_activity);
  insert into live_activity_tokens (user_id, kind, activity_id, push_token, app) values (p_user, p_kind, p_activity, lower(p_token), left(p_app, 40))
  on conflict (user_id, kind, activity_id) do update set push_token = excluded.push_token, app = excluded.app, last_hash = null;
end $$;
select pg_temp.lock_down('public.server_live_activity_register(uuid, text, text, text, text)'::regprocedure);

drop function public.server_live_activity_start_register(uuid, text);
create function public.server_live_activity_start_register(p_user uuid, p_token text, p_app text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  delete from live_activity_starts where updated_at < now() - interval '90 days';
  delete from live_activity_starts where push_token = lower(p_token) and user_id <> p_user;
  insert into live_activity_starts (user_id, push_token, app) values (p_user, lower(p_token), left(p_app, 40))
  on conflict (push_token) do update set user_id = excluded.user_id, app = excluded.app, updated_at = now();
end $$;
select pg_temp.lock_down('public.server_live_activity_start_register(uuid, text, text)'::regprocedure);

-- the newest iPhone of the person that takes alerts: Firebase asks for it beside Apple's token, which names the card itself
create function app.live_fcm(p_user uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select substr(s.endpoint, 5) from push_subscriptions s where s.user_id = p_user and s.kind = 'fcm' and s.platform = 'ios'
   order by coalesce(s.last_sent_at, s.created_at) desc limit 1
$$;
select pg_temp.lock_down('app.live_fcm(uuid)'::regprocedure);

create or replace function public.server_live_activity_due(p_limit integer default 100) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'user_id', t.user_id, 'kind', t.kind, 'token', t.push_token, 'hash', t.last_hash, 'email', u.email,
           'app', t.app, 'fcm', app.live_fcm(t.user_id))), '[]'::jsonb)
    from (select * from live_activity_tokens where created_at > now() - interval '8 hours' and (sent_at is null or sent_at < now() - interval '5 minutes')
           order by sent_at nulls first limit greatest(1, least(coalesce(p_limit, 100), 500))) t join users u on u.id = t.user_id
$$;
create or replace function public.server_live_activity_start_due(p_limit integer default 100) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'user_id', t.user_id, 'token', t.push_token, 'trip_hash', t.trip_hash, 'work_hash', t.work_hash, 'email', u.email,
           'app', t.app, 'fcm', app.live_fcm(t.user_id),
           'running', coalesce((select jsonb_agg(distinct a.kind) from live_activity_tokens a where a.user_id = t.user_id and a.created_at > now() - interval '8 hours'), '[]'::jsonb))), '[]'::jsonb)
    from (select * from live_activity_starts where checked_at is null or checked_at < now() - interval '10 minutes'
           order by checked_at nulls first limit greatest(1, least(coalesce(p_limit, 100), 500))) t join users u on u.id = t.user_id
$$;

-- 3. A notice makes the person's cards due on the next tick
create function app.live_activity_nudge() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update live_activity_starts set checked_at = null where user_id = new.user_id and checked_at is not null;
  update live_activity_tokens set sent_at = null where user_id = new.user_id and sent_at is not null;
  return null;
exception when others then
  raise warning 'live cards not refreshed for notice %: %', new.id, sqlerrm; -- never stops the notice
  return null;
end $$;
select pg_temp.lock_down('app.live_activity_nudge()'::regprocedure);
create trigger notifications_live_cards after insert on notifications for each row execute function app.live_activity_nudge();

-- 4. The page of an alert written with no link
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.alert_default_path(text, text, uuid) rename to alert_default_path_pre7583;
create function app.alert_default_path(p_code text, p_entity text, p_entity_id uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_path text := case
    when p_code in ('owner_agreement_to_sign', 'owner_sign_reminder', 'owner_schedule_ready') then '/owner/sign'
    when p_code = 'owner_payout_bank_needed' then '/owner/banking'
    when p_code in ('owner_payout_choice_needed', 'owner_payout_waiting_invoices') then '/owner/invoices'
    when p_code = 'owner_document_reissued' then '/owner/documents'
    when p_code = 'owner_data_check' then '/owner/account'
    when p_code in ('owner_buyout_decided', 'owner_buyout_requested') then '/owner/vehicles'
    when p_code in ('partner_car_reviewed', 'partner_signup_received', 'partner_signup_declined') then '/owner/partner'
    when p_code in ('renter_data_check', 'renter_accounts_merged') then '/account/profile'
    when p_code like 'renter\_game\_code%' then '/account/rewards'
    when p_code = 'renter_gift_card_delivered' then '/account/gift-cards'
    when p_code = 'sales_lead_reply' then '/account/messages'
    when p_code in ('partner_car_added', 'partner_policy_sent', 'partner_price_request') then '/admin/partners'
    when p_code = 'staff_buyout_requested' then '/admin/owners'
    when p_code in ('staff_deposit_link_not_sent', 'staff_request_unfinished') then '/staff/requests'
    when p_code = 'staff_deposit_release_due' then '/staff/deposit-reviews'
    when p_code = 'staff_hot_visitor' then '/staff/visitors'
    when p_code = 'staff_owner_lead_new' then '/staff/owner-leads'
    when p_code = 'sales_customer_message' then '/staff/messages'
    when p_code = 'staff_chat_message' then '/staff/chat'
    when p_code = 'staff_calendar_conflict' then '/staff/calendar-sync'
    when p_code = 'staff_calendar_cancelled' then '/staff/calendar'
    when p_code = 'staff_townhall_cancelled' then '/staff/townhall'
    when p_code = 'staff_payout_bank_needed' then '/staff/my-pay'
    when p_code in ('staff_data_check', 'staff_location_policy') then '/staff/profile'
    when p_code = 'staff_team_group' then '/staff/team'
    end;
  v_num text;
begin
  -- a customer's notice about a booking opens that booking, not the list
  if v_path is null and p_entity = 'booking' and p_entity_id is not null and p_code like 'renter\_%' and p_code not in ('renter_offer_ready', 'renter_booking_reminder') then
    select b.booking_number into v_num from bookings b where b.id = p_entity_id;
    if v_num is not null then return '/account/bookings/' || v_num; end if;
  end if;
  return coalesce(v_path, app.alert_default_path_pre7583(p_code, p_entity, p_entity_id));
end $$;
select pg_temp.copy_grants('app.alert_default_path(text, text, uuid)'::regprocedure, 'app.alert_default_path_pre7583(text, text, uuid)'::regprocedure);

-- a security notice goes to every kind of account: its own profile page (matched by its start: 20_gap_close.sql reads a full
-- code in a function as "this function sends it", and the sign-in service sends this one)
create or replace function app.notice_default_link() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.url is null or btrim(new.url) = '' then
    new.url := case when new.code like 'account\_security\_%'
      then case app.push_role(new.user_id) when 'admin' then '/admin/settings/profile' when 'staff' then '/staff/profile' when 'field' then '/staff/field/profile'
                                           when 'owner' then '/owner/account' when 'investor' then '/investor/profile' else '/account/profile' end
      else app.alert_default_path(new.code, new.entity, new.entity_id) end;
  end if;
  return new;
end $$;

-- a field-only staff member: the field portal's own page where the staff page is for the office
alter function app.alert_path_for(uuid, text, text, text, uuid, bigint) rename to alert_path_for_pre7583;
create function app.alert_path_for(p_user uuid, p_url text, p_code text, p_entity text default null, p_entity_id uuid default null, p_event_id bigint default null) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v text := app.alert_path_for_pre7583(p_user, p_url, p_code, p_entity, p_entity_id, p_event_id);
begin
  if regexp_replace(v, '[?#].*$', '') in ('/staff/today', '/staff/calendar', '/staff/profile', '/staff/my-sales', '/staff/my-pay') and app.push_role(p_user) = 'field' then
    return case regexp_replace(v, '[?#].*$', '') when '/staff/today' then '/staff/field' when '/staff/calendar' then '/staff/field/shifts'
      when '/staff/profile' then '/staff/field/profile' when '/staff/my-sales' then '/staff/field/sales' else '/staff/field/pay' end;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.alert_path_for(uuid, text, text, text, uuid, bigint)'::regprocedure, 'app.alert_path_for_pre7583(uuid, text, text, text, uuid, bigint)'::regprocedure);
