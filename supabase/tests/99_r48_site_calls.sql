-- 99: migration 2995 (release 48): calls through the site open the caller pop-up (incoming and outgoing, Admin and every
-- office role whose browser rings), a call to the business number keeps who answered and its recording, transcript and
-- summary, the history carries them, the pop-up's live topic bumps, and the 60-day backfill looks each call up once.
-- Fixtures start with "zsc"; every address is example.test.
select test.suite('99 r48 site calls (2995)');
update app_events set processed_at = now() where processed_at is null;
create temp table zsc_ps as select id, require_staff_two_step t, phone_ai_summaries s, phone_inbound_ring r, phone_enabled e from program_settings;
update program_settings set require_staff_two_step = false, phone_ai_summaries = true, phone_inbound_ring = 'cs, sales', phone_enabled = true where id is not null;

select test.mk_user('zsc_admin', 'admin');
select test.mk_user('zsc_cs', 'va', 'cs');
select test.mk_user('zsc_sales', 'va', 'sales');
select test.mk_user('zsc_fin', 'va', 'finance');
select test.mk_user('zsc_field', 'field');
select test.mk_owner('zsc_own');
select test.mk_vehicle('ZSCA', 'zsc_own');
select test.mk_renter('zsc_rita');
update renters set mobile = '(647) 555-0381', legal_name = 'Zsc Rita' where id = test.id('renter:zsc_rita');
select test.mk_booking('ZSC-1', 'ZSCA', 'zsc_rita', '2027-03-01 10:00', '2027-03-04 10:00', 'confirmed');

create function test.zsc_live(p_user text, p_call text default 'va_read') returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', p_call, 'caller_live', '{}'::jsonb) $$;
create function test.zsc_has(p_user text, p_id uuid, p_call text default 'va_read') returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(test.zsc_live(p_user, p_call) -> 'calls') x where x ->> 'id' = p_id::text) $$;

-- ================================================================ 1. a call placed from the site (the browser phone)
create temp table zsc_out as select (app.server_twilio_browser_call_start(jsonb_build_object('user_id', test.id('zsc_cs'), 'number', '+16475550381', 'booking_number', 'ZSC-1')) ->> 'id')::uuid id;
select test.eq('outgoing: the caller''s own pop-up opens at once, live, matched to the renter',
  (select x ->> 'direction' || '/' || (x ->> 'live') || '/' || (x ->> 'kind') || '/' || (x #>> '{renter,name}')
     from jsonb_array_elements(test.zsc_live('zsc_cs') -> 'calls') x where x ->> 'id' = (select id::text from zsc_out)), 'out/true/renter/Zsc Rita');
select test.eq('outgoing: nobody else gets that call (Admins and Sales neither)',
  (select test.zsc_has('zsc_admin', id, 'admin_read')::text || '/' || test.zsc_has('zsc_sales', id)::text from zsc_out), 'false/false');
select app.server_twilio_call_event(jsonb_build_object('id', id, 'kind', 'staff_answered', 'call_sid', 'CA' || repeat('3', 32))) from zsc_out;
select app.server_twilio_call_event(jsonb_build_object('id', id, 'kind', 'dial', 'status', 'completed', 'duration', '75')) from zsc_out;
select test.eq('outgoing: ended, the call stays for the note (not live)',
  (select x ->> 'live' from jsonb_array_elements(test.zsc_live('zsc_cs') -> 'calls') x where x ->> 'id' = (select id::text from zsc_out)), 'false');
select test.ok('outgoing: the renter''s page opens from that call (logged as every pop-up open)',
  (select app.door(test.id('zsc_cs'), 'aal2', 'va_do', 'caller_open', jsonb_build_object('call_id', id)) ->> 'renter_id' = test.id('renter:zsc_rita')::text from zsc_out));
-- Sales see the number masked in their own call
create temp table zsc_out2 as select (app.server_twilio_browser_call_start(jsonb_build_object('user_id', test.id('zsc_sales'), 'number', '+16475550382')) ->> 'id')::uuid id;
select test.eq('outgoing: a Sales rep''s pop-up masks the number',
  (select (x ->> 'number' like '%•%')::text || '/' || (x ->> 'display' like '%•%')::text from jsonb_array_elements(test.zsc_live('zsc_sales') -> 'calls') x where x ->> 'id' = (select id::text from zsc_out2)), 'true/true');
-- a call that never connected leaves the pop-up after two minutes
update outbound_calls set started_at = now() - interval '5 minutes' where id = (select id from zsc_out2);
select test.eq('outgoing: a call that never started is not live for ever', (select test.zsc_has('zsc_sales', id)::text from zsc_out2), 'false');

-- ================================================================ 2. who gets the pop-up
select test.lives('pop-up: Finance staff too (every office role)', $$ select test.zsc_live('zsc_fin') $$);
select test.throws('pop-up: not field staff (no office portal)', format($$ select app.caller_live(%L, '{}') $$, test.id('zsc_field')), '%Admins and office staff%');
select test.lives('call helper: Sales read it', format($$ select app.call_helper(%L, '{}') $$, test.id('zsc_sales')));

-- ================================================================ 3. a call to the business number (the browsers ring)
select app.server_phone_event(jsonb_build_object('event_id', 'twilio:CA' || repeat('4', 32) || ':call.ringing', 'type', 'call.ringing', 'call_id', 'CA' || repeat('4', 32),
  'quo_id', 'CA' || repeat('4', 32), 'direction', 'in', 'their_number', '+16475550381', 'status', 'ringing', 'at', now()));
create temp table zsc_in as select id from phone_activity where quo_id = 'CA' || repeat('4', 32);
select test.eq('incoming (6598, REQ-933): before anyone answers only an Admin sees it; Sales, customer service and Finance do not',
  (select test.zsc_has('zsc_sales', id)::text || '/' || test.zsc_has('zsc_cs', id)::text || '/' || test.zsc_has('zsc_admin', id, 'admin_read')::text || '/' || test.zsc_has('zsc_fin', id)::text from zsc_in),
  'false/false/true/false');
select test.eq('incoming: the activity id by its CallSid', (select app.server_twilio_inbound_id('CA' || repeat('4', 32)) = id from zsc_in), true);
select app.server_twilio_inbound(jsonb_build_object('kind', 'answered', 'call_sid', 'CA' || repeat('4', 32), 'user_id', test.id('zsc_sales')));
select test.eq('answered (6598): the Sales rep who took it sees it, customer service does not',
  (select test.zsc_has('zsc_sales', id)::text || '/' || test.zsc_has('zsc_cs', id)::text from zsc_in), 'true/false');
select test.eq('answered: on the phone now, by the Sales rep who took it',
  (select (a.answered_at is not null)::text || '/' || (a.sent_by = test.id('zsc_sales'))::text from phone_activity a join zsc_in using (id)), 'true/true');
select test.eq('answered: the pop-up says so', (select x ->> 'answered_at' is not null from jsonb_array_elements(test.zsc_live('zsc_sales') -> 'calls') x where x ->> 'id' = (select id::text from zsc_in)), true);
select test.throws('recording: only this call''s key', format($$ select app.server_twilio_inbound(jsonb_build_object('kind', 'recording', 'call_sid', %L, 'key', 'calls/twilio/%s.mp3')) $$,
  'CA' || repeat('4', 32), gen_random_uuid()), '%Not this call%');
select app.server_twilio_inbound(jsonb_build_object('kind', 'recording', 'call_sid', 'CA' || repeat('4', 32), 'recording_sid', 'RE' || repeat('b', 32), 'key', 'calls/twilio/' || id || '.mp3', 'seconds', '64')) from zsc_in;
select test.eq('recording: Play recording on the call''s history entry',
  (select a.recordings -> 0 ->> 'url' || '|' || (a.recordings -> 0 ->> 'source') from phone_activity a join zsc_in using (id)),
  (select '/api/staff/phone/recording?id=' || id || '|site' from zsc_in));
select test.eq('recording: customer service may play it (our private copy)', (select app.server_phone_recording(test.id('zsc_cs'), id) from zsc_in), (select 'calls/twilio/' || id || '.mp3' from zsc_in));
select test.ok('speech to text: the incoming call is due', (select app.server_twilio_transcribe_due(5) -> 'items' @> jsonb_build_array(jsonb_build_object('id', id)) from zsc_in));
select app.server_twilio_transcript(jsonb_build_object('id', id, 'ok', true, 'text', 'Hi, I want to   extend my booking.', 'neurons', 30)) from zsc_in;
select test.eq('transcript: on the call, and our summary is due',
  (select (a.transcript -> 0 ->> 'text') || '/' || (a.summary_due_at is not null)::text from phone_activity a join zsc_in using (id)), 'Hi, I want to extend my booking./true');
update phone_activity set ai_summary = 'The renter wants to extend.', ended_at = now(), duration_seconds = 64 where id = (select id from zsc_in);

-- ================================================================ 4. the renter's history carries it
create temp table zsc_act as select app.renter_activity(test.id('zsc_admin'), jsonb_build_object('renter_id', test.id('renter:zsc_rita'), 'type', 'call')) j;
select test.eq('history: the call with its recording, transcript and summary',
  (select (x #>> '{extra,recordings,0,source}') || '/' || (x #>> '{extra,transcript,0,text}') || '/' || (x #>> '{extra,summary}')
     from zsc_act, jsonb_array_elements(j -> 'items') x where x ->> 'k' = 'call:' || (select id from zsc_in)), 'site/Hi, I want to extend my booking./The renter wants to extend.');

-- ================================================================ 5. live: the pop-up's topic
select test.ok('live: office staff and Admins get the calls topic', (select app.server_live_topics(test.id('zsc_cs'), array['staff:calls']) ? 'staff:calls'
  and app.server_live_topics(test.id('zsc_admin'), array['staff:calls']) ? 'staff:calls'));
create temp table zsc_v as select coalesce((public.live_poll(array[app.live_topic('staff:calls')]) ->> app.live_topic('staff:calls')), '') v;
update phone_activity set status = 'completed' where id = (select id from zsc_in);
select test.ok('live: a call that changes bumps the topic', (select coalesce((public.live_poll(array[app.live_topic('staff:calls')]) ->> app.live_topic('staff:calls')), '') <> v from zsc_v));

-- ================================================================ 6. the backfill: the last 60 days, once each
create temp table zsc_old as select (app.server_twilio_browser_call_start(jsonb_build_object('user_id', test.id('zsc_cs'), 'number', '+16475550381')) ->> 'id')::uuid id;
update outbound_calls set call_sid = 'CA' || repeat('5', 32), status = 'completed', duration_seconds = 40, ended_at = now() - interval '2 days', started_at = now() - interval '2 days'
 where id = (select id from zsc_old);
insert into phone_activity (thread_id, kind, direction, quo_id, started_at, ended_at, duration_seconds, renter_id)
select t.id, 'call', 'in', 'ACZSC1', now() - interval '3 days', now() - interval '3 days', 120, t.renter_id from phone_threads t where t.number = '+16475550381';
create temp table zsc_due as select app.server_call_backfill_due(20) d;
select test.ok('backfill: the site call without its copy is looked up at Twilio', (select d -> 'twilio' @> jsonb_build_array(jsonb_build_object('kind', 'out', 'id', id)) from zsc_due, zsc_old));
select test.ok('backfill: the Quo call missing its media is looked up at Quo', (select d -> 'quo' @> '[{"call_id": "ACZSC1", "recording": true, "transcript": true, "summary": true}]' from zsc_due));
select app.server_call_backfill_done(jsonb_build_object('ref', 'out:' || id, 'result', 'no recording at twilio')) from zsc_old;
select app.server_call_backfill_done(jsonb_build_object('ref', 'quo:' || (select id from phone_activity where quo_id = 'ACZSC1'), 'result', 'found at quo',
  'quo', jsonb_build_object('recordings', '[{"id": "RC1", "url": "https://files.example.test/r.mp3", "duration": 118}]'::jsonb,
                            'transcript', '[{"who": "them", "text": "Is the car ready?"}]'::jsonb, 'summary', '[]'::jsonb, 'next_steps', '[]'::jsonb)));
select test.eq('backfill: Quo''s finds kept on the call; no Quo summary, so ours is due',
  (select (a.recordings -> 0 ->> 'url') || '/' || (a.transcript -> 0 ->> 'text') || '/' || (a.summary_due_at is not null)::text from phone_activity a where a.quo_id = 'ACZSC1'),
  'https://files.example.test/r.mp3/Is the car ready?/true');
create temp table zsc_due2 as select app.server_call_backfill_due(20) d;
select test.eq('backfill: each call is looked up once',
  (select (d -> 'twilio' @> jsonb_build_array(jsonb_build_object('id', (select id from zsc_old))))::text || '/' || (d -> 'quo' @> '[{"call_id": "ACZSC1"}]')::text from zsc_due2), 'false/false');
select test.throws('backfill: only our own references', $$ select app.server_call_backfill_done('{"ref": "x:1"}') $$, '%Not a call reference%');
select test.ok('the server doors are for the server only',
  not has_function_privilege('authenticated', 'public.server_twilio_inbound(jsonb)', 'execute') and not has_function_privilege('anon', 'public.server_call_backfill_due(integer)', 'execute')
  and has_function_privilege('service_role', 'public.server_call_backfill_done(jsonb)', 'execute'));

-- ================================================================ 7031 (REQ-563): Quo calls open the pop-up (and its call helper)
update staff_profiles set quo_user_id = 'USzsc7031' where user_id = test.id('zsc_sales');
insert into phone_threads (id, number) values (test.id('zsc7031:thread'), '+16475550391');
insert into phone_activity (id, thread_id, kind, direction, quo_id, quo_user_id, status, started_at) values
  (test.id('zsc7031:out'), test.id('zsc7031:thread'), 'call', 'out', 'ACzsc7031out', 'USzsc7031', 'ringing', now() - interval '1 minute'),
  (test.id('zsc7031:in'), test.id('zsc7031:thread'), 'call', 'in', 'ACzsc7031in', 'USzsc7031', 'in-progress', now() - interval '2 minutes');
update phone_activity set answered_at = now() - interval '90 seconds' where id = test.id('zsc7031:in');
select test.eq('Quo: a call placed in the Quo app opens its caller''s pop-up as outgoing, and one they answered in Quo as incoming',
  (select string_agg(x ->> 'direction', ',' order by x ->> 'direction') from jsonb_array_elements(test.zsc_live('zsc_sales') -> 'calls') x
    where x ->> 'id' in (test.id('zsc7031:out')::text, test.id('zsc7031:in')::text)), 'in,out');
select test.eq('Quo: another staff member does not get those calls; an Admin does',
  test.zsc_has('zsc_cs', test.id('zsc7031:out'))::text || '/' || test.zsc_has('zsc_admin', test.id('zsc7031:out'), 'admin_read')::text, 'false/true');

update program_settings s set require_staff_two_step = x.t, phone_ai_summaries = x.s, phone_inbound_ring = x.r, phone_enabled = x.e from zsc_ps x where s.id = x.id;

-- ---------------------------------------------------------------- REQ-982, REQ-983, REQ-984 (migration 6490): Messages (folded here: test budget)
-- Who may open a conversation, notes never reach the customer, unread and read, staff chats for members only, a renter
-- reads only their own bookings, the staff search by role. Fixtures start with "m981"; every address is example.test.
select test.suite('99 Messages (REQ-982)');
select test.mk_user('m981_cs', 'va', 'cs');
select test.mk_user('m981_sales', 'va', 'sales');
select test.mk_user('m981_field', 'field');
select test.mk_user('m981_admin', 'admin');
select test.mk_owner('m981_owner');
select test.mk_vehicle('m981_car', 'm981_owner');
select test.mk_renter('m981_renter');
select test.mk_renter('m981_other');
select test.mk_booking('CC-98101', 'm981_car', 'm981_renter', '2026-12-20 10:00', '2026-12-23 10:00', 'confirmed');
select test.mk_booking('CC-98102', 'm981_car', 'm981_other', '2026-12-27 10:00', '2026-12-29 10:00', 'confirmed');
insert into messages (booking_id, renter_id, channel, direction, status, body)
  values (test.id('booking:CC-98101'), test.id('renter:m981_renter'), 'portal', 'inbound', 'received', 'm981 when can I pick up');

select test.eq('customer service may open the renter', app.msg_can(test.id('m981_cs'), 'r:' || test.id('renter:m981_renter'), false), true);
select test.eq('an Admin may open any conversation', app.msg_can(test.id('m981_admin'), 'r:' || test.id('renter:m981_renter'), false), true);
select test.eq('Sales may not open a renter who is not their lead', app.msg_can(test.id('m981_sales'), 'r:' || test.id('renter:m981_renter'), false), false);
select test.eq('field staff without a job on the booking may not open it', app.msg_can(test.id('m981_field'), 'r:' || test.id('renter:m981_renter'), false), false);
select test.throws('Sales reading the thread is refused', format($$select public.server_msg(%L, 'thread', jsonb_build_object('key', %L))$$, test.id('m981_sales'), 'r:' || test.id('renter:m981_renter')), 'not yours');
select test.ok('the renter is in customer service''s list with one unread',
  (select (x ->> 'unread')::int = 1 from jsonb_array_elements(public.server_msg(test.id('m981_cs'), 'list', '{}'::jsonb) -> 'rows') x where x ->> 'convo' = 'r:' || test.id('renter:m981_renter')));
select test.ok('the renter is not in Sales'' list',
  not exists (select 1 from jsonb_array_elements(public.server_msg(test.id('m981_sales'), 'list', '{}'::jsonb) -> 'rows') x where x ->> 'convo' = 'r:' || test.id('renter:m981_renter')));

-- a staff note stays with staff; a reply reaches the renter, signed
select public.server_msg(test.id('m981_cs'), 'note', jsonb_build_object('key', 'r:' || test.id('renter:m981_renter'), 'body', 'm981 note only staff see'));
select public.server_msg(test.id('m981_cs'), 'portal_reply', jsonb_build_object('key', 'r:' || test.id('renter:m981_renter'), 'body', 'm981 from 10 am', 'booking', 'CC-98101'));
select test.ok('the note is in the staff thread, as a note',
  exists (select 1 from jsonb_array_elements(public.server_msg(test.id('m981_cs'), 'thread', jsonb_build_object('key', 'r:' || test.id('renter:m981_renter'))) -> 'items') i where i ->> 'dir' = 'note' and i ->> 'body' = 'm981 note only staff see'));
select test.ok('the note never reaches the renter (no message row, not in their thread)',
  not exists (select 1 from messages where body = 'm981 note only staff see')
  and not exists (select 1 from jsonb_array_elements(public.server_msg_renter(test.id('m981_renter'), 'thread', jsonb_build_object('booking', 'CC-98101')) -> 'items') i where i ->> 'body' like '%only staff see%'));
-- REQ-1523 (7941): an Admin's view of the renter reads the thread in a read-only transaction and leaves it unread for them
update msg_state set read_at = now() - interval '1 day' where user_id = test.id('m981_renter');
create temp table m1523 as select (select s.read_at from msg_state s where s.user_id = test.id('m981_renter')) as read_at, (public.server_msg_renter(test.id('m981_renter'), 'unread', '{}'::jsonb) ->> 'n')::int as n;
create temp table m1523_seen (k text, v jsonb);
begin read only;
insert into m1523_seen values
  ('renter', public.server_msg_renter(test.id('m981_renter'), 'thread', '{"booking":"CC-98101","peek":true}')),
  ('renter list', public.server_msg_renter(test.id('m981_renter'), 'list', '{}')),
  ('staff', public.server_msg(test.id('m981_cs'), 'thread', jsonb_build_object('key', 'r:' || test.id('renter:m981_renter'), 'peek', true))),
  ('staff list', public.server_msg(test.id('m981_cs'), 'list', '{}')),
  ('staff unread', public.server_msg(test.id('m981_cs'), 'unread', '{}'));
do $$ begin
  perform public.server_msg_renter(test.id('m981_renter'), 'thread', '{"booking":"CC-98101"}');
  insert into m1523_seen values ('marked', 'true');
exception when read_only_sql_transaction then insert into m1523_seen values ('refused', 'true'); end $$;
do $$ begin
  perform public.server_msg_renter(test.id('m981_renter'), 'send', '{"booking":"CC-98101","body":"m1523 never sent"}');
  insert into m1523_seen values ('sent', 'true');
exception when read_only_sql_transaction then insert into m1523_seen values ('not sent', 'true'); end $$;
commit;
select test.ok('REQ-1523: in a view the renter''s and the staff thread open and the lists load',
  (select bool_and(jsonb_array_length(v -> 'items') > 0) from m1523_seen where k in ('renter', 'staff')) and (select count(*) = 3 from m1523_seen where k like '% list' or k = 'staff unread'));
select test.ok('REQ-1523: in a view nothing is marked read and nothing is sent',
  (select array_agg(k order by k) from m1523_seen where k in ('marked', 'refused', 'sent', 'not sent')) = array['not sent', 'refused']
  and not exists (select 1 from messages where body = 'm1523 never sent'));
select test.ok('REQ-1523: the read time and the unread count stay as they were',
  (select m.n > 0 and m.read_at = (select s.read_at from msg_state s where s.user_id = test.id('m981_renter')) and m.n = (public.server_msg_renter(test.id('m981_renter'), 'unread', '{}'::jsonb) ->> 'n')::int from m1523 m));
select public.server_msg_renter(test.id('m981_renter'), 'thread', '{"booking":"CC-98101"}');
select test.eq('the reply is an outbound portal message on the booking, signed by the staff member',
  (select count(*) from messages where booking_id = test.id('booking:CC-98101') and direction = 'outbound' and channel = 'portal' and body like '%m981 from 10 am%' and sent_by = test.id('m981_cs')), 1::bigint);
select test.eq('the renter''s thread was read above: nothing unread now', (public.server_msg_renter(test.id('m981_renter'), 'unread', '{}'::jsonb) ->> 'n')::int, 0);
select test.throws('a renter cannot open another renter''s booking', format($$select public.server_msg_renter(%L, 'thread', jsonb_build_object('booking', 'CC-98102'))$$, test.id('m981_renter')), 'Not your booking');
select test.throws('a renter cannot call the staff Messages', format($$select public.server_msg(%L, 'list', '{}'::jsonb)$$, test.id('m981_renter')), 'for staff');

-- staff chats: the team group is its members', a direct chat is the two people's
select test.eq('customer service is in the customer service team chat', app.msg_in_group(test.id('m981_cs'), (select id from msg_groups where kind = 'team' and team = 'cs')), true);
select test.ok('6493: the team chat is in the list before anyone posts in it',
  exists (select 1 from jsonb_array_elements(public.server_msg(test.id('m981_sales'), 'list', '{}'::jsonb) -> 'rows') x where x ->> 'convo' = 'g:' || (select id from msg_groups where kind = 'team' and team = 'sales')));
select test.throws('field staff cannot read the customer service team chat',
  format($$select public.server_msg(%L, 'thread', jsonb_build_object('key', %L))$$, test.id('m981_field'), 'g:' || (select id from msg_groups where kind = 'team' and team = 'cs')), 'not yours');
select test.lives('a direct chat with a colleague, and a post in it',
  format($$select public.server_msg(%L, 'post', jsonb_build_object('key', public.server_msg(%L, 'direct', jsonb_build_object('to', %L)) ->> 'key', 'body', 'm981 hello'))$$, test.id('m981_cs'), test.id('m981_cs'), test.id('m981_sales')));
select test.ok('the colleague has it unread', (public.server_msg(test.id('m981_sales'), 'unread', '{}'::jsonb) ->> 'n')::int >= 1);
select test.throws('a third person cannot read the direct chat',
  format($$select public.server_msg(%L, 'thread', jsonb_build_object('key', %L))$$, test.id('m981_field'), 'g:' || (select id from msg_groups where kind = 'direct' and direct_key like '%' || test.id('m981_cs') || '%' and direct_key like '%' || test.id('m981_sales') || '%')), 'not yours');

-- the staff search box (REQ-984): booking number, name, plate; renters only for the roles that open them
select test.ok('customer service finds the booking by the renter''s name',
  exists (select 1 from jsonb_array_elements(public.server_staff_search(test.id('m981_cs'), 'M981 Renter') -> 'groups') g, jsonb_array_elements(g -> 'rows') r where g ->> 'key' = 'bookings' and r ->> 'title' = 'CC-98101'));
select test.eq('Sales gets no renter list', (select jsonb_array_length(g -> 'rows') from jsonb_array_elements(public.server_staff_search(test.id('m981_sales'), 'M981 Renter') -> 'groups') g where g ->> 'key' = 'renters'), 0);
select test.eq('field staff find no booking that is not their job', (select jsonb_array_length(g -> 'rows') from jsonb_array_elements(public.server_staff_search(test.id('m981_field'), 'CC-98101') -> 'groups') g where g ->> 'key' = 'bookings'), 0);
select test.throws('a renter cannot use the staff search', format($$select public.server_staff_search(%L, 'CC-98101')$$, test.id('m981_renter')), 'Not permitted');

-- 7052 (REQ-982): an email the renter sent to our inboxes is in their conversation; an automatic one is not
insert into inbound_emails (message_id, from_address, subject, body, received_at, renter_id, booking_id, automated) values
  ('m981-a@example.test', 'm981.other@example.test', 'Pickup time', 'm981 can I come at 9', now(), test.id('renter:m981_other'), test.id('booking:CC-98102'), false),
  ('m981-b@example.test', 'no-reply@example.test', 'Receipt', 'm981 automatic receipt', now(), test.id('renter:m981_other'), null, true);
select test.ok('the renter is listed with it unread',
  (select (x ->> 'unread')::int >= 1 from jsonb_array_elements(public.server_msg(test.id('m981_cs'), 'list', '{}'::jsonb) -> 'rows') x where x ->> 'convo' = 'r:' || test.id('renter:m981_other')));
select test.ok('the email is in the renter''s thread, with its booking',
  exists (select 1 from jsonb_array_elements(public.server_msg(test.id('m981_cs'), 'thread', jsonb_build_object('key', 'r:' || test.id('renter:m981_other'))) -> 'items') i
           where i ->> 'dir' = 'in' and i ->> 'channel' = 'email' and i ->> 'body' = 'm981 can I come at 9' and i ->> 'booking' = 'CC-98102'));
select test.ok('the automatic email is not', not exists (select 1 from app.msg_items('r:' || test.id('renter:m981_other')) i where i.body = 'm981 automatic receipt'));

-- 7051 (REQ-614): the salesperson of a lead is alerted for the lead's texts and emails, never for a machine's
insert into leads (kind, name, email, phone, status) values ('other', 'M981 Lead', 'm981.lead@example.test', '+16475550981', 'contacted');
update leads set assigned_to = test.id('m981_sales') where email = 'm981.lead@example.test';
insert into phone_threads (number) values ('+16475550981');
insert into phone_activity (thread_id, kind, direction, body, started_at) values ((select id from phone_threads where number = '+16475550981'), 'text', 'in', 'm981 is the car free', now());
insert into inbound_emails (message_id, from_address, subject, body, received_at) values ('m981-c@example.test', 'M981 Lead <m981.lead@example.test>', 'Question', 'm981 by email', now());
select test.eq('the salesperson is alerted for the text and the email',
  (select string_agg(entity, ',' order by entity) from app_events where code = 'sales_customer_message' and payload -> 'to' ? test.id('m981_sales')::text
     and entity_id in (select id from phone_activity where body = 'm981 is the car free' union select id from inbound_emails where message_id = 'm981-c@example.test')),
  'inbound_email,phone_activity');
select test.ok('the alert names the lead and opens the conversation',
  (select x ->> 'customer_name' = 'M981 Lead' and x ->> 'channel' = 'text' and x ->> '_url' like '%/staff/messages?c=l:%'
     from (select app.notification_payload('sales_customer_message', e, '{}'::jsonb) x from app_events e
            where e.code = 'sales_customer_message' and e.entity = 'phone_activity' and e.entity_id = (select id from phone_activity where body = 'm981 is the car free')) q));
-- 7051 and 5585 (REQ-614): a live chat from the lead reaches the same salesperson (the chat leg of the Done when)
insert into chat_conversations (id, token, number, status, name, email, visitor_id)
  values (test.id('m981:chat'), 'm981chat' || repeat('0', 56), 'LC-M981', 'ai', 'M981 Lead', 'm981.lead@example.test', test.id('m981:chatv'));
select test.eq('REQ-614: the chat of a lead belongs to their salesperson',
  app.chat_sales_handlers((select c from chat_conversations c where c.id = test.id('m981:chat'))) @> array[test.id('m981_sales')], true);
select app.server_chat_visitor_message('m981chat' || repeat('0', 56), 'm981 chat: is the car free');
select test.eq('REQ-614: a live chat message alerts the salesperson',
  (select count(*) from app_events where code = 'sales_customer_message' and entity = 'chat_conversation' and entity_id = test.id('m981:chat') and payload -> 'to' ? test.id('m981_sales')::text), 1::bigint);
-- the first machine text, before anything flags the thread
insert into phone_activity (thread_id, kind, direction, body, started_at) values ((select id from phone_threads where number = '+16475550981'), 'text', 'in', 'm981 your verification code is 123456', now());
select test.eq('a machine sender alerts nobody, from its first text',
  (select count(*) from app_events where code = 'sales_customer_message' and entity_id = (select id from phone_activity where body = 'm981 your verification code is 123456')), 0::bigint);
