-- REQ-309: funny wrong answers for the academy sections written after the joke pass of 4720 (Abbas: "Joke answers for academy should be relevant to each question"; "not every quiz question needs a joke answer").
-- Only light questions carry one: money, safety, legal, ID, damage and insurance questions carry none, as in 4720.
-- The lines of 4720 stay; this wrapper adds these lines for questions 4720 has none for. Re-saving a question fires its joke trigger.
alter function app.academy_question_joke_line(text, text) rename to academy_question_joke_line_4720;
create function app.academy_question_joke_line(p_key text, p_prompt text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(app.academy_question_joke_line_4720(p_key, p_prompt), (select v.j from (values
  ('commission:1', '5cd91ee43c01ec6fb458be8f59657524', 'A share of the office snack budget'),
  ('documents-and-signing:4', 'b0c8ec8b28bcff9b75541d53d31de028', 'So the lawyers can have a hobby'),
  ('growth-operator:1', 'dc8b1dccf3a673563edc961e2b25f4bc', 'Rename it Banana Mobile and hope'),
  ('growth-operator:5', '212f39035c451c7e49d269547d3107bf', 'Snacks and a spreadsheet of snacks'),
  ('manager-follow-up:1', '40b3b3e082316e6fffe9004078058755', 'Send them a very dramatic postcard'),
  ('manager-follow-up:2', 'e19b4d000f3be9dc150497e293a7c2b9', 'With a polite wave'),
  ('new-r35-field-renter-help:5', '64c2fbf1cbb946dca40b9b9b28085ed1', 'With a carrier pigeon'),
  ('new-r35-finance-deposit-review:5', 'a66d8a306f46771316277acb4c23f579', 'The countdown is feeling shy'),
  ('new-r35-fleet-deposit-review:4', '9da4d778e31b81ea68e7b199d8a5f385', 'Only the snacks'),
  ('new-documents-r28-r32:4', '389fc1ae768dadaf127dd62731d4d5a5', 'Ask the phone to think harder'),
  ('new-documents-r28-r32:5', '680db359c5d164e08453fe731f9f95d6', 'Squint at it until it clears'),
  ('r48-owner-use-records:4', '0fbd2f13586397e50c2933ac5fcc7604', 'Choose a heroic nickname'),
  ('r48-renter-details-sign:4', 'd06e23f2e5d4c4941dbc25d4c6639ebe', 'A magic wand'),
  ('r782-admin-growth:1', '0ba3932c5655803d1fd31646b3b30553', 'A tiny artist living in the server'),
  ('r782-admin-growth:3', '4fd6c9ca459f2eb4c60a7d9b8e655485', 'As many as the car''s mood allows'),
  ('r782-calls-texts:5', '59472b73550645c54f7cbeeba0175d0d', 'Makes the caller shorter'),
  ('r782-calls-texts:6', 'fefecbbb3ea47b96cfc4f778f3d8cf8d', 'The one with the best theme song'),
  ('r782-find-a-car:4', 'bb5853b90d41a34b00b90e0463d3d310', 'The car, after a nap'),
  ('r782-finance-tickets:3', '1843aa6e2ce2684142bc78938c98917c', 'In a very fast car'),
  ('r782-insurer-edits:5', '261436e8c046aab666af093c83b70738', 'A tiny victory dance button'),
  ('r782-shifts-by-hand:1', 'fc62e72e3e5bf055a5c547afba2d0694', 'On the morning of a surprise party'),
  ('r782-sounds-tabs:1', 'e2b3ab56f983ea34f6b27bf117e90270', 'When the page feels dramatic'),
  ('r782-sounds-tabs:2', '2054cbf2372dbaeb56c858e12680d8af', 'Whisper shh at the screen'),
  ('r782-sounds-tabs:4', '80c0f983d764a9e8d9c479758e64e8b1', 'Whether the website had coffee'),
  ('r795-meetings:3', 'dd5d8abdfcf787b9a1da7a603baa864f', 'When the snacks arrive'),
  ('r795-practice:2', 'e07800261eac751e9c4e5dd60a0484ed', 'Hands you a trophy and nothing else'),
  ('r795-practice:3', '7d273059c84533a199200c320d16bcc7', 'A very polite knock'),
  ('r795-short-booking-screens:4', '463ebbf9198dca575c5b8f7f33fec2bf', 'Only with a tiny origami crane'),
  ('r833-partner-signups:2', '8058e88e86ad2a83c85b06780b88c66e', 'A committee of friendly pigeons'),
  ('r839-ask-an-agent:3', 'b14633b31546165f727de3e3d08b27bc', 'A poem about the job'),
  ('r839-ask-an-agent:4', '5ba17b2bd75c33032406fe5f8f5cdd39', 'Ask the agent to try harder, louder'),
  ('r883-checkout-findings-tires:3', '09395c6d0d7aa965f554f4e60289715d', 'On a sticky note on the dashboard'),
  ('r883-upload-many-photos:1', 'c522c6d40c7cb0d428343396ee7a7fb6', 'Every photo anyone ever took'),
  ('r982-messages:2', '037787b22f09d6a9ad58b048adb05311', 'The renter, in a dramatic reveal'),
  ('r982-messages:3', '1ee46c19103fe8d2c69704dd9a87fa7f', 'Leave a note in the fridge'),
  ('r989-partner-portal:1', '49d8fc35ec51434fadd87c4542f315b4', 'Until it gets bored'),
  ('r999-unmatched-comms:2', '92ae66f920e7cd51278d8bd75faa9573', 'Reply with a very long poem'),
  ('sales-in-person:5', '0eadcabe2910937dd16679f840e5ba41', 'A dramatic drumroll')
  ) v(k, m, j) where v.k = p_key and v.m = md5(p_prompt)))
$$;
revoke all on function app.academy_question_joke_line(text, text) from public;
grant execute on function app.academy_question_joke_line(text, text) to service_role;
revoke all on function app.academy_question_joke_line_4720(text, text) from public;
grant execute on function app.academy_question_joke_line_4720(text, text) to service_role;

update academy_questions set prompt = prompt
 where section_id in (select id from academy_sections where slug in ('commission', 'documents-and-signing', 'growth-operator', 'manager-follow-up', 'new-documents-r28-r32', 'new-r35-field-renter-help', 'new-r35-finance-deposit-review', 'new-r35-fleet-deposit-review', 'r48-owner-use-records', 'r48-renter-details-sign', 'r782-admin-growth', 'r782-calls-texts', 'r782-finance-tickets', 'r782-find-a-car', 'r782-insurer-edits', 'r782-shifts-by-hand', 'r782-sounds-tabs', 'r795-meetings', 'r795-practice', 'r795-short-booking-screens', 'r833-partner-signups', 'r839-ask-an-agent', 'r883-checkout-findings-tires', 'r883-upload-many-photos', 'r982-messages', 'r989-partner-portal', 'r999-unmatched-comms', 'sales-in-person'))
   and joke is null;
