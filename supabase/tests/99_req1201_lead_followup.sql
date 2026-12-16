-- 99: REQ-1201 (migration 7219). "Leads not followed up" counts leads a person sent, never the site's own notices
-- (unfinished forms, discount game, expired offers). Fixtures "lf"; example.test only.
select test.suite('99 req1201 lead followup');

insert into leads (kind, name, email, source, status, created_at) values
  ('contact', 'Lf Real', 'lf.real@example.test', 'email', 'new', now() - interval '5 days'),
  ('other', 'Lf Form', 'lf.form@example.test', 'unfinished_form', 'new', now() - interval '5 days'),
  ('other', 'Lf Game', 'lf.game@example.test', 'discount_game', 'new', now() - interval '5 days'),
  ('contact', 'Lf Offer', 'lf.offer@example.test', 'expired_offer', 'new', now() - interval '5 days');

select test.ok('a lead who emailed is counted',
  exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
           where c ->> 'key' = 'lead_followup' and i ->> 'text' like 'Lf Real%'));
select test.ok('the site''s own notices are not counted',
  not exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
               where c ->> 'key' = 'lead_followup' and (i ->> 'text' like 'Lf Form%' or i ->> 'text' like 'Lf Game%' or i ->> 'text' like 'Lf Offer%')));
