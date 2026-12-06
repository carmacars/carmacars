-- 99: 5770 lead routing, claims and the call before an offer (REQ-562, REQ-581, REQ-583, REQ-688, REQ-690). Fixtures start
-- with "lr5" and "LR5".
select test.suite('99 req562 lead routing and claims');
-- other files change the claim windows: this file checks 15 minutes for a renter lead and a day for an owner lead
update sales_lead_settings set claim_minutes = claim_minutes || '{"renter": 15, "owner": 1440}'::jsonb where id;
-- other files set the lead cap to 1: this file claims two leads for one person
update sales_lead_settings set lead_cap_base = greatest(lead_cap_base, 5), lead_cap_max = greatest(lead_cap_max, 5) where id;

select test.mk_user('lr5_admin', 'admin');
select test.mk_user('lr5_cs', 'va', 'cs');
select test.mk_user('lr5_s1', 'va', 'sales');
select test.mk_user('lr5_s2', 'va', 'sales');
select test.mk_user('lr5_mgr', 'va', 'sales');
update staff_profiles set is_manager = true where user_id = test.id('lr5_mgr');
select test.mk_owner('lr5_o');
select test.mk_vehicle('LR5V', 'lr5_o');
select test.mk_renter('lr5_r');

create function test.lr5(p_user text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create function test.lr5_lead(p_label text, p_kind text, p_ago interval, p_payload jsonb default '{}'::jsonb) returns uuid language sql as $$
  insert into leads (id, kind, source, name, email, phone, message, payload, status, created_at)
  values (test.id('lead:lr5' || p_label), p_kind, 'web', 'Lr5 ' || p_label, 'lr5' || p_label || '@example.test', null, 'Hello', p_payload, 'new', now() - p_ago)
  returning id $$;
create function test.lr5_sees(p_user text, p_label text) returns boolean language sql as $$
  select app.sl_sees(test.id(p_user), (select l from leads l where l.id = test.id('lead:lr5' || p_label))) $$;

-- ================================================================ 1. routing windows (REQ-690)
select test.lr5_lead('new', 'contact', interval '2 minutes');
select test.lr5_lead('ten', 'contact', interval '12 minutes');
select test.lr5_lead('old', 'contact', interval '20 minutes');
select test.eq('routing: a lead 2 minutes old is for the Admins and customer service only',
  test.lr5_sees('lr5_admin', 'new') || '/' || test.lr5_sees('lr5_cs', 'new') || '/' || test.lr5_sees('lr5_mgr', 'new') || '/' || test.lr5_sees('lr5_s1', 'new'), 'true/true/false/false');
select test.eq('routing: at 12 minutes the Sales managers see it, the rest of Sales not yet',
  test.lr5_sees('lr5_mgr', 'ten') || '/' || test.lr5_sees('lr5_s1', 'ten'), 'true/false');
select test.eq('routing: at 20 minutes all Sales see it', test.lr5_sees('lr5_s1', 'old') || '/' || test.lr5_sees('lr5_s2', 'old'), 'true/true');
select test.throws('routing: Sales cannot claim a lead still in its window', format($$select test.lr5('lr5_s1', 'va_do', 'lead_claim', jsonb_build_object('lead', %L))$$, test.id('lead:lr5new')), 'Lead not found');
update leads set assigned_to = test.id('lr5_s2') where id = test.id('lead:lr5new');
select test.ok('routing: a lead assigned to a salesperson is theirs at once', test.lr5_sees('lr5_s2', 'new'));
update leads set assigned_to = null where id = test.id('lead:lr5new');

-- the alert waves
insert into app_events (code, entity, entity_id, payload, dedupe_key) values
  ('staff_lead_new', 'lead', test.id('lead:lr5ten'), jsonb_build_object('lead_id', test.id('lead:lr5ten'), 'alert_title', 'New lead'), 'lr5-ev-ten'),
  ('staff_lead_new', 'lead', test.id('lead:lr5old'), jsonb_build_object('lead_id', test.id('lead:lr5old'), 'alert_title', 'New lead'), 'lr5-ev-old');
select app.job_lead_waves();
select test.eq('waves: 12 minutes alerts the managers, 20 minutes all Sales',
  (select string_agg(case e.entity_id when test.id('lead:lr5ten') then 'ten' else 'old' end || ':' || (e.payload ->> 'wave'), ',' order by e.entity_id = test.id('lead:lr5ten'))
     from app_events e where e.entity_id in (test.id('lead:lr5ten'), test.id('lead:lr5old')) and e.payload ? 'wave'), 'old:sales,ten:managers');
select app.job_lead_waves();
select test.eq('waves: once each, however often the job runs', (select count(*) from app_events e where e.entity_id in (test.id('lead:lr5ten'), test.id('lead:lr5old')) and e.payload ? 'wave')::int, 2);
insert into chat_staff_prefs (user_id, last_seen_at) values (test.id('lr5_s1'), now()), (test.id('lr5_mgr'), now()), (test.id('lr5_cs'), now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
select test.eq('waves: when the lead comes in, customer service on duty is told and Sales is not',
  (select bool_or(u.user_id = test.id('lr5_cs')) || '/' || bool_or(u.user_id in (test.id('lr5_s1'), test.id('lr5_mgr'))) from app.lead_alert_users('staff_lead_new', '{}') u), 'true/false');
select test.eq('waves: the managers wave reaches the manager only',
  (select string_agg(u.user_id::text, ',') from app.lead_alert_users('staff_lead_new', '{"wave": "managers"}') u where u.user_id in (test.id('lr5_s1'), test.id('lr5_mgr'), test.id('lr5_cs'))), test.id('lr5_mgr')::text);
select test.eq('waves: the Sales wave reaches the rest of Sales',
  (select string_agg(u.user_id::text, ',') from app.lead_alert_users('staff_lead_new', '{"wave": "sales"}') u where u.user_id in (test.id('lr5_s1'), test.id('lr5_mgr'), test.id('lr5_cs'))), test.id('lr5_s1')::text);

-- ================================================================ 2. claim before contact (REQ-562), hidden claims (REQ-581)
select test.throws('claim first: a call logged on an unclaimed lead is refused', format($$select test.lr5('lr5_s1', 'va_do', 'lead_contact', jsonb_build_object('lead', %L, 'channel', 'call'))$$, test.id('lead:lr5old')),
  'Claim this lead first%');
select test.ok('claim first: the row tells the buttons', (select (app.sl_row(l, test.id('lr5_s1')) ->> 'claim_first')::boolean from leads l where l.id = test.id('lead:lr5old')));
select test.lives('claim first: a note needs no claim', format($$select test.lr5('lr5_s1', 'va_do', 'lead_contact', jsonb_build_object('lead', %L, 'channel', 'note', 'note', 'Tried the chat'))$$, test.id('lead:lr5old')));
delete from lead_claims where lead_id = test.id('lead:lr5old');
select test.lr5('lr5_s1', 'va_do', 'lead_claim', jsonb_build_object('lead', test.id('lead:lr5old')));
select test.lives('claim first: once claimed, the call is logged', format($$select test.lr5('lr5_s1', 'va_do', 'lead_contact', jsonb_build_object('lead', %L, 'channel', 'call'))$$, test.id('lead:lr5old')));
select test.lives('claim first: an Admin is not asked', format($$select app.lead_claim_guard(%L, %L)$$, test.id('lr5_admin'), test.id('lead:lr5ten')));
select test.eq('hidden: the claimed lead is gone for another salesperson, still there for the holder, customer service and an Admin',
  test.lr5_sees('lr5_s2', 'old') || '/' || test.lr5_sees('lr5_s1', 'old') || '/' || test.lr5_sees('lr5_cs', 'old') || '/' || test.lr5_sees('lr5_admin', 'old'), 'false/true/true/true');
select test.ok('hidden: not in the other salesperson''s list', not exists (select 1 from jsonb_array_elements(test.lr5('lr5_s2', 'va_read', 'sales_leads', '{"q": "lr5", "status": "all"}') -> 'rows') x
  where x ->> 'id' = test.id('lead:lr5old')::text));

-- ================================================================ 3. claim windows (REQ-581)
select test.eq('windows: renter leads 15 minutes, owner leads a day', app.sl_window('renter') || '/' || app.sl_window('owner'), '15/1440');
update lead_claims set expires_at = now() + interval '5 minutes' where lead_id = test.id('lead:lr5old');
select test.lr5('lr5_s1', 'va_do', 'lead_contact', jsonb_build_object('lead', test.id('lead:lr5old'), 'channel', 'text'));
select test.eq('windows: a text adds 15 minutes to the claim (5 left, now 20)', (select round(extract(epoch from (expires_at - now())) / 60)::int from lead_claims where lead_id = test.id('lead:lr5old')), 20);
update lead_claims set expires_at = now() + interval '2 minutes' where lead_id = test.id('lead:lr5old');
select test.lr5('lr5_s1', 'va_read', 'sales_lead', jsonb_build_object('id', test.id('lead:lr5old')));
select test.eq('windows: opening the lead page renews the claim to 15 minutes from now', (select round(extract(epoch from (expires_at - now())) / 60)::int from lead_claims where lead_id = test.id('lead:lr5old')), 15);
select test.lr5_lead('own', 'owner_program', interval '1 day');
select test.lr5('lr5_s1', 'va_do', 'lead_claim', jsonb_build_object('lead', test.id('lead:lr5own')));
select test.eq('windows: an owner lead claim holds a day', (select round(extract(epoch from (expires_at - now())) / 3600)::int from lead_claims where lead_id = test.id('lead:lr5own')), 24);
select test.lr5('lr5_s1', 'va_do', 'lead_contact', jsonb_build_object('lead', test.id('lead:lr5own'), 'channel', 'email'));
select test.eq('windows: each interaction with an owner lead adds another day', (select round(extract(epoch from (expires_at - now())) / 3600)::int from lead_claims where lead_id = test.id('lead:lr5own')), 48);
select test.throws('settings: a claim holds at most a day', format($$select test.lr5('lr5_admin', 'admin_do', 'sales_lead_settings_save', '{"owner_minutes": 1441}')$$), '%1 to 1440 minutes%');

-- ================================================================ 4. a call before the first offer (REQ-583)
select test.mk_booking('LR5-1', 'LR5V', 'lr5_r', to_char(now() + interval '10 days', 'YYYY-MM-DD HH24:MI'), to_char(now() + interval '12 days', 'YYYY-MM-DD HH24:MI'), 'requested');
create temp table lr5_t as select app.phone_thread_for('+14165550871') t;
select test.throws('offer: Sales cannot send the first offer before calling', format($$select app.send_offer(%L, %L)$$, test.id('booking:LR5-1'), test.id('lr5_s1')), 'Call the customer first%');
insert into phone_activity (thread_id, kind, direction, status, sent_by, renter_id) select (t).id, 'call', 'out', 'no answer', test.id('lr5_s1'), test.id('renter:lr5_r') from lr5_t;
select test.throws('offer: one unanswered call is not enough', format($$select app.send_offer(%L, %L)$$, test.id('booking:LR5-1'), test.id('lr5_s1')), 'Call the customer first%');
select test.ok('offer: a call by someone else does not count for this salesperson', not app.sales_call_ok(test.id('lr5_s2'), test.id('renter:lr5_r')));
insert into phone_activity (thread_id, kind, direction, status, sent_by, renter_id) select (t).id, 'call', 'out', 'no answer', test.id('lr5_s1'), test.id('renter:lr5_r') from lr5_t;
select test.eq('offer: after two calls the offer goes', app.send_offer(test.id('booking:LR5-1'), test.id('lr5_s1')), 1);
insert into phone_activity (thread_id, kind, direction, status, sent_by, renter_id, answered_at, duration_seconds)
  select (t).id, 'call', 'in', 'completed', test.id('lr5_s2'), test.id('renter:lr5_r'), now(), 90 from lr5_t;
select test.ok('offer: one call that connected is enough', app.sales_call_ok(test.id('lr5_s2'), test.id('renter:lr5_r')));

-- ================================================================ 5. hottest first (REQ-688)
select test.lr5_lead('hotnow', 'other', interval '3 days', jsonb_build_object('merged', jsonb_build_array(jsonb_build_object('received_at', now() - interval '5 minutes'))));
select test.lr5_lead('cold', 'other', interval '3 days');
select test.ok('hottest: a person who wrote again 5 minutes ago ranks above an older quiet lead',
  app.sl_priority((select l from leads l where l.id = test.id('lead:lr5hotnow'))) > app.sl_priority((select l from leads l where l.id = test.id('lead:lr5cold'))));
select test.lr5_lead('pickup', 'other', interval '3 days', jsonb_build_object('pickup_at', to_char(now() + interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')));
select test.eq('hottest: a pickup within two days adds 20', app.sl_priority((select l from leads l where l.id = test.id('lead:lr5pickup'))) - app.sl_priority((select l from leads l where l.id = test.id('lead:lr5cold'))), 20);
select test.lr5_lead('badpickup', 'other', interval '3 days', '{"pickup_at": "2026-02-30 morning"}'::jsonb);
select test.lives('hottest: a pickup value that is not a time does not break the sorted list', $$select test.lr5('lr5_admin', 'admin_read', 'sales_leads', '{"q": "lr5", "sort": "priority"}')$$);
select test.eq('hottest: and it scores like a lead without one', app.sl_priority((select l from leads l where l.id = test.id('lead:lr5badpickup'))), app.sl_priority((select l from leads l where l.id = test.id('lead:lr5cold'))));

-- ================================================================ 6. who the new-lead alerts reach, through the notification path
insert into app_events (code, entity, entity_id, payload, dedupe_key) values
  ('staff_lead_new', 'lead', test.id('lead:lr5cold'), jsonb_build_object('lead_id', test.id('lead:lr5cold')), 'lr5-ev-cold');
select test.eq('alerts: the real recipients of a new lead are the Admins and customer service, not Sales',
  (select bool_or(r.user_id = test.id('lr5_cs')) || '/' || coalesce(bool_or(r.user_id in (test.id('lr5_s1'), test.id('lr5_mgr'))), false)
     from app_events e, app.notification_recipients(e, (select c from notification_catalogue c where c.code = 'staff_lead_new')) r where e.dedupe_key = 'lr5-ev-cold'), 'true/false');
select test.mk_user('lr5_fin', 'va', 'finance');
select test.lives('claim first: staff without Sales are not asked', format($$select app.lead_claim_guard(%L, %L)$$, test.id('lr5_fin'), test.id('lead:lr5ten')));
