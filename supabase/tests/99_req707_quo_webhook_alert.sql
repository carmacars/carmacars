-- 99: REQ-707 (5950). The site reports Quo's webhook state (server_quo_webhook_state): a problem opens the site check
-- "Quo calls and texts webhook" with a To do and the Admin alert email at once (held only by the quiet hours), a good report
-- closes both by itself, and the self-healing engine leaves the check to its own alert. Fixtures: the check key quo_webhook.
select test.suite('99 REQ-707: the Quo webhook alert (5950)');

select test.eq('the check exists, internal, nothing reported yet', (select kind || ' ' || status from uptime_checks where key = 'quo_webhook'), 'internal unknown');
select test.ok('only the site (service role) reports it',
  not has_function_privilege('anon', 'public.server_quo_webhook_state(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_quo_webhook_state(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_quo_webhook_state(jsonb)', 'execute'));

-- Quo says its webhook is disabled
select public.server_quo_webhook_state(jsonb_build_object('ok', false, 'detail', 'Quo shows the webhook as disabled: calls and texts are not recorded.'));
select test.eq('a bad report fails the check at once and opens one alert with the reason',
  (select status || ' ' || (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
          || (select detail like 'Quo shows the webhook as disabled%' from site_alerts where check_key = 'quo_webhook' and resolved_at is null)
     from uptime_checks where key = 'quo_webhook'), 'failing 1 true');
select app.uptime_notify(now());
select test.eq('the To do "Site problem" is on Admin > To do right away',
  (select count(*) from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'), 1::bigint);
select test.ok('...and the alert email is sent, or held for the quiet hours with the reason',
  (select emailed or held_reason like 'Quiet hours%' or held_reason like 'Daily limit%' from site_alerts where check_key = 'quo_webhook' and resolved_at is null));
select test.ok('...the To do says where to look in Quo',
  (select detail like '%Quo > Settings > Webhooks%' from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'));

-- the same report again: still one alert, one To do
select public.server_quo_webhook_state(jsonb_build_object('ok', false, 'detail', '3 of Quo''s deliveries in the last 60 minutes failed and none went through.'));
select app.uptime_notify(now());
select test.eq('still failing: still one alert and one To do',
  (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
  || (select count(*) from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' and status = 'open'), '1 1');
select test.eq('the self-healing engine leaves it to this alert (no second To do and bug report)',
  (select count(*) from app.heal_signals(now()) where key = 'quo_webhook'), 0::bigint);

-- delivered again
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select test.eq('a good report closes the alert and its To do by itself',
  (select status from uptime_checks where key = 'quo_webhook') || ' ' || (select count(*) from site_alerts where check_key = 'quo_webhook' and resolved_at is null) || ' '
  || (select status || ': ' || completion_note from tasks where task_type = 'site_alert' and title = 'Site problem: Quo calls and texts webhook' order by created_at desc limit 1),
  'ok 0 done: Closed by itself: the site check passed again');
select test.eq('a report with no reason still says something', (select (public.server_quo_webhook_state('{"ok": false}'::jsonb) ->> 'result') is not null), true);

-- the site's own clock does not hold back the database's round of the other internal checks (app.job_uptime)
update uptime_checks set last_checked_at = now() - interval '1 hour' where kind = 'internal' and key <> 'quo_webhook';
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select app.job_uptime(now());
select test.ok('a fresh report of this check still lets the round of the others run',
  (select last_checked_at > now() - interval '1 minute' from uptime_checks where key = 'email'));

-- put it back as the other suites expect it
select public.server_quo_webhook_state(jsonb_build_object('ok', true));
select app.uptime_notify(now());

-- REQ-653 (7070): every alert opens the exact record it is about. For each kind of staff alert the earlier suites raised
-- (one notice of each code and record kind), the link its reader gets (app.alert_path_for: the bell, the pop-up and the phone
-- alert) is a page of their portal, and an alert about a record that exists never opens a home page (an alert about the
-- reader themselves, such as their own jobs today, opens their own page).
create function pg_temp.rec_exists(e text, id uuid) returns boolean language plpgsql as $$
declare t text := app.alert_entity_table(e); r boolean;
begin
  if t is null or id is null then return false; end if;
  execute format('select exists (select 1 from %I where id = $1)', t) into r using id;
  return r;
end $$;
create temp table req653 as
  select x.code, x.entity, x.entity_id, x.event_id, x.user_id, app.alert_path_for(x.user_id, x.url, x.code, x.entity, x.entity_id, x.event_id) as p
    from (select distinct on (n.code, n.entity) n.* from notifications n join notification_catalogue c on c.code = n.code
           where c.audience like 'staff%' order by n.code, n.entity, n.created_at desc) x;
select test.ok('REQ-653: the earlier suites raised many kinds of staff alert', (select count(*) from req653) >= 50);
select test.eq('REQ-653: every staff alert opens a page of its reader''s portal',
  (select string_agg(code || ' ' || p, ', ') from req653 where not app.alert_route_ok(regexp_replace(p, '[?#].*$', ''))), null);
select test.eq('REQ-653: no alert about a record opens a home page',
  (select string_agg(code || ' ' || p, ', ') from req653
    where p in ('/admin', '/staff', '/staff/field') and app.alert_entity_kind(entity) in ('booking', 'record')
      and pg_temp.rec_exists(entity, entity_id) and not (entity in ('user', 'users', 'staff') and entity_id = user_id)), null);
-- REQ-1529 (7950): nor a bare list: the alert names its record, so the tap opens that record
-- (8005: nor the same list with a tab), unless the alert says why it is about a whole page (the column opens)
select test.eq('REQ-1529: an alert about a record opens that record: give it a page in app.alert_target, or a reason in opens',
  (select string_agg(r.code || ' ' || coalesce(e.payload ->> 'rule', '') || ' ' || r.entity || ' ' || p, ', ' order by r.code) from req653 r left join app_events e on e.id = r.event_id
    join notification_catalogue c on c.code = r.code and not exists (select 1 from alert_page_reasons x where x.kind = 'code' and x.code = c.code) left join staff_alert_rules a on a.rule = e.payload ->> 'rule'
    where not exists (select 1 from alert_page_reasons x where x.kind = 'rule' and x.code = a.rule) and not app.alert_link_exact(p) and p !~ '^/staff/field' and app.staff_may_open(r.user_id, coalesce(app.alert_target(r.user_id, p like '/admin%', false, r.entity, r.entity_id, null, null), p))
      and pg_temp.rec_exists(r.entity, r.entity_id) and not (r.entity in ('user', 'users', 'staff') and r.entity_id = r.user_id)), null);
-- 8005: in the source: an alert that names no record links to one thing, or its rule says why it opens a whole page
select test.eq('REQ-1529: an alert raised without a record has an exact link or a reason in alert_page_reasons',
  (select string_agg(distinct x.fn || ' ' || m[1], ', ') from (select p.proname fn, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prokind = 'f') x
    cross join lateral regexp_split_to_table(x.d, 'staff_alert\(') with ordinality s(part, i) cross join lateral regexp_matches(s.part, '^\s*''([a-z_0-9]+)''\s*,\s*''[a-z_]+''\s*,\s*null\s*,') m
    join staff_alert_rules r on r.rule = m[1] and not exists (select 1 from alert_page_reasons x where x.kind = 'rule' and x.code = r.rule)
   where i > 1 and coalesce(substring(s.part from '''path_admin'',\s*(''/[^;]{0,60})'), '') !~ '^''/[^'']*([?&][a-z]+=|/)''\s*\|\|'
     and not (m[1] = 'escalation' and s.part like '%older alerts%')), null);   -- the alerts nobody opened, all at once: their page is Alerts
select test.eq('REQ-1529: a tab, a status or a setting is a list; an id is one thing', (select string_agg(app.alert_link_exact(x)::text, ' ' order by i) from unnest(array[
  '/admin/logs?tab=blocked', '/admin/logs?tab=blocked&id=1', '/admin/self-healing#playbooks', '/admin/settings/usage', '/admin', '/admin/bookings/CC-1', '/admin/field-jobs?job=1']) with ordinality q(x, i)), 'false true false false false true true');
-- 7958: an owner's bill, for somebody who only works in Finance (the owner's page is not theirs)
select test.ok('REQ-1529: Finance opens an owner''s bill on Owner money',
  (select count(*) > 0 and bool_and(app.alert_path_for(sp.user_id, '/staff/money', 'staff_owner_invoice_failed', 'owner_invoice', i.id, null) like '/staff/owner-money?tab=invoices%')
     from staff_profiles sp cross join (select id from owner_invoices order by created_at limit 1) i
    where sp.is_active and sp.staff_type = 'va' and sp.functions = array['finance'] and not app.user_is_admin(sp.user_id)));
-- its reader may open it: the page is for their work (app.staff_page_fns), a To do is in a queue they work
select test.eq('REQ-1529: no staff alert opens a page its reader is refused',
  (select string_agg(code || ' ' || p, ', ' order by code) from req653 where p like '/staff%' and not app.staff_may_open(user_id, p)), null);
select test.mk_user('r1529_cs', 'va', 'cs');
select test.mk_user('r1529_fin', 'va', 'finance');
select test.eq('REQ-1529: a ticket opens the tolls page for Finance and the home page for customer service',
  app.alert_path_for(test.id('r1529_fin'), '/staff/tolls', 'staff_toll_ticket_unmatched', 'toll_ticket', gen_random_uuid(), null) || ' ' ||
  app.alert_path_for(test.id('r1529_cs'), '/staff/tolls', 'staff_toll_ticket_unmatched', 'toll_ticket', gen_random_uuid(), null), '/staff/tolls?bucket=unmatched /staff');
-- every alert a database function raises is known by its record (a record or a list), and every page it names exists
create temp view req1529_src as select p.proname fn, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prokind = 'f';
select test.ok('REQ-1529: the alerts of the database are found', (select count(*) from req1529_src, regexp_matches(d, 'staff_alert\(', 'g')) > 80);
select test.eq('REQ-1529: every alert''s record kind is known (add it to app.alert_entity_kind, and to app.alert_target when it has a page)',
  (select string_agg(distinct m[1], ', ') from req1529_src, regexp_matches(d, 'staff_alert\(\s*''[a-z_:]+''\s*,\s*''([a-z_]+)''', 'g') m where app.alert_entity_kind(m[1]) is null), null);
select test.eq('REQ-1529: every page a staff alert names is a page of the site',
  (select string_agg(distinct fn || ' ' || m[1], ', ') from req1529_src, regexp_matches(d, '''path_(?:admin|staff)'',[^'';]{0,60}''(/(?:admin|staff)[^'']*)''', 'g') m
    where fn <> 'academy_assign_stuck' and not app.alert_route_ok(regexp_replace(m[1], '[?#].*$', '') || case when m[1] like '%/' then 'x' else '' end)), null);
-- REQ-1364 (7583): alerts written with no link open what they are about, not the portal's home page
select test.eq('REQ-1364: money, signing and profile alerts open their own page', concat_ws('|', app.alert_default_path('owner_payout_bank_needed', null, null), app.alert_default_path('owner_sign_reminder', null, null),
  app.alert_default_path('renter_data_check', null, null), app.alert_default_path('staff_payout_bank_needed', null, null)), '/owner/banking|/owner/sign|/account/profile|/staff/my-pay');
select test.eq('REQ-1364: a customer''s notice about a booking opens that booking', app.alert_default_path('renter_damage_found', 'booking', (select id from bookings where booking_number is not null order by booking_number limit 1)),
  '/account/bookings/' || (select booking_number from bookings where booking_number is not null order by booking_number limit 1));
select test.eq('REQ-1364: every phone alert has a page', (select string_agg(code, ', ' order by code) from notification_catalogue
  where push_topic is not null and link_path is null and audience <> 'partner' and app.alert_default_path(code, null, null) is null), null);
-- the pages added after release 48 are pages (they opened the home page before 7070)
select test.ok('REQ-653: the Admin weekly call and staff rewards are pages', app.alert_route_ok('/admin/admin-call') and app.alert_route_ok('/staff/rewards'));
-- a field expense has no Admin page of its own: the Admin opens Field pay's spending tab, Finance opens Field spending
select test.eq('REQ-653: an alert about a field expense opens the spending list, not the home page',
  app.alert_target(null, true, false, 'field_spend', gen_random_uuid()) || ' ' || app.alert_target(null, false, false, 'field_spend', gen_random_uuid()),
  '/admin/money/field-pay?tab=spending /staff/field-spending');
-- a customer notice written without a link opens the booking or car it names
select test.eq('REQ-653: an offer ready opens that offer', app.alert_default_path('renter_offer_ready', 'booking', (select id from bookings where booking_number is not null order by booking_number limit 1)),
  '/account/bookings/' || (select booking_number from bookings where booking_number is not null order by booking_number limit 1) || '/offer');
select test.ok('REQ-653: a ticket on an owner''s car opens the car',
  coalesce(app.alert_default_path('owner_toll_ticket', 'toll_ticket', (select id from toll_tickets where vehicle_id is not null limit 1)) like '/owner/vehicles/%-%', true));
select test.eq('REQ-653: a notice with no record keeps its page', app.alert_default_path('renter_offer_ready', null, null), '/account/bookings');
select test.eq('REQ-653: 5992''s pages and portal fallbacks stay (7070 wraps them)',
  concat_ws('|', app.alert_default_path('staff_booking_request_new', null, null), app.alert_default_path('owner_stage_listed', null, null),
            app.alert_default_path('renter_booking_reminder', 'booking', (select id from bookings where booking_number is not null order by booking_number limit 1)),
            app.alert_default_path('investor_something_new', null, null)),
  '/staff/requests|/owner/vehicles|/account/bookings/' || (select booking_number from bookings where booking_number is not null order by booking_number limit 1) || '|/investor');
-- REQ-402: the alert rule table routes each alert by role. A hot visitor reaches the Admins and the customer service and
-- Sales staff on duty, not Fleet; a test account never gets one; the same alert raised twice is sent once.
select test.mk_user('r402_admin', 'admin');
select test.mk_user('r402_sales', 'va', 'sales');
select test.mk_user('r402_fleet', 'va', 'fleet');
select test.mk_user('r402_test_sales', 'va', 'sales');
update users set email = 'delivered+verify-r402-sales@resend.dev' where id = test.id('r402_test_sales');
insert into chat_staff_prefs (user_id, last_seen_at) values (test.id('r402_sales'), now()), (test.id('r402_fleet'), now()), (test.id('r402_test_sales'), now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
select test.eq('REQ-402: a hot visitor goes to the Admin and the Sales person on duty, never Fleet or a test account',
  (select string_agg(w, ' ' order by w) from (
     select case u.user_id when test.id('r402_admin') then 'admin' when test.id('r402_sales') then 'sales'
                           when test.id('r402_fleet') then 'fleet' when test.id('r402_test_sales') then 'test' end w
       from app.staff_alert_users('staff_hot_visitor', '{}'::jsonb) u
      where u.user_id in (test.id('r402_admin'), test.id('r402_sales'), test.id('r402_fleet'), test.id('r402_test_sales'))) x),
  'admin sales');
select app.staff_alert('staff_hot_visitor', 'visitor', test.id('r402_visit'), 'r402', 'Hot visitor', 'Viewed 6 cars');
select app.staff_alert('staff_hot_visitor', 'visitor', test.id('r402_visit'), 'r402', 'Hot visitor', 'Viewed 6 cars');
select test.eq('REQ-402: the same alert raised twice is one event',
  (select count(*)::int from app_events e where e.code like 'staff_alert_%' and e.payload ->> 'kind' = 'staff_hot_visitor:r402'), 1);

-- REQ-1529 (8027): a live chat whose visitor left ends by itself after a quiet week, and its To do with it; nothing is sent
insert into chat_conversations (id, token, number, status, name, email, created_at, last_message_at, last_visitor_at, followup_at)
  select test.id('r1529:' || k), 'r1529' || k || repeat('0', 55), 'LC-R' || k, 'waiting', 'R1529 ' || k, 'r1529.' || k || '@example.test', now() - d, now() - d, now() - d, now() - d
    from (values ('old', interval '8 days'), ('new', interval '6 days')) v(k, d);
insert into chat_messages (conversation_id, sender, body) select test.id('r1529:' || k), 'visitor', 'Do you have a van?' from (values ('old'), ('new')) v(k);
update chat_conversations c set last_message_at = c.created_at, followup_at = c.created_at, status = 'waiting',
       followup_task_id = app.raise_task(p_type => 'chat_contact', p_queue => 'cs', p_title => 'Follow up: ' || c.number, p_related_table => 'chat_conversations', p_related_id => c.id, p_dedupe => 'chat-followup:' || c.id)
 where c.id in (test.id('r1529:old'), test.id('r1529:new'));
create temp table r1529_sent as select count(*) n from notification_outbox;
select app.job_chat_auto_close(); select app.job_chat_auto_close();
select test.eq('REQ-1529: after a quiet week the chat and its To do end, a younger one waits on',
  (select string_agg(c.number || ' ' || c.status || ' ' || t.status, ', ' order by c.number) from chat_conversations c join tasks t on t.id = c.followup_task_id where c.id in (test.id('r1529:old'), test.id('r1529:new'))),
  'LC-Rnew waiting open, LC-Rold closed cancelled');
select test.eq('REQ-1529: and nobody is written to', (select count(*) from notification_outbox) - (select n from r1529_sent), 0::bigint);
-- REQ-1529 (8027): a function that writes a portal alert by itself gives it an exact address too, unless it is about the whole page
select test.eq('REQ-1529: no function writes an alert by hand that opens a list',
  (select string_agg(distinct p.proname || ' ' || m[1], ', ') from pg_proc p, lateral regexp_matches(p.prosrc, '''(?:https://carmacars.ca)?(/(?:admin|staff|field|owner)[a-z/_?=#&-]*)''', 'g') m
    where p.pronamespace = 'app'::regnamespace and p.prosrc ~ 'insert into (public\.)?notifications' and m[1] !~ '[/=]$' and not app.alert_link_exact(m[1])
      -- every deposit that waits, the data check, the email service, and the start of an address that ends in the document
      and p.proname not in ('deposit_review_chase', 'job_data_health', 'outbox_claim_0018', 'outbox_claim_pre0530', 'outbox_defer', 'sign_request_create_0044')), null::text);
