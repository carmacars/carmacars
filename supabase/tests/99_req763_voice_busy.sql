-- 99: REQ-763 (migration 5900). 50 or more staff tabs: the browser's ringing tab reports busy; a call to the business number
-- rings the 10 people free first, so a busy day never rings only people already on a call. A token request (no busy in
-- it) keeps busy as it was.
select test.suite('99 req763 voice busy');

create temp table q763_ps as select id, phone_browser_calls b, phone_inbound_ring r from program_settings;
update program_settings set phone_browser_calls = true, phone_inbound_ring = 'cs';
select test.mk_user('q763_cs' || g, 'va', 'cs') from generate_series(1, 11) g;
select public.server_voice_presence(test.id('q763_cs' || g), '{"online": true}') from generate_series(1, 11) g;
-- the 10 seen last are busy (seen after the free one), the free one was seen first
update voice_presence set seen_at = now() - interval '60 seconds' where user_id = test.id('q763_cs1');
select public.server_voice_presence(test.id('q763_cs' || g), '{"online": true, "busy": true}') from generate_series(2, 11) g;

select test.eq('busy is kept from the beat', (select count(*) from voice_presence where busy and user_id in (select test.id('q763_cs' || g) from generate_series(2, 11) g)), 10::bigint);
select test.ok('the free person rings even with 10 busy people seen after them',
  exists (select 1 from jsonb_array_elements(public.server_voice_ring('{"from": "+16475550163"}') -> 'ring') x
           where x ->> 'identity' = 'staff_' || replace(test.id('q763_cs1')::text, '-', '')));
select test.eq('at most 10 ring', jsonb_array_length(public.server_voice_ring('{"from": "+16475550163"}') -> 'ring'), 10);

select public.server_voice_presence(test.id('q763_cs2'), '{"online": true}');
select test.eq('a token request (no busy said) keeps busy', (select busy from voice_presence where user_id = test.id('q763_cs2')), true);
select public.server_voice_presence(test.id('q763_cs2'), '{"online": true, "busy": false}');
select test.eq('free again when the beat says so', (select busy from voice_presence where user_id = test.id('q763_cs2')), false);
select public.server_voice_presence(test.id('q763_cs3'), '{"online": false}');
select test.eq('a closed page is not busy (the next token keeps it free)', (select busy from voice_presence where user_id = test.id('q763_cs3')), false);
-- REQ-1075: leave the settings and the presence rows as found (a later file read them: 99_r44_calls_a failed in reverse order)
update program_settings s set phone_browser_calls = x.b, phone_inbound_ring = x.r from q763_ps x where s.id = x.id;
delete from voice_presence where user_id in (select test.id('q763_cs' || g) from generate_series(1, 11) g);
