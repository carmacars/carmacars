-- 99: REQ-1095, "Our team is away" only after hours, and a handed-over chat with nobody on shift goes back to the assistant.
-- Fixtures start with "c1095"; hours are set around the test's own clock so no run depends on the day.
select test.suite('99 live chat away wording');
update program_settings set opening_hours = '{"open": "09:00", "close": "18:00", "days": [1,2,3,4,5,6,7]}'::jsonb where id is not null;
update chat_staff_prefs set last_seen_at = now() - interval '2 days' where last_seen_at is not null;  -- nobody on shift
select test.eq('opening hours: a Saturday at 10:57 Toronto is open, 03:00 is not',
  app.chat_open_now('2026-12-12 15:57:00+00') || ':' || app.chat_open_now('2026-12-12 08:00:00+00'), 'true:false');

create function pg_temp.c1095_chat(p_vid text) returns text language sql as $$
  select (public.server_chat_open(jsonb_build_object('vid', p_vid, 'page', '/how-it-works'), null)) ->> 'token' $$;

update program_settings set opening_hours = '{"open": "09:00", "close": "18:00", "days": [1,2,3,4,5,6,7], "always_open": true}'::jsonb where id is not null;
select test.eq('always open settings never say away', app.chat_open_now('2026-12-12 08:00:00+00'), true);

-- in opening hours, nobody on shift: a person will reply shortly, not "away"
update program_settings set opening_hours = '{"open": "00:00", "close": "23:59", "days": [1,2,3,4,5,6,7]}'::jsonb where id is not null;  -- open at any clock the test runs
select public.server_chat_handoff(pg_temp.c1095_chat('00000000-0000-4000-8000-0000000c1095'), 'asked for a person', null, true);
select test.eq('in opening hours the notice says a person will reply shortly',
  (select m.body from chat_messages m join chat_conversations c on c.id = m.conversation_id where c.visitor_id = '00000000-0000-4000-8000-0000000c1095'::uuid and m.sender = 'system' and m.meta ? 'handoff'),
  'A person will reply shortly.');
select test.eq('and the chat is not marked offline',
  (select c.offline from chat_conversations c where c.visitor_id = '00000000-0000-4000-8000-0000000c1095'::uuid), false);

-- after hours: away, a person will follow up
update program_settings set opening_hours = jsonb_build_object('open', '09:00', 'close', '18:00',
  'days', to_jsonb(array_remove(array[1,2,3,4,5,6,7], extract(isodow from now() at time zone 'America/Toronto')::int))) where id is not null;
select public.server_chat_handoff(pg_temp.c1095_chat('00000000-0000-4000-8000-0001000c1095'), 'asked for a person', null, true);
select test.ok('after hours the notice says the team is away and a person will follow up',
  (select m.body like 'Our team is away right now, and a person will follow up%' from chat_messages m join chat_conversations c on c.id = m.conversation_id
    where c.visitor_id = '00000000-0000-4000-8000-0001000c1095'::uuid and m.sender = 'system' and m.meta ? 'handoff'));

update program_settings set chat_ai_enabled = true where id is not null;
-- a handed-over chat, nobody on shift: the visitor's next message goes to the assistant
select test.eq('with nobody on shift the next message is answered by the assistant (status ai)',
  (select public.server_chat_visitor_message((select token from chat_conversations where visitor_id = '00000000-0000-4000-8000-0001000c1095'::uuid), 'Hello') ->> 'status'), 'ai');
