-- REQ-1529 (the owner, Jan 1 2027): "there's a lot of alerts that I click on and it just doesn't go anywhere in the app."
-- Alerts about a To do, a conversation or an agent's answer opened a list, or a page without the buttons the alert was about.
-- Each now opens its own record: the To do by itself, the conversation in Messages (where Reply is), the booking an agent wrote about.

create function pg_temp.patch_fn(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn::regprocedure);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '7950: % does not hold once: %', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the Messages key of a text thread, a website chat, a message or an email; null when it has no conversation there
create function app.alert_convo(p_entity text, p_id uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when p_entity = 'phone_thread' then (select case when t.owner_id is not null then 'o:' || t.owner_id when t.renter_id is not null then 'r:' || t.renter_id
                                          when t.lead_id is not null then 'l:' || t.lead_id else 'p:' || t.id end from phone_threads t where t.id = p_id)
    when p_entity in ('chat', 'chat_conversation') then (select case when c.renter_id is not null then 'r:' || c.renter_id else 'c:' || c.id end from chat_conversations c where c.id = p_id)
    when p_entity = 'message' then (select case when m.owner_id is not null then 'o:' || m.owner_id when m.renter_id is not null then 'r:' || m.renter_id end from messages m where m.id = p_id)
    when p_entity = 'inbound_email' then (select case when e.owner_id is not null then 'o:' || e.owner_id
                                           when coalesce(e.renter_id, b.renter_id) is not null then 'r:' || coalesce(e.renter_id, b.renter_id)
                                           when e.lead_id is not null then 'l:' || e.lead_id
                                           else (select 'l:' || l.id from leads l where lower(l.email) = lower(e.from_address) and l.merged_into is null order by l.created_at desc limit 1) end
                                from inbound_emails e left join bookings b on b.id = e.booking_id where e.id = p_id)
  end
$$;
revoke all on function app.alert_convo(text, uuid) from public, anon, authenticated;
grant execute on function app.alert_convo(text, uuid) to service_role;

-- a conversation by its key, for this person: only one they may open
create function app.alert_convo_path(p_user uuid, p_portal text, p_convo text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_convo is null or p_convo !~ '^[rolpcg]:[0-9a-f-]{36}$' then return null; end if;
  if p_user is not null and not coalesce(app.msg_can(p_user, p_convo), false) then return null; end if;
  return p_portal || '/messages?c=' || p_convo;
end $$;
revoke all on function app.alert_convo_path(uuid, text, text) from public, anon, authenticated;
grant execute on function app.alert_convo_path(uuid, text, text) to service_role;

alter function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) rename to alert_target_pre7950;
create function app.alert_target(p_user uuid, p_admin boolean, p_field_only boolean, p_entity text, p_id uuid, p_rule text default null, p_payload jsonb default null)
returns text language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_portal text := case when p_admin then '/admin' else '/staff' end;
  v_path text;
  t tasks;
  e agent_escalations;
  v_key text;
  v_num text;
begin
  if p_id is null or p_field_only then return app.alert_target_pre7950(p_user, p_admin, p_field_only, p_entity, p_id, p_rule, p_payload); end if;
  if p_entity in ('task', 'tasks') then
    select * into t from tasks x where x.id = p_id;
    if t.id is null then return null; end if;
    return case when not p_admin then '/staff/tasks/' || t.id
                when t.queue = 'admin' and t.status in ('open', 'in_progress', 'waiting') then '/admin?todo=' || t.id
                else '/admin/tasks?task=' || t.id end;
  elsif p_entity in ('phone_thread', 'chat', 'chat_conversation', 'message', 'inbound_email') then
    v_path := app.alert_convo_path(p_user, v_portal, app.alert_convo(p_entity, p_id));
    if v_path is not null then return v_path; end if;
  elsif p_entity = 'meeting' then
    return case when exists (select 1 from meetings m where m.id = p_id) then v_portal || '/meetings/' || p_id end;
  elsif p_entity = 'partner_invoice' and p_admin then
    return case when exists (select 1 from partner_invoices i where i.id = p_id) then '/admin/finance?tab=invoices&invoice=' || p_id end;
  elsif p_entity = 'condition_reports' then
    return app.alert_target(p_user, p_admin, p_field_only, 'condition_report', p_id, p_rule, p_payload);
  elsif p_entity = 'site_alert' and p_admin then
    return app.alert_target(p_user, p_admin, p_field_only, 'task', (select a.task_id from site_alerts a where a.id = p_id), p_rule, p_payload);
  elsif p_entity = 'agent_escalation' then
    select * into e from agent_escalations x where x.id = p_id;
    if e.id is null then return null; end if;
    -- a person is needed: the To do. Else the conversation, the To do it worked on, or the booking it names
    if e.status <> 'done' and e.task_id is not null then return app.alert_target(p_user, p_admin, p_field_only, 'task', e.task_id, p_rule, p_payload); end if;
    v_key := split_part(coalesce(e.source_ref, ''), '@', 1);
    if e.source = 'chat' and v_key ~ '^[0-9a-f-]{36}$' then v_key := app.alert_convo('chat_conversation', v_key::uuid); end if;
    v_path := app.alert_convo_path(p_user, v_portal, v_key);
    if v_path is not null then return v_path; end if;
    if e.source = 'todo' and v_key ~ '^[0-9a-f-]{36}$' and exists (select 1 from tasks x where x.id = v_key::uuid) then
      return app.alert_target(p_user, p_admin, p_field_only, 'task', v_key::uuid, p_rule, p_payload);
    end if;
    select b.booking_number into v_num from bookings b
     where b.booking_number = upper(substring(concat_ws(' ', e.title, e.outcome, e.detail) from '(?i)\m[A-Z]{1,3}-\d{3,}\M'));
    return case when v_num is not null then v_portal || '/bookings/' || v_num end;
  end if;
  return app.alert_target_pre7950(p_user, p_admin, p_field_only, p_entity, p_id, p_rule, p_payload);
end $$;
revoke all on function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) to service_role;

-- both are records, so the check "no alert about a record opens a list" sees them
select pg_temp.patch_fn('app.alert_entity_kind(text)', $o$  select case when p_entity = 'field_shift_plan' then 'list'$o$,
  $n$  select case when p_entity in ('agent_escalation', 'inbound_email', 'meeting', 'partner_invoice') then 'record'
    when p_entity = 'condition_reports' then 'booking' when p_entity in ('conversation', 'payment_page_check', 'payout', 'reply_probe', 'staff_card') then 'list' when p_entity = 'field_shift_plan' then 'list'$n$);
select pg_temp.patch_fn('app.alert_entity_table(text)', $o$  select case p_entity when$o$,
  $n$  select case p_entity when 'agent_escalation' then 'agent_escalations' when 'inbound_email' then 'inbound_emails'
    when 'meeting' then 'meetings' when 'partner_invoice' then 'partner_invoices' when 'condition_reports' then 'condition_reports' when$n$);

-- a list with a filter was kept although the alert names its record (Admin To dos: /admin/tasks?queue=admin)
select pg_temp.patch_fn('app.alert_path_for_pre7583(uuid,text,text,text,uuid,bigint)', $o$     or (v_query = '' and v_hash = '' and app.alert_route_static(v_path)) then$o$,
  $n$     or (v_query = '' and v_hash = '' and app.alert_route_static(v_path)) or (p_entity = 'task' and v_path = v_portal || '/tasks') then$n$);

-- the alerts that had the record at hand and named a list
select pg_temp.patch_fn('app.job_unanswered_elsewhere(timestamptz)', $o$jsonb_build_object('path_admin', '/admin/unanswered', 'path_staff', '/staff/unanswered')$o$,
  $n$case when r.convo ~ '^[rolpc]:[0-9a-f-]{36}$' then jsonb_build_object('path_admin', '/admin/messages?c=' || r.convo, 'path_staff', '/staff/messages?c=' || r.convo)
           else jsonb_build_object('path_admin', '/admin/unanswered', 'path_staff', '/staff/unanswered') end$n$);
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)', $o$v_q), jsonb_build_object('path_admin', '/admin/bookings')) is not null then n_brief$o$,
  $n$v_q), jsonb_build_object('path_admin', '/admin/handovers')) is not null then n_brief$n$);
select pg_temp.patch_fn('app.sa_opt_out()', $o$'sms_opt_out', null, 'stop:' || new.id, 'Texted STOP'$o$,
  $n$'phone_thread', (select t.id from phone_threads t where t.number = new.number order by t.last_at desc nulls last limit 1), 'stop:' || new.id, 'Texted STOP'$n$);
select pg_temp.patch_fn('app.fee_evidence_alert()', $o$'path_admin', '/admin/todo', 'path_staff', '/staff/tasks'$o$, $n$'path_admin', '/admin/tasks', 'path_staff', '/staff/tasks/' || new.id$n$);
select pg_temp.patch_fn('app.name_change_alert()', $o$'path_staff', '/staff/tasks'$o$, $n$'path_staff', '/staff/tasks/' || new.id$n$);
select pg_temp.patch_fn('app.work_assigned_alert()', $o$'path_staff', '/staff/tasks'$o$, $n$'path_staff', '/staff/tasks/' || new.id$n$);
select pg_temp.patch_fn('app.meeting_tell'::regproc::regprocedure::text, $o$'path_admin', '/admin/meetings', 'path_staff', '/staff/meetings'$o$,
  $n$'path_admin', '/admin/meetings/' || m.id, 'path_staff', '/staff/meetings/' || m.id$n$);
select pg_temp.patch_fn('app.invoice_pay_trouble'::regproc::regprocedure::text, $o$'/admin/finance?tab=invoices'$o$, $n$'/admin/finance?tab=invoices&invoice=' || i.id$n$);
select pg_temp.patch_fn('app.fx_spend_after(uuid)', $o$'path_staff', '/staff/field-hours?tab=spending'$o$, $n$'path_staff', '/staff/field-spending'$n$);
select pg_temp.patch_fn('app.social_cal_queue_after()', $o$'path_staff', '/staff/marketing')$o$, $n$'path_staff', '/staff/marketing/calendar')$n$);

-- WHO MAY OPEN IT. An alert about a toll opened the Finance page for customer service, and a To do in another team's queue
-- opened for nobody: "This page has moved". The pages and who each is for, from the pages themselves (web/scripts/alert-routes.mjs
-- --staff; web/src/features/alerts/types.test.ts fails when a page changes who it is for and this list does not).
create function app.staff_page_fns(p_path text) returns text[]
language sql immutable set search_path = public, app, pg_temp as $$
  select string_to_array(btrim(x.fns, '{}'), ',') from (values
('^/staff$', '{cs,finance,fleet,growth,sales}'),
('^/staff/addons$', '{fleet}'),
('^/staff/agents$', '{cs,finance,fleet,sales}'),
('^/staff/bookings$', '{cs,finance,fleet,growth,sales}'),
('^/staff/bookings/new$', '{cs,finance,fleet,growth,sales}'),
('^/staff/calendar$', '{cs,finance,fleet,growth,sales}'),
('^/staff/calendar-sync$', '{fleet}'),
('^/staff/call-check$', '{cs,finance,fleet,growth,sales}'),
('^/staff/car-gaps$', '{fleet}'),
('^/staff/card-coverage$', '{cs,finance,fleet,growth,sales}'),
('^/staff/cars$', '{cs,finance,fleet,growth,sales}'),
('^/staff/cars-to-buy$', '{fleet,growth}'),
('^/staff/chat$', '{cs,sales}'),
('^/staff/chauffeur$', '{cs,sales}'),
('^/staff/check-ins$', '{cs,fleet}'),
('^/staff/checks$', '{fleet}'),
('^/staff/comms-unmatched$', '{cs,finance,fleet,growth,sales}'),
('^/staff/company-claims$', '{finance,fleet}'),
('^/staff/deposit-reviews$', '{finance,fleet}'),
('^/staff/expenses$', '{finance,fleet}'),
('^/staff/field$', '{field}'),
('^/staff/field-hours$', '{fleet}'),
('^/staff/field-spending$', '{finance}'),
('^/staff/field/camera$', '{field}'),
('^/staff/field/check-in$', '{field}'),
('^/staff/field/check-ins$', '{field}'),
('^/staff/field/guide$', '{field}'),
('^/staff/field/help$', '{field}'),
('^/staff/field/map$', '{field}'),
('^/staff/field/now$', '{field}'),
('^/staff/field/old-photos$', '{field}'),
('^/staff/field/pay$', '{field}'),
('^/staff/field/photos$', '{field}'),
('^/staff/field/profile$', '{field}'),
('^/staff/field/referrals$', '{field}'),
('^/staff/field/rentals/new$', '{field}'),
('^/staff/field/report$', '{field}'),
('^/staff/field/rewards$', '{field}'),
('^/staff/field/sales$', '{field}'),
('^/staff/field/shifts$', '{field}'),
('^/staff/field/sign$', '{field}'),
('^/staff/field/training$', '{field}'),
('^/staff/finance$', '{finance}'),
('^/staff/fleet$', '{fleet}'),
('^/staff/fleet/calls$', '{fleet}'),
('^/staff/fleet/map$', '{cs,finance,fleet,growth,sales}'),
('^/staff/fleet/plan$', '{fleet}'),
('^/staff/game-leads$', '{cs,sales}'),
('^/staff/government-forms$', '{fleet}'),
('^/staff/growth$', '{growth}'),
('^/staff/guide$', '{cs,finance,fleet,growth,sales}'),
('^/staff/handovers$', '{cs,fleet,sales}'),
('^/staff/handovers/bulk$', '{cs,fleet,sales}'),
('^/staff/hours$', '{cs,finance,fleet}'),
('^/staff/in-person$', '{cs,sales}'),
('^/staff/insurance-replacements$', '{cs,finance,sales}'),
('^/staff/insurance-replacements/new$', '{cs,finance,sales}'),
('^/staff/leads$', '{cs,sales}'),
('^/staff/listings$', '{cs,fleet}'),
('^/staff/listings/import-photos$', '{cs,fleet}'),
('^/staff/live$', '{cs,sales}'),
('^/staff/maintenance$', '{finance,fleet}'),
('^/staff/marketing$', '{growth,sales}'),
('^/staff/marketing/calendar$', '{cs,fleet,growth,sales}'),
('^/staff/marketing/emails$', '{growth,sales}'),
('^/staff/marketing/presence$', '{sales}'),
('^/staff/marketing/promos$', '{sales}'),
('^/staff/marketing/seo$', '{growth,sales}'),
('^/staff/marketplace$', '{growth,sales}'),
('^/staff/money$', '{finance}'),
('^/staff/my-owner-leads$', '{sales}'),
('^/staff/my-sales$', '{cs,finance,fleet,growth,sales}'),
('^/staff/offers/new$', '{cs,sales}'),
('^/staff/old-photos$', '{cs,fleet,sales}'),
('^/staff/owner-forms$', '{cs}'),
('^/staff/owner-leads$', '{cs,sales}'),
('^/staff/owner-money$', '{finance}'),
('^/staff/owner-pipeline$', '{cs,fleet,growth,sales}'),
('^/staff/owners$', '{cs,fleet}'),
('^/staff/owners/add-car$', '{cs,fleet,sales}'),
('^/staff/ownership-documents$', '{cs,fleet}'),
('^/staff/partners$', '{finance}'),
('^/staff/past-trips$', '{finance,fleet}'),
('^/staff/payments$', '{finance}'),
('^/staff/payroll$', '{finance}'),
('^/staff/profile$', '{cs,finance,fleet,growth,sales}'),
('^/staff/quotes/new$', '{cs,finance,fleet,growth,sales}'),
('^/staff/reconciliation$', '{finance}'),
('^/staff/recruits$', '{sales}'),
('^/staff/referral-partners$', '{finance}'),
('^/staff/renters$', '{cs,finance,fleet,sales}'),
('^/staff/requests$', '{cs,sales}'),
('^/staff/review-requests$', '{cs,sales}'),
('^/staff/reviews$', '{fleet}'),
('^/staff/rewards$', '{cs,finance,fleet,growth,sales}'),
('^/staff/sales-leads$', '{cs,sales}'),
('^/staff/sales-start$', '{finance}'),
('^/staff/schedule$', '{cs,finance,fleet,growth,sales}'),
('^/staff/scorecard$', '{cs,finance,fleet,growth,sales}'),
('^/staff/sign$', '{cs,finance,fleet,growth,sales}'),
('^/staff/similar-cars$', '{cs,fleet}'),
('^/staff/timesheet$', '{finance}'),
('^/staff/today$', '{cs,finance,fleet,growth,sales}'),
('^/staff/tolls$', '{finance}'),
('^/staff/tolls/profiles$', '{finance}'),
('^/staff/tolls/read$', '{finance}'),
('^/staff/turo$', '{finance}'),
('^/staff/unanswered$', '{cs}'),
('^/staff/vehicles/incident-cards$', '{fleet}'),
('^/staff/visitors$', '{cs,sales}'),
('^/staff/bookings/[^/]+$', '{cs,finance,fleet,growth,sales}'),
('^/staff/bookings/[^/]+/accident-card$', '{cs,finance,fleet,growth,sales}'),
('^/staff/bookings/[^/]+/deposit-review$', '{finance,fleet}'),
('^/staff/bookings/[^/]+/report$', '{cs,finance,fleet,growth,sales}'),
('^/staff/bookings/[^/]+/rideshare$', '{cs,finance,fleet,growth,sales}'),
('^/staff/bookings/[^/]+/sign-now$', '{cs,finance,fleet,growth,sales}'),
('^/staff/check-ins/[^/]+$', '{cs,fleet}'),
('^/staff/field/check-ins/[^/]+$', '{field}'),
('^/staff/field/help/[^/]+$', '{field}'),
('^/staff/field/help/[^/]+/sign$', '{field}'),
('^/staff/field/jobs/[^/]+$', '{field}'),
('^/staff/field/jobs/[^/]+/sign-now$', '{field}'),
('^/staff/field/sign/[^/]+$', '{field}'),
('^/staff/insurance-replacements/[^/]+$', '{cs,finance,sales}'),
('^/staff/listings/[^/]+$', '{cs,fleet}'),
('^/staff/owners/[^/]+$', '{cs,fleet,sales}'),
('^/staff/partners/[^/]+$', '{finance}'),
('^/staff/referral-partners/[^/]+$', '{finance}'),
('^/staff/review/[^/]+$', '{fleet}'),
('^/staff/sales-leads/[^/]+$', '{cs,sales}'),
('^/staff/sign/[^/]+$', '{cs,finance,fleet,growth,sales}'),
('^/staff/tasks/[^/]+$', '{cs,finance,fleet,growth,sales}'),
('^/staff/tolls/[^/]+$', '{finance}'),
('^/staff/tolls/read/[^/]+$', '{finance}'),
('^/staff/vehicles/[^/]+$', '{cs,finance,fleet}'),
('^/staff/verify/[^/]+$', '{cs,sales}'),
('^/staff/bookings/[^/]+/handover/[^/]+$', '{cs,finance,fleet,growth,sales}')
  ) x(route, fns) where p_path ~ x.route limit 1
$$;
revoke all on function app.staff_page_fns(text) from public, anon, authenticated;
grant execute on function app.staff_page_fns(text) to service_role;

-- one To do for one person: their own, or in the queue of any work they do (only the work chosen on screen counted before).
-- Who asked for it may open it too, to read the answer; working it stays with its queue.
create function app.staff_works_task(p_user uuid, p_task uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from tasks t where t.id = p_task and (t.assigned_to = p_user
    or exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active and t.queue = any (sp.functions))))
$$;
revoke all on function app.staff_works_task(uuid, uuid) from public, anon, authenticated;
grant execute on function app.staff_works_task(uuid, uuid) to service_role;
create function app.staff_may_open_task(p_user uuid, p_task uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.staff_works_task(p_user, p_task) or exists (select 1 from tasks t where t.id = p_task and t.created_by = p_user)
$$;
revoke all on function app.staff_may_open_task(uuid, uuid) from public, anon, authenticated;
grant execute on function app.staff_may_open_task(uuid, uuid) to service_role;
select pg_temp.patch_fn('app.va_read_pre0071_inner'::regproc::regprocedure::text, $o$where t.id = (p_ ->> 'id')::uuid and (t.queue = v_fn or t.assigned_to = p_user);$o$,
  $n$where t.id = (p_ ->> 'id')::uuid and app.staff_may_open_task(p_user, t.id);
    if v is not null then v := v || jsonb_build_object('may_work', app.staff_works_task(p_user, (v ->> 'id')::uuid)); end if;$n$);
select pg_temp.patch_fn('app.va_do_pre0071'::regproc::regprocedure::text, $o$if t.id is null or not (t.queue = v_fn or t.assigned_to = p_user) then$o$,
  $n$if t.id is null or not (t.queue = v_fn or app.staff_works_task(p_user, t.id)) then$n$);
-- the answer about an owner's commission opens that owner (Sales may not open the list of owners)
select pg_temp.patch_fn('app.staff_request_path(tasks,uuid)', $o$then '/staff/owners#commission'$o$,
  $n$then coalesce('/staff/owners/' || coalesce(t.owner_id, (select x.owner_id from owner_recruit_requests x where x.id = t.related_id)), '/staff/my-owner-leads')$n$);

create function app.staff_may_open(p_user uuid, p_path text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_path text := regexp_replace(p_path, '[?#].*$', '');
  v_fns text[] := app.staff_page_fns(v_path);
begin
  if v_fns is not null and not exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active
       and (sp.functions && v_fns or (sp.staff_type = 'field' and 'field' = any (v_fns)))) then return false; end if;
  if v_path ~ '^/staff/tasks/[0-9a-f-]{36}$' then return app.staff_may_open_task(p_user, split_part(v_path, '/', 4)::uuid); end if;
  -- a lead, an owner or a conversation is for the people who may see that one
  if v_path ~ '^/staff/sales-leads/[0-9a-f-]{36}$' then
    return app.sl_may(p_user) and coalesce((select app.sl_sees(p_user, l) from leads l where l.id = split_part(v_path, '/', 4)::uuid), false); end if;
  if v_path ~ '^/staff/owners/[0-9a-f-]{36}$' then
    return app.user_va_has(p_user, 'cs', 'fleet') or exists (select 1 from owners o where o.id = split_part(v_path, '/', 4)::uuid and o.recruited_by = p_user); end if;
  if v_path = '/staff/messages' and p_path ~ '[?&]c=[rolpcg]:[0-9a-f-]{36}' then
    return coalesce(app.msg_can(p_user, substring(p_path from '[?&]c=([rolpcg]:[0-9a-f-]{36})')), false); end if;
  return true;
end $$;
revoke all on function app.staff_may_open(uuid, text) from public, anon, authenticated;
grant execute on function app.staff_may_open(uuid, text) to service_role;

-- the booking a record is about, for a reader who may not open the record's own page
create function app.alert_record_booking(p_entity text, p_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_table text := app.alert_entity_table(p_entity);
  v uuid;
begin
  if p_id is null or v_table is null then return null; end if;
  if v_table = 'bookings' then return p_id; end if;
  if not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = v_table and c.column_name = 'booking_id') then return null; end if;
  execute format('select booking_id from public.%I where id = $1', v_table) into v using p_id;
  return v;
end $$;
revoke all on function app.alert_record_booking(text, uuid) from public, anon, authenticated;
grant execute on function app.alert_record_booking(text, uuid) to service_role;

alter function app.alert_path_for(uuid, text, text, text, uuid, bigint) rename to alert_path_for_pre7950;
create function app.alert_path_for(p_user uuid, p_url text, p_code text, p_entity text default null, p_entity_id uuid default null, p_event_id bigint default null)
returns text language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v text := app.alert_path_for_pre7950(p_user, p_url, p_code, p_entity, p_entity_id, p_event_id);
  v_field boolean;
  v_try text;
begin
  if p_user is null or v !~ '^/staff(/|$|\?)' or app.staff_may_open(p_user, v) then return v; end if;
  v_field := not exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active and sp.staff_type = 'va');
  v_try := app.alert_target(p_user, false, v_field, p_entity, p_entity_id, null, null);
  if v_try is not null and app.staff_may_open(p_user, v_try) then return v_try; end if;
  v_try := app.alert_target(p_user, false, v_field, 'booking', app.alert_record_booking(p_entity, p_entity_id), null, null);
  if v_try is not null and app.staff_may_open(p_user, v_try) then return v_try; end if;
  return case when v_field then '/staff/field' else '/staff' end;
end $$;
revoke all on function app.alert_path_for(uuid, text, text, text, uuid, bigint) from public, anon, authenticated;
grant execute on function app.alert_path_for(uuid, text, text, text, uuid, bigint) to service_role;
