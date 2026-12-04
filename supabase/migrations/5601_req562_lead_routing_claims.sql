-- 5601: lead routing, claims and the call before an offer (REQ-562, REQ-581, REQ-583, REQ-688, REQ-690; queue doc sections
-- 23, 58, 77, 79 and 189).
-- The owner:
--   REQ-562 (Dec 2): "a salesperson cant call or message a lead until they claim a lead".
--   REQ-581 (Dec 4): "an offer for an owner should stay open for a day, and if it is clicked on or anything, then it should stay
--     as active for another day. And offers for rentals should stay open for 15 minutes, but then if you are interacting with
--     them ... it renews the claim. Each interaction should renew the claim even more." Claimed leads are hidden from other
--     salespeople.
--   REQ-583 (Dec 4): "you shouldn't be able to offer anything to a customer until the salesperson either 1, calls them
--     successfully, or 2, calls them twice."
--   REQ-688 (Dec 4): "have both filters available": hottest first and newest first.
--   REQ-690 (Dec 1): "Leads should first go to the admin and VA's for 10 minutes and then to all managers as well as admin and
--     VAs for five minutes and then to all sales staff."
--
-- 1. Claim before contact (REQ-562): a salesperson logs a call, text or email on a lead (lead_contact), or calls or texts its
--    number from the site (the Call and Text buttons: phone_staff_do send, the Twilio call start), only while they hold its
--    claim, or the lead is assigned to them. Admins, and customer service and Fleet on a call (the hold of 2320), are not
--    asked. A note needs no claim. The refusal says to press Claim.
-- 2. Claim windows (REQ-581): a renter lead claim holds 15 minutes, an owner lead claim a day (Settings > Sales, now up to
--    1440 minutes). Each call, text, email or note adds the window again from the later of now and the current end, with no
--    cap. Opening the lead's page renews the claim to at least one window from now.
-- 3. Hidden claims (REQ-581): a lead another salesperson claims is not listed for a salesperson, and its page is not found.
--    Admins and customer service still see it.
-- 4. Routing windows (REQ-690): a new lead is for the Admins and customer service (the VAs) for its first 10 minutes, then
--    also for Sales managers (staff_profiles.is_manager) for 5 minutes, then for all Sales. A salesperson's own lead (they
--    brought, entered or were assigned it) is theirs at once. The new-lead alerts follow: at once the Admins, customer
--    service and the person it is assigned to; at 10 minutes the Sales managers on duty; at 15 minutes everyone on duty in
--    Sales (app.job_lead_waves, every minute), only while nobody holds the lead.
-- 5. Call before the first offer (REQ-583): a salesperson (Sales function, not an Admin) sends the first offer of a booking only
--    after one connected call with that renter or two calls to them (the site's Call button or the business line, by that
--    salesperson). Changes to an offer already sent are not asked.
-- 6. Hottest first (REQ-688): the priority score now ranks by the latest time the person reached out (a merged duplicate
--    counts), a pickup within two days, and a reply in the last hour. The list keeps Newest first as the default (REQ-109)
--    and Hottest first as the other choice.
-- No applied migration is edited: functions are patched in place (the patch refuses when the text is not found), wrapped
-- (grants copied) or replaced with the same signature.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5601: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. claim before contact
-- Refuses a salesperson's call, text or email on an open lead they do not hold. p_lead null: nothing to check. Staff without the
-- Sales function, and anyone who takes call holds (customer service, Fleet), are not asked.
create or replace function app.lead_claim_guard(p_by uuid, p_lead uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare l leads;
begin
  if p_lead is null or p_by is null or coalesce(app.user_is_admin(p_by), false) or not coalesce(app.user_va_has(p_by, 'sales'), false)
     or app.lead_hold_role(p_by) is not null then return; end if;
  select * into l from leads where id = p_lead;
  if l.id is null or l.handled_at is not null or l.status not in ('new', 'contacted', 'qualified') or coalesce(l.sales_outcome, '') in ('won', 'lost') then return; end if;
  if l.assigned_to = p_by or exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_by and c.expires_at > now()) then return; end if;
  raise exception 'Claim this lead first (%), then call, text or email them.', coalesce(nullif(btrim(l.name), ''), 'press Claim on the lead') using errcode = '23514';
end $$;

select pg_temp.patch_fn('app.lead_contact(uuid, jsonb)'::regprocedure,
  '  perform app.lead_hold_guard(p_by, l.id);
',
  '  perform app.lead_hold_guard(p_by, l.id);
  if v_ch <> ''note'' then perform app.lead_claim_guard(p_by, l.id); end if;   -- 5601 (REQ-562)
');
-- the lead cards and page read claim_first: the viewer must claim before Call, Text and Email (the buttons mirror the guard)
alter function app.sl_row(leads, uuid) rename to sl_row_pre5601;
create function app.sl_row(l leads, p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.sl_row_pre5601(l, p_by) || jsonb_build_object('claim_first',
    not coalesce(app.user_is_admin(p_by), false) and app.lead_hold_role(p_by) is null
    and l.handled_at is null and l.status in ('new', 'contacted', 'qualified') and coalesce(l.sales_outcome, '') not in ('won', 'lost')
    and l.assigned_to is distinct from p_by
    and not exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_by and c.expires_at > now()))
$$;
select pg_temp.copy_grants('app.sl_row(leads, uuid)'::regprocedure, 'app.sl_row_pre5601(leads, uuid)'::regprocedure);

select pg_temp.patch_fn('app.phone_staff_do(uuid, text, jsonb)'::regprocedure,
  '    perform app.lead_hold_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id));
',
  '    perform app.lead_hold_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id));
    perform app.lead_claim_guard(p_by, app.lead_hold_target(t.lead_id, t.number, t.renter_id));   -- 5601 (REQ-562)
');
select pg_temp.patch_fn('app.server_twilio_call_start_pre2460(jsonb)'::regprocedure,
  '  perform app.lead_hold_guard(v_user, app.lead_hold_target(t.lead_id, v_to, t.renter_id));
',
  '  perform app.lead_hold_guard(v_user, app.lead_hold_target(t.lead_id, v_to, t.renter_id));
  perform app.lead_claim_guard(v_user, app.lead_hold_target(t.lead_id, v_to, t.renter_id));   -- 5601 (REQ-562)
');

-- ================================================================ 2. claim windows: a day for owners, renewed by every interaction
-- the owner lead window becomes a day where it is still the default 15 (an Admin's own choice is kept); renter leads keep 15
update sales_lead_settings set claim_minutes = claim_minutes || '{"owner": 1440}'::jsonb, updated_at = now() where id and coalesce((claim_minutes ->> 'owner')::integer, 15) = 15;

create or replace function app.sl_window(p_type text) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(1, least(1440, coalesce((s.claim_minutes ->> p_type)::integer, 15))) from sales_lead_settings s where s.id
$$;

select pg_temp.patch_fn('app.sales_lead_settings_save(uuid, jsonb)'::regprocedure,
  'if v < 1 or v > 240 then raise exception ''A claim holds 1 to 240 minutes''',
  'if v < 1 or v > 1440 then raise exception ''A claim holds 1 to 1440 minutes (a day)''');

-- each call, text, email or note adds the window again, from the later of now and the current end; no cap
select pg_temp.patch_fn('app.lead_contact(uuid, jsonb)'::regprocedure,
  'update lead_claims set expires_at = least(expires_at + make_interval(mins => v_win), cap_at), extended_at = now() where lead_id = l.id;',
  'update lead_claims set expires_at = greatest(expires_at, now()) + make_interval(mins => v_win),
           cap_at = greatest(cap_at, greatest(expires_at, now()) + make_interval(mins => v_win)), extended_at = now() where lead_id = l.id;');

-- opening the lead's page renews the viewer's own claim to at least one window from now
alter function app.sales_lead(uuid, jsonb) rename to sales_lead_pre5601;
create function app.sales_lead(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := case when p ->> 'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p ->> 'id')::uuid end;
  v_win integer;
begin
  if v_id is not null and exists (select 1 from lead_claims c join leads l on l.id = c.lead_id
                                   where c.lead_id = v_id and c.claimed_by = p_by and c.expires_at > now()
                                     and l.handled_at is null and l.status in ('new', 'contacted', 'qualified')) then
    v_win := app.sl_window(app.sl_type((select l from leads l where l.id = v_id)));
    update lead_claims set expires_at = greatest(expires_at, now() + make_interval(mins => v_win)),
           cap_at = greatest(cap_at, now() + make_interval(mins => v_win))
     where lead_id = v_id and claimed_by = p_by and expires_at < now() + make_interval(mins => v_win);
  end if;
  return app.sales_lead_pre5601(p_by, p);
end $$;
select pg_temp.copy_grants('app.sales_lead(uuid, jsonb)'::regprocedure, 'app.sales_lead_pre5601(uuid, jsonb)'::regprocedure);

-- ================================================================ 3 and 4. who sees a lead: hidden claims and the routing windows
-- true when a salesperson may see the lead now: theirs (claimed, assigned, brought or entered by them), else not claimed by
-- another and past its routing window (10 minutes for a Sales manager, 15 for everyone in Sales). Admins and customer
-- service always. Never null (a null would let app.sl_lead_for's "not sl_sees" pass).
create or replace function app.sl_route_ok(p_user uuid, l leads, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_user), false) or coalesce(app.user_va_has(p_user, 'cs'), false)
      or coalesce(l.assigned_to = p_user or l.sourced_by = p_user or l.generated_by = p_user, false)
      or exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_user and c.expires_at > p_now)
      or (not exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by <> p_user and c.expires_at > p_now)
          and (l.created_at <= p_now - interval '15 minutes' or (l.created_at <= p_now - interval '10 minutes' and coalesce(app.staff_is_manager(p_user), false))))
$$;

create or replace function app.sl_sees(p_user uuid, l leads) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.sl_listed(l) and (coalesce(app.user_is_admin(p_user), false) or app.staff_leads_ok(p_user)) and (coalesce(app.user_is_admin(p_user), false) or app.user_va_has(p_user, 'cs')
    or (app.user_va_has(p_user, 'sales') and app.sl_route_ok(p_user, l) and (app.sl_type(l) <> 'owner'
        or ((l.sourced_by is null or l.sourced_by = p_user) and (l.assigned_to is null or l.assigned_to = p_user))
        or app.lead_visible_to_sales(l.kind, l.sourced_by, l.assigned_to, l.payload, p_user)
        or exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_user))))
$$;

-- the new-lead alerts in waves (app.notification_recipients sends staff_lead_new and staff_owner_lead_new through
-- app.lead_alert_users): no wave (when the lead comes in) leaves out Sales who are not customer service and do not hold the
-- lead; wave managers is the Sales managers only; wave sales is the rest of Sales
alter function app.lead_alert_users(text, jsonb) rename to lead_alert_users_pre5601;
create function app.lead_alert_users(p_code text, p jsonb) returns table (user_id uuid, audience text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_lead uuid := case when p ->> 'lead_id' ~* '^[0-9a-f-]{36}$' then (p ->> 'lead_id')::uuid end;
  v_holder uuid := coalesce(case when v_lead is not null then app.lead_holder(v_lead) end, nullif(p ->> 'assigned_to', '')::uuid);
begin
  return query
    select x.user_id, x.audience from app.lead_alert_users_pre5601(p_code, p) x
     where p_code not in ('staff_lead_new', 'staff_owner_lead_new')
        or case coalesce(p ->> 'wave', '')
             when 'managers' then x.audience <> 'staff_admin' and app.user_va_has(x.user_id, 'sales') and not app.user_va_has(x.user_id, 'cs') and coalesce(app.staff_is_manager(x.user_id), false)
             when 'sales' then x.audience <> 'staff_admin' and app.user_va_has(x.user_id, 'sales') and not app.user_va_has(x.user_id, 'cs') and not coalesce(app.staff_is_manager(x.user_id), false)
             else x.audience = 'staff_admin' or x.user_id = v_holder or app.user_va_has(x.user_id, 'cs') or not app.user_va_has(x.user_id, 'sales') end;
end $$;
select pg_temp.copy_grants('app.lead_alert_users(text, jsonb)'::regprocedure, 'app.lead_alert_users_pre5601(text, jsonb)'::regprocedure);

-- every minute: a lead alerted when it came in, still open and held by nobody, alerts the Sales managers at 10 minutes and
-- all Sales at 15 (once each: the event's dedupe key)
create or replace function app.job_lead_waves(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  r record;
  n integer := 0;
begin
  for r in
    select l.id, l.created_at, e.code, e.payload from leads l
      join lateral (select e.code, e.payload from app_events e where e.entity = 'lead' and e.entity_id = l.id
                       and e.code in ('staff_lead_new', 'staff_owner_lead_new') and coalesce(e.payload ->> 'wave', '') = ''
                     order by e.id limit 1) e on true
     where l.created_at <= p_now - interval '10 minutes' and l.created_at > p_now - interval '30 minutes'
       and l.handled_at is null and l.status in ('new', 'contacted', 'qualified') and coalesce(l.sales_outcome, '') not in ('won', 'lost')
       and l.assigned_to is null and l.merged_into is null
       and not exists (select 1 from lead_claims c where c.lead_id = l.id and c.expires_at > p_now)
       and not exists (select 1 from lead_holds h where h.lead_id = l.id and h.expires_at > p_now)
  loop
    -- the switches lead_alert_emit reads: Program settings and the alert rule
    continue when not coalesce(case r.code when 'staff_lead_new' then s.notify_lead_new else s.notify_owner_lead_new end, true)
               or not coalesce((select x.enabled from staff_alert_rules x where x.rule = r.code), true);
    if r.created_at > p_now - interval '15 minutes' then
      if app.ntf_emit(r.code, 'lead', r.id, 'wave_managers', (r.payload - 'assigned_to') || jsonb_build_object('wave', 'managers')) is not null then n := n + 1; end if;
    elsif app.ntf_emit(r.code, 'lead', r.id, 'wave_sales', (r.payload - 'assigned_to') || jsonb_build_object('wave', 'sales')) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-lead-waves', '* * * * *', 'select app.job_lead_waves()');
  end if;
end $$;

-- ================================================================ 5. a call before the first offer
-- true when the staff member had a connected call with the renter, or called them twice (the business line or the site's
-- Call button; matched on the renter of the call or its thread, or the renter's mobile)
create or replace function app.sales_call_ok(p_staff uuid, p_renter uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with calls as (
    select a.direction, coalesce(a.status, '') status, coalesce(a.missed, false) missed, coalesce(a.duration_seconds, 0) secs
      from phone_activity a left join phone_threads t on t.id = a.thread_id
     where a.kind = 'call' and p_renter is not null and coalesce(a.sent_by, a.staff_user_id) = p_staff
       and (coalesce(a.renter_id, t.renter_id) = p_renter
            or (coalesce(a.renter_id, t.renter_id) is null and t.number = (select app.phone_e164(r.mobile) from renters r where r.id = p_renter)))
  )
  -- connected: the customer answered (a site call's status is connected, a business line call's completed or answered);
  -- an attempt: a call out that reached the customer's phone (not one where the staff member's own phone did not answer)
  select exists (select 1 from calls c where not c.missed and c.secs > 0 and c.status in ('connected', 'completed', 'answered'))
      or (select count(*) from calls c where c.direction = 'out' and c.status not in ('did not connect', 'your phone was not answered') and c.status not like 'not started%') >= 2
$$;

alter function app.send_offer(uuid, uuid, text, timestamptz) rename to send_offer_pre5601;
create function app.send_offer(p_booking uuid, p_sent_by uuid, p_message text default null, p_expires_at timestamptz default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if coalesce(current_setting('app.skip_call_gate', true), '') = '' and p_sent_by is not null and b.current_offer_version is null and b.renter_id is not null
     and not coalesce(app.user_is_admin(p_sent_by), false) and app.user_va_has(p_sent_by, 'sales')
     and not app.sales_call_ok(p_sent_by, b.renter_id) then
    raise exception 'Call the customer first: an offer goes after one call that connects, or after two calls to them.' using errcode = '23514';
  end if;
  return app.send_offer_pre5601(p_booking, p_sent_by, p_message, p_expires_at);
end $$;
select pg_temp.copy_grants('app.send_offer(uuid, uuid, text, timestamptz)'::regprocedure, 'app.send_offer_pre5601(uuid, uuid, text, timestamptz)'::regprocedure);

-- a rental or an offer Sales enters by hand (Admin > New rental, Create an offer: often for a person the site has no record of
-- yet, so no call can be logged) goes through send_offer: the rule is for offers to people who asked (requests, leads), so
-- manual_rental_create and staff_offer_create are not asked
alter function app.manual_rental_create(uuid, jsonb) rename to manual_rental_create_pre5601;
create function app.manual_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  perform set_config('app.skip_call_gate', 'on', true);
  v := app.manual_rental_create_pre5601(p_by, p);
  perform set_config('app.skip_call_gate', '', true);
  return v;
end $$;
select pg_temp.copy_grants('app.manual_rental_create(uuid, jsonb)'::regprocedure, 'app.manual_rental_create_pre5601(uuid, jsonb)'::regprocedure);
alter function app.staff_offer_create(uuid, jsonb) rename to staff_offer_create_pre5601;
create function app.staff_offer_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  perform set_config('app.skip_call_gate', 'on', true);
  v := app.staff_offer_create_pre5601(p_by, p);
  perform set_config('app.skip_call_gate', '', true);
  return v;
end $$;
select pg_temp.copy_grants('app.staff_offer_create(uuid, jsonb)'::regprocedure, 'app.staff_offer_create_pre5601(uuid, jsonb)'::regprocedure);

-- ================================================================ 6. hottest first
-- a time from a form value, or null when it is not one (a bad value never breaks the list)
create or replace function app.sl_try_ts(p text) returns timestamptz
language plpgsql immutable set search_path = public, app, pg_temp as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}' then return null; end if;
  return p::timestamptz;
exception when others then return null;
end $$;

-- the score of Hottest first: who is reaching out now (the latest of the lead and any duplicate merged into it), the source
-- (people waiting on a reply first), a pickup within two days, a reply in the last hour, the value, not contacted yet
create or replace function app.sl_priority(l leads, p_now timestamptz default now()) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when l.handled_at is not null or l.status in ('converted', 'closed') then 0 else
    (case when l.source = 'missed_call' or app.sl_is_chat(l) or (l.source = 'unfinished_form' and l.payload ->> 'form' = 'phone_gate') or l.kind in ('contact', 'buyer') then 30
          when l.source in ('unfinished_form', 'visitor_signal') or l.kind = 'owner_program' then 20 else 10 end)
    + (select case when t > p_now - interval '15 minutes' then 50 when t > p_now - interval '1 hour' then 35 when t > p_now - interval '24 hours' then 20
                   when t > p_now - interval '72 hours' then 10 else 0 end
         from (select greatest(l.created_at, (select max((m ->> 'received_at')::timestamptz) from jsonb_array_elements(case when jsonb_typeof(l.payload -> 'merged') = 'array' then l.payload -> 'merged' else '[]'::jsonb end) m)) t) x)
    + (case when app.sl_try_ts(l.payload ->> 'pickup_at') between p_now and p_now + interval '48 hours' then 20 else 0 end)
    + (case when l.replied_at > p_now - interval '1 hour' then 15 else 0 end)
    + (case when coalesce((l.payload ->> 'quote_total_cents')::bigint, 0) > 0 then 5 else 0 end)
    + (case when l.first_contact_at is null then 5 else 0 end) end
$$;

-- ================================================================ privileges
do $$
declare f regprocedure;
begin
  foreach f in array array['app.lead_claim_guard(uuid, uuid)'::regprocedure, 'app.sl_route_ok(uuid, leads, timestamptz)'::regprocedure,
                           'app.job_lead_waves(timestamptz)'::regprocedure, 'app.sales_call_ok(uuid, uuid)'::regprocedure,
                           'app.sl_try_ts(text)'::regprocedure] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
