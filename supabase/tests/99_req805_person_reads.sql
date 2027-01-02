-- 99: REQ-805, the lead page reads (6100); REQ-1053, the Messages list and badge (6603). app.person_phone and app.person_sessions find the same rows as before, by index:
-- a call on the lead, a text on a thread with the person's number, a visit with their email, a visit from the chat of the lead.
-- Fixtures start with "p805"; every address is example.test.
select test.suite('99 person reads for the lead page');
insert into leads (id, kind, email, phone, name, message) values (test.id('lead:p805'), 'contact', 'p805@example.test', '416-555-0805', 'P 805', 'hi');
insert into phone_threads (id, number) values (test.id('thr:p805a'), '+14165550805'), (test.id('thr:p805b'), '+14165550899');
insert into phone_activity (id, thread_id, kind, direction, body, lead_id) values
  (test.id('act:p805lead'), test.id('thr:p805b'), 'call', 'in', 'on the lead', test.id('lead:p805')),
  (test.id('act:p805thread'), test.id('thr:p805a'), 'text', 'in', 'on the number', null),
  (test.id('act:p805other'), test.id('thr:p805b'), 'text', 'in', 'someone else', null);
insert into phone_activity (id, thread_id, kind, direction, body, started_at) values
  (test.id('act:p805old'), test.id('thr:p805a'), 'text', 'in', 'older than a year', now() - interval '400 days');
select test.eq('calls and texts: on the lead, on the number, not another person, not older than the window',
  (select string_agg(a.body, ',' order by a.body) from app.person_phone(jsonb_build_object('leads', jsonb_build_array(test.id('lead:p805')), 'emails', '[]'::jsonb, 'phones', jsonb_build_array('+14165550805'))) a),
  'on the lead,on the number');
insert into chat_conversations (id, lead_id, visitor_id) values (test.id('chat:p805'), test.id('lead:p805'), test.id('vis:p805chat'));
insert into visitor_sessions (id, visitor_id, known_email) values
  (test.id('ses:p805mail'), test.id('vis:p805mail'), 'P805@example.test'),
  (test.id('ses:p805chat'), test.id('vis:p805chat'), null),
  (test.id('ses:p805other'), test.id('vis:p805other'), 'other@example.test');
select test.eq('visits: by the email (any case) and by the chat of the lead, not another visitor',
  (select count(*) || ':' || bool_and(s.id in (test.id('ses:p805mail'), test.id('ses:p805chat')))::text
     from app.person_sessions(jsonb_build_object('leads', jsonb_build_array(test.id('lead:p805')), 'emails', jsonb_build_array('p805@example.test'), 'phones', '[]'::jsonb)) s),
  '2:true');

-- REQ-1053 (6603): the Messages list reads each conversation once and the top bar badge is kept 30 seconds a person.
-- Fixtures start with "m1053"; every address is example.test.
select test.mk_user('m1053cs', 'va', 'cs');
select test.mk_renter('m1053a'); select test.mk_renter('m1053b');
insert into messages (direction, channel, body, renter_id, status, occurred_at) values
  ('inbound', 'email', 'a asks', test.id('renter:m1053a'), 'received', app.msg_staff_epoch() + interval '1 second'),
  ('outbound', 'email', 'we answer', test.id('renter:m1053a'), 'sent', app.msg_staff_epoch() + interval '2 seconds'),
  ('inbound', 'portal', 'a asks again', test.id('renter:m1053a'), 'received', app.msg_staff_epoch() + interval '3 seconds'),
  ('inbound', 'email', 'b asks', test.id('renter:m1053b'), 'received', app.msg_staff_epoch() + interval '1 second'),
  ('inbound', 'email', 'b asks again', test.id('renter:m1053b'), 'received', app.msg_staff_epoch() + interval '2 seconds');
select test.eq('list: unread counts only what came after our last reply; waiting from the first message after it',
  (select string_agg(r.last_body || '=' || r.unread || ':' || coalesce(extract(epoch from r.waiting_since - app.msg_staff_epoch())::text, '-'), ', ' order by r.last_body)
     from app.msg_list_rows(test.id('m1053cs')) r where r.convo in ('r:' || test.id('renter:m1053a'), 'r:' || test.id('renter:m1053b'))),
  'a asks again=1:3.000000, b asks again=2:1.000000');
select test.eq('a Sales member does not list a renter who is not theirs',
  (select count(*) from app.msg_list_rows(test.mk_user('m1053sales', 'va', 'sales')) r where r.convo = 'r:' || test.id('renter:m1053a')), 0);
create temp table m1053 as select (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int as n;
insert into messages (direction, channel, body, owner_id, status, occurred_at)
  values ('inbound', 'email', 'owner asks', test.mk_owner('m1053o'), 'received', app.msg_staff_epoch() + interval '1 second');
select test.eq('badge: kept for 30 seconds (a new message shows at the next count)',
  (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int, (select n from m1053));
select public.server_msg(test.id('m1053cs'), 'read', jsonb_build_object('key', 'r:' || test.id('renter:m1053a')));
select test.eq('badge: reading a conversation counts again at once',
  (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int,
  (select count(*)::int from app.msg_list_rows(test.id('m1053cs')) r where r.unread > 0 and not r.muted));
select test.ok('badge: the read conversation no longer counts',
  (select r.unread = 0 from app.msg_list_rows(test.id('m1053cs')) r where r.convo = 'r:' || test.id('renter:m1053a')));

-- 7643 (REQ-1372): a customer conversation any staff member opened counts for no one; an opened page reads its alert.
-- Fixtures start with "n1372"; every address is example.test.
select test.mk_user('n1372a', 'va', 'cs'); select test.mk_user('n1372b', 'va', 'cs');
select test.mk_renter('n1372r');
insert into messages (direction, channel, body, renter_id, status, occurred_at)
  values ('inbound', 'email', 'n asks', test.id('renter:n1372r'), 'received', app.msg_staff_epoch() + interval '1 second');
select test.eq('7643: unread for the second person before anyone opens it',
  (select r.unread from app.msg_list_rows(test.id('n1372b')) r where r.convo = 'r:' || test.id('renter:n1372r')), 1);
select app.staff_alert('msg_handover', 'user', test.id('n1372b'), 'n1372', 'Handed to you', 'x',
  jsonb_build_object('assigned_to', test.id('n1372b'), 'path_staff', '/staff/messages?c=r:' || test.id('renter:n1372r')));
select app.staff_alert('msg_handover', 'user', test.id('n1372b'), 'n1372page', 'Open the page', 'x',
  jsonb_build_object('assigned_to', test.id('n1372b'), 'path_staff', '/staff/leads/n1372'));
select app.process_events(100000);
select test.eq('7643: two alerts wait', app.server_alert_unread(test.id('n1372b')), 2);
select test.eq('7643: the Messages list alone reads no conversation alert', public.server_alert_seen(test.id('n1372b'), '/staff/messages'), 2);
select public.server_msg(test.id('n1372a'), 'thread', jsonb_build_object('key', 'r:' || test.id('renter:n1372r')));
select test.eq('7643: opened by one, unread for no one, still waiting',
  (select r.unread || ':' || (r.waiting_since is not null)::text from app.msg_list_rows(test.id('n1372b')) r where r.convo = 'r:' || test.id('renter:n1372r')), '0:true');
select test.eq('7643: and its alert is read for the other person', app.server_alert_unread(test.id('n1372b')), 1);
select test.eq('7643: opening the page an alert points at reads it', public.server_alert_seen(test.id('n1372b'), '/staff/leads/n1372?tab=x'), 0);
select app.staff_alert('msg_handover', 'user', test.id('n1372b'), 'n1372rec', 'One record', 'x',
  jsonb_build_object('assigned_to', test.id('n1372b'), 'path_staff', '/staff/leads?lead=n1372'));
select app.staff_alert('msg_handover', 'user', test.id('n1372b'), 'n1372g', 'Team', 'x',
  jsonb_build_object('assigned_to', test.id('n1372b'), 'path_staff', '/staff/messages?c=g:n1372'));
select app.process_events(100000);
select test.eq('7643: the list of a page does not read a record that was not opened', public.server_alert_seen(test.id('n1372b'), '/staff/leads'), 2);
select test.eq('7643: a conversation key written as %3A is the same page', public.server_alert_seen(test.id('n1372b'), '/staff/messages?c=g%3An1372'), 1);
select test.eq('7643: the record itself reads it', public.server_alert_seen(test.id('n1372b'), '/staff/leads?lead=n1372'), 0);
insert into messages (direction, channel, body, renter_id, status, occurred_at)
  values ('inbound', 'email', 'n asks again', test.id('renter:n1372r'), 'received', clock_timestamp() + interval '1 second');
select test.eq('7643: a new message counts again',
  (select r.unread from app.msg_list_rows(test.id('n1372a')) r where r.convo = 'r:' || test.id('renter:n1372r')), 1);

-- 7403 (REQ-1053): the date search and the Messages list stay fast: the per-car price functions never read all of program_settings,
-- the small ones keep their plan, and the settings read this way is the row app.settings() starts from, also right after a change.
select test.eq('7403: no per-car function reads the whole settings row',
  (select count(*) from unnest(array['app.delivery_fee(uuid, text, jsonb)', 'app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb)',
     'app.price_quote(uuid, timestamptz, timestamptz, jsonb)', 'app.max_rental_days_now()', 'app.rentalcover_check_pre5820(uuid)',
     'app.turnaround_minutes(uuid)', 'app.unpaid_hold_until(bookings)']::regprocedure[]) f
    where pg_get_functiondef(f) ~ 'app\.settings\('), 0);
select test.ok('7403: the settings read by column are the same settings',
  (select (n.hst_bps, n.max_rental_days, n.delivery_base_cents, n.rentalcover_max_vehicle_value_cents) is not distinct from
          (s.hst_bps, s.max_rental_days, s.delivery_base_cents, s.rentalcover_max_vehicle_value_cents) from app.settings_now() n, app.settings() s));
select test.eq('7403: the list and the open conversation agree on the last message and who sent it',
  (select count(*) from app.msg_list_rows(test.id('m1053cs')) r
     cross join lateral (select i.body, i.by from app.msg_items(r.convo, 1) i) i
    where r.kind <> 'g' and (r.last_body, r.last_by) is distinct from (i.body, i.by)), 0);
select test.ok('7403: who may read is asked once per conversation, and the raw items are for the server only',
  pg_get_functiondef('app.msg_list_rows(uuid, text)'::regprocedure) like '%keys as materialized%'
  and not has_function_privilege('authenticated', 'app.msg_items_raw(text, integer)', 'execute')
  and not has_function_privilege('anon', 'app.settings_now()', 'execute'));

-- 8052 (REQ-1053): the work of one list does not grow with the texts in it: who typed a text is looked up for the line shown, not for
-- every text ever sent, and who counts as a reader once a person. The search plans its per-car functions once and reads only the settings it needs.
insert into phone_threads (id, number, renter_id, match_kind) values (test.id('thr:w1053'), '+14165551053', test.id('renter:m1053a'), 'renter');
insert into phone_activity (id, thread_id, kind, direction, body, started_at, renter_id)
  select test.id('act:w1053' || n), test.id('thr:w1053'), 'text', 'out', 'w1053 typed ' || n, app.msg_staff_epoch() + interval '1 hour' + n * interval '1 minute', test.id('renter:m1053a') from generate_series(1, 200) n;
do $t$
declare v uuid := test.id('m1053cs'); v_list bigint; v_by text; v_typed bigint; v_staff bigint;
begin
  set local track_functions = 'all';
  select count(*), max(r.last_by) filter (where r.convo = 'r:' || test.id('renter:m1053a')) into v_list, v_by from app.msg_list_rows(v) r;
  select coalesce(sum(calls) filter (where funcname = 'text_by_person'), 0), coalesce(sum(calls) filter (where funcname = 'msg_staff'), 0) into v_typed, v_staff from pg_stat_xact_user_functions;
  perform test.eq('8052: the line shown still says who typed it', v_by, 'Staff (typed in Quo)');
  perform test.ok('8052: a list asks who typed a text once a conversation at most, and who is staff once a person (' || v_list || ' listed, ' || v_typed || ', ' || v_staff || ')',
    v_typed between 1 and v_list and v_staff <= (select count(distinct user_id) from user_roles where role in ('admin', 'va', 'field')));
end $t$;
-- REQ-1567: with more than 300 conversations the list holds the newest 300
do $t$
declare v uuid := test.id('m1053cs'); v_got text[]; v_want text[];
begin
  for n in 1..310 loop perform test.mk_renter('m1567x' || n); end loop;
  insert into messages (direction, channel, body, renter_id, status, occurred_at)
    select 'inbound', 'email', 'm1567 ' || n, test.id('renter:m1567x' || n), 'received', now() - (400 - n) * interval '1 minute' from generate_series(1, 310) n;
  select array_agg(x ->> 'convo' order by x ->> 'convo') into v_got from jsonb_array_elements(public.server_msg(v, 'list', '{}'::jsonb) -> 'rows') x;
  select array_agg(convo order by convo) into v_want from (select r.convo from app.msg_list_rows(v) r order by r.pinned desc, r.last_at desc nulls last limit 300) t;
  perform test.ok('REQ-1567 the list holds the newest 300 conversations', cardinality(v_got) = 300 and v_got = v_want);
end $t$;
select test.eq('8052: nothing the search asks for each car is a sql function with a search_path (planned again on every call)',
  (select string_agg(p.proname, ', ') from pg_proc p join pg_language l on l.oid = p.prolang
    where p.pronamespace = 'app'::regnamespace and l.lanname = 'sql' and p.proname in ('has_role', 'my_renter_id', 'rentalcover_check', 'vehicle_coverage_types', 'card_part_paid', 'booking_all_in',
      'booking_all_in_pre2370', 'keeping_until', 'car_kept_by', 'extension_asked_until', 'agreed_return', 'extension_holds', 'price_limits_for', 'price_line', 'coverage_term', 'offer_held', 'back_by_word', 'text_by_person')), null);
do $t$
declare r text; v text := '';
begin
  for r in execute 'explain (verbose, costs off) select x.hst_bps from app.settings_now() x' loop v := v || r || E'\n'; end loop;
  perform test.ok('8052: one setting reads one column, not a row of all of them', v like '%hst_bps%' and v not like '%NULL::%' and v not like '%max_rental_days%');
end $t$;

-- 7405 (REQ-938): the staff Leads page asks about the person and each lead with kept plans, and a load test's errors are not the site's
select test.eq('7405: no question asked per lead is a sql function (planned again on every call)',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
    where n.nspname = 'app' and l.lanname = 'sql' and (p.proname in ('sl_sees', 'sl_listed', 'sl_type', 'sl_route_ok', 'user_is_admin', 'user_va_has', 'staff_gate_ok',
      'staff_fully_onboarded', 'staff_is_test', 'email_is_test') or p.proname ~ '^sl_row')), 0);
select test.ok('7405: not onboarded is still kept out while the onboarding switch is on, onboarded is let in',
  (select coalesce(bool_and(app.staff_fully_onboarded(sp.user_id) = (not coalesce((app.settings()).staff_onboarding_gate, false) or app.user_is_admin(sp.user_id)
      or coalesce(sp.onboarding_exempt or sp.onboarding_done, true) or app.staff_is_test(sp.user_id))), true) from staff_profiles sp) and app.staff_fully_onboarded(null));
select test.ok('7405: load_test errors are kept and left out of the real ones',
  (select pg_get_constraintdef(oid) like '%load_test%' from pg_constraint where conname = 'client_errors_kind_check')
  and pg_get_functiondef('app.site_errors(uuid, jsonb)'::regprocedure) like '%when ''real'' then e.kind in (''server'', ''crash'')%');

-- 7041 (REQ-215): each intent signal says where it came from: a call gives the budget and the length, the newer lead form
-- the class; with no class said, the class of the cars viewed on the site. Fixtures start with "i7041"; addresses example.test.
insert into leads (id, kind, email, phone, name, message, created_at) values
  (test.id('lead:i7041'), 'contact', 'i7041@example.test', '416-555-7041', 'I 7041', 'Looking for an SUV', now() - interval '1 hour'),
  (test.id('lead:i7041b'), 'contact', 'i7041b@example.test', '416-555-7042', 'I 7041 B', 'hello', now() - interval '1 hour');
insert into phone_threads (id, number) values (test.id('thr:i7041'), '+14165557041');
insert into phone_activity (id, thread_id, kind, direction, body, lead_id, started_at) values
  (test.id('act:i7041'), test.id('thr:i7041'), 'call', 'in', 'I need a car for 2 weeks, budget $500 a week', test.id('lead:i7041'), now() - interval '2 hours');
select test.eq('7041: budget and length from the call, the class from the lead form',
  (select (j -> 'from' -> 'budget' ->> 'from') || '/' || (j -> 'from' -> 'duration_days' ->> 'from') || '/' || (j -> 'from' -> 'car_class' ->> 'from')
          || '/' || (j -> 'signals' ->> 'car_class') || '/' || (j -> 'signals' ->> 'duration_days')
     from (select app.intent_compute('lead', test.id('lead:i7041')) j) x), 'call/call/lead/suv/14');
select test.mk_owner('i7041_olga');
select test.mk_vehicle('I7041', 'i7041_olga');
insert into visitor_sessions (id, visitor_id, known_email, cars_viewed) values (test.id('ses:i7041'), test.id('vis:i7041'), 'i7041b@example.test', array[test.id('vehicle:I7041')]);
select test.eq('7041: no class said: the class of the cars viewed on the site, marked site',
  (select (j -> 'signals' ->> 'car_class') || '/' || (j -> 'from' -> 'car_class' ->> 'from') from (select app.intent_compute('lead', test.id('lead:i7041b')) j) x), 'luxury/site');
