-- 99: migration 5322 (REQ-172): an owner gives 2 months' notice to take a car back or to have CarmaCars buy it; the
-- buyout price is the Canadian Black Book value plus 10%, never made up; an Admin gets the To do and the email, enters
-- the value and answers; the owner is told. REQ-174: the terms name the policies. Fixtures start with "h51o".
select test.suite('99 h51o owner exit terms and buyouts (5322)');

select test.mk_user('h51o_admin', 'admin');
select test.mk_user('h51o_fleet', 'va', 'fleet');
select test.mk_owner('h51o_olive');
select test.mk_owner('h51o_omar');
select test.mk_vehicle('h51o_a', 'h51o_olive');
select test.mk_vehicle('h51o_b', 'h51o_olive');
select test.mk_vehicle('h51o_c', 'h51o_omar');
select test.mk_owner('h51o_oldie');                 -- REQ-178: an owner on the old agreement
select test.mk_vehicle('h51o_d', 'h51o_oldie');
select test.mk_vehicle('h51o_e', 'h51o_oldie');
update users set created_at = now() - interval '1 year' where id = test.id('h51o_oldie');
select test.mk_owner('h51o_fleetco');               -- a fleet supplier with its own lease notice
insert into owner_fleet_lease_terms (owner_id, regular_cents, troubled_cents, claim_profit_bps, early_writeoff_bps, writeoff_months, later_writeoff_bps, notice_days, effective_from)
values (test.id('owner:h51o_fleetco'), 50000, 40000, 5000, 5000, 12, 2500, 45, app.today() - 30);
update vehicles set black_book_value_cents = 2400000 where id = test.id('vehicle:h51o_b');

-- ---------------------------------------------------------------- 1. the setting and the exit notice
select test.eq('the exit notice is 2 months by default; the fee Notice Period stays 30 days',
  (select exit_notice_months || '/' || notice_period_days from app.settings()), '2/30');
create temp table h51o_exit as select app.give_exit_notice(test.id('vehicle:h51o_a'), test.id('h51o_olive'), '{"reason": "Taking it back"}') as r;
select test.eq('the owner''s notice ends 2 months after today; the Exit Date is then; the car is under notice',
  (select (r ->> 'notice_ends_on') || '/' || (r ->> 'exit_date') from h51o_exit) || '/' || (select status from vehicles where id = test.id('vehicle:h51o_a')),
  ((app.today() + interval '2 months')::date)::text || '/' || ((app.today() + interval '2 months')::date)::text || '/exit_notice');
select test.eq('a car on the fleet policy under 6 months: the owner pays the transfer-back fees',
  (select app.give_exit_notice(test.id('vehicle:h51o_c'), test.id('h51o_omar'), jsonb_build_object('notice_received_at', now())) ->> 'retransfer_fees_paid_by'),
  case when (app.today() + interval '2 months')::date >= date '2026-09-01' + interval '6 months' then 'carmacars' else 'owner' end);
select test.eq('the exit email says the date is the end of the notice in the owner''s own agreement (2 months or 30 days, REQ-178)',
  (select app.notification_payload('owner_exit_notice_received', e, '{}'::jsonb) ->> 'exit_date_basis' like 'The end of the notice in your agreement%'
     from app_events e where e.code = 'owner_exit_notice_received' and e.entity_id = ((select r from h51o_exit) ->> 'exit_id')::uuid)::text, 'true');
select test.eq('the site facts carry the exit notice', (app.public_site_facts() ->> 'exit_notice_months'), '2');

-- ---------------------------------------------------------------- 1b. REQ-178: the old agreement keeps 30 days until accepted
select test.eq('the new owner agreement version is published and needs acceptance; an owner of before it has it pending',
  (select requires_acceptance::text from terms_versions where doc_key = 'owner_agreement' and version = 'owner-v4-5322')
  || '/' || (select count(*) from jsonb_array_elements(app.terms_pending(test.id('h51o_oldie'))) x where x ->> 'version' = 'owner-v4-5322')::text, 'true/1');
select test.eq('not accepted yet: 30 days (the old agreement); a new owner: 2 months; a fleet supplier: its lease notice (45 days)',
  concat_ws('/', app.exit_notice_rule(test.id('owner:h51o_oldie')) ->> 'text', app.exit_notice_rule(test.id('owner:h51o_omar')) ->> 'text',
            app.exit_notice_rule(test.id('owner:h51o_fleetco')) ->> 'text'), '30 days/2 months/45 days');
select test.eq('notice on the old agreement ends after 30 days',
  (app.give_exit_notice(test.id('vehicle:h51o_d'), test.id('h51o_oldie')) ->> 'notice_ends_on'), (app.today() + 30)::text);
select app.terms_accept(test.id('h51o_oldie'), jsonb_build_object('version_id', v.id, 'body_sha256', v.body_sha256, 'portal', 'owner'))
  from terms_versions v where v.doc_key = 'owner_agreement' and v.version = 'owner-v4-5322';
select test.eq('accepted with one tap: from then on 2 months, and it is no longer pending',
  (app.give_exit_notice(test.id('vehicle:h51o_e'), test.id('h51o_oldie')) ->> 'notice_ends_on') || '/' || (select count(*) from jsonb_array_elements(app.terms_pending(test.id('h51o_oldie'))) x where x ->> 'version' = 'owner-v4-5322')::text,
  ((app.today() + interval '2 months')::date)::text || '/0');
select test.eq('Admin sees the acceptance with the version, the time and the person',
  (select count(*) from terms_acceptances a join terms_versions v on v.id = a.version_id
    where a.user_id = test.id('h51o_oldie') and v.version = 'owner-v4-5322' and a.accepted_at is not null)::text, '1');
select test.eq('the owner portal read gives this owner''s notice', (app.door(test.id('h51o_oldie'), 'aal1', 'ops_read', 'owner_buyouts',
  jsonb_build_object('vehicle_id', test.id('vehicle:h51o_d'))) #>> '{terms,exit_notice,text}'), '2 months');

-- ---------------------------------------------------------------- 2. the buyout request
select test.throws('a car under exit notice cannot also be offered for sale',
  format($$select app.owner_buyout_request(%L, %L)$$, test.id('h51o_olive'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_a'))), 'under exit notice');
select test.throws('another owner cannot ask for a buyout of the car',
  format($$select app.owner_buyout_request(%L, %L)$$, test.id('h51o_omar'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_b'))), 'only of their own car');
create temp table h51o_buy as select app.owner_buyout_request(test.id('h51o_olive'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_b'), 'note', 'Moving')) as r;
select test.eq('the request starts the 2-month clock and takes the Black Book value on file plus 10%',
  (select concat_ws('/', r ->> 'status', r ->> 'closes_by', r ->> 'black_book_value_cents', r ->> 'price_cents', r ->> 'premium_bps') from h51o_buy),
  concat_ws('/', 'offered', ((app.today() + interval '2 months')::date)::text, '2400000', '2640000', '1000'));
select test.eq('an Admin To do due at the end of the notice, and the owner and Admin emails',
  (select count(*) from tasks where task_type = 'owner_buyout' and related_id = ((select r from h51o_buy) ->> 'id')::uuid and queue = 'admin' and status = 'open')::text
  || '/' || (select string_agg(code, ',' order by code) from app_events where entity_id = ((select r from h51o_buy) ->> 'id')::uuid),
  '1/owner_buyout_requested,staff_buyout_requested');
select test.ok('the owner email names the price; both emails have a catalogue row',
  (select (payload ->> 'value_note') like '%$26,400%' from app_events where code = 'owner_buyout_requested' and entity_id = ((select r from h51o_buy) ->> 'id')::uuid)
  and (select count(*) from notification_catalogue where code in ('owner_buyout_requested', 'owner_buyout_decided', 'staff_buyout_requested')) = 3);
select test.throws('one open request a car',
  format($$select app.owner_buyout_request(%L, %L)$$, test.id('h51o_olive'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_b'))), 'already open');
select test.throws('no exit notice while the buyout request is open',
  format($$select app.give_exit_notice(%L, %L)$$, test.id('vehicle:h51o_b'), test.id('h51o_olive')), 'buyout request');

-- a car with no value on file: no price is made up
update vehicles set status = 'available', exit_date = null where id = test.id('vehicle:h51o_c');
update vehicle_exits set status = 'cancelled' where vehicle_id = test.id('vehicle:h51o_c');
create temp table h51o_buy2 as select app.owner_buyout_request(test.id('h51o_omar'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_c'))) as r;
select test.eq('no value on file: no price, and the note says it is looked up',
  (select coalesce(r ->> 'price_cents', 'none') || '/' || ((r ->> 'value_note') like '%look up the value%')::text from h51o_buy2), 'none/true');

-- ---------------------------------------------------------------- 3. an Admin answers
select test.throws('Fleet does not answer a buyout',
  format($$select app.owner_buyout_decide(%L, %L)$$, test.id('h51o_fleet'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy2), 'decision', 'declined')), 'Only an Admin');
select test.throws('accepting needs the value first',
  format($$select app.owner_buyout_decide(%L, %L)$$, test.id('h51o_admin'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy2), 'decision', 'accepted')), 'Black Book value before accepting');
select test.eq('the Admin enters the value: the price is the value plus 10%',
  (select app.owner_buyout_decide(test.id('h51o_admin'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy2), 'black_book_value_cents', 1000000)) ->> 'price_cents'), '1100000');
-- the answer in its own statement, so the checks after it see what it wrote
create temp table h51o_acc as select app.owner_buyout_decide(test.id('h51o_admin'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy2), 'decision', 'accepted')) as r;
select test.eq('accepted: the To do closes and the owner is told the price',
  (select r ->> 'status' from h51o_acc)
  || '/' || (select status from tasks where task_type = 'owner_buyout' and related_id = ((select r from h51o_buy2) ->> 'id')::uuid)
  || '/' || (select payload ->> 'price_text' from app_events where code = 'owner_buyout_decided' and entity_id = ((select r from h51o_buy2) ->> 'id')::uuid),
  'accepted/done/$11,000.00, plus any sales tax');
select test.eq('accepted: an Admin To do for the sale papers and the lender payoff, due at the end of the notice',
  (select count(*) from tasks where task_type = 'owner_buyout_close' and related_id = ((select r from h51o_buy2) ->> 'id')::uuid and status = 'open' and queue = 'admin')::text, '1');
select test.eq('the sale is closed after it is accepted',
  (select app.owner_buyout_decide(test.id('h51o_admin'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy2), 'decision', 'closed')) ->> 'status'), 'closed');
create temp table h51o_dec as select app.owner_buyout_decide(test.id('h51o_admin'), jsonb_build_object('buyout_id', (select r ->> 'id' from h51o_buy), 'decision', 'declined', 'note', 'Not buying this model')) as r;
select test.eq('declined: the owner is told why',
  (select r ->> 'status' from h51o_dec)
  || '/' || (select (payload ->> 'decision_next') like 'Why: Not buying this model.%' from app_events where code = 'owner_buyout_decided' and entity_id = ((select r from h51o_buy) ->> 'id')::uuid)::text,
  'declined/true');

-- ---------------------------------------------------------------- 4. the door reads
select test.eq('the owner reads the buyouts of their car with the terms',
  (select (x -> 'terms' ->> 'exit_notice_months') || '/' || jsonb_array_length(x -> 'buyouts')
     from (select app.door(test.id('h51o_olive'), 'aal1', 'ops_read', 'owner_buyouts', jsonb_build_object('vehicle_id', test.id('vehicle:h51o_b'))) x) q), '2/1');
select test.throws('another owner cannot read them',
  format($$select app.door(%L, 'aal1', 'ops_read', 'owner_buyouts', %L)$$, test.id('h51o_omar'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_b'))), 'Not permitted');
select test.eq('Admin sees the owner''s exits and buyouts',
  (select jsonb_array_length(x -> 'exits') || '/' || jsonb_array_length(x -> 'buyouts')
     from (select app.door(test.id('h51o_admin'), 'aal2', 'admin_read', 'owner_leaving', jsonb_build_object('owner_id', test.id('owner:h51o_olive'))) x) q), '1/1');
select test.eq('REQ-172 (7112): fleet staff see the same on the staff owner page',
  (select jsonb_array_length(x -> 'exits') || '/' || jsonb_array_length(x -> 'buyouts')
     from (select app.door(test.id('h51o_fleet'), 'aal2', 'va_read', 'owner_leaving', jsonb_build_object('owner_id', test.id('owner:h51o_olive'))) x) q), '1/1');
select test.throws('REQ-172 (7112): an owner does not read another owner''s list',
  format($$select app.door(%L, 'aal1', 'ops_read', 'owner_leaving', %L)$$, test.id('h51o_omar'), jsonb_build_object('owner_id', test.id('owner:h51o_olive'))), 'Not permitted');

-- ---------------------------------------------------------------- 5. REQ-174: the terms name the policies
select test.ok('the terms of use no longer point at "Part 2" or "Part 3"',
  not exists (select 1 from site_content_blocks where block_key = 'legal.terms' and (body like '%Part 2 %' or body like '%Part 3 %')));

select test.eq('closing the sale closes the sale papers To do',
  (select status from tasks where task_type = 'owner_buyout_close' and related_id = ((select r from h51o_buy2) ->> 'id')::uuid), 'done');

-- ---------------------------------------------------------------- 6. no answer by the end of the notice: lapsed
update vehicles set status = 'available', exit_date = null where id = test.id('vehicle:h51o_a');
update vehicle_exits set status = 'cancelled' where vehicle_id = test.id('vehicle:h51o_a');
create temp table h51o_buy3 as select app.owner_buyout_request(test.id('h51o_olive'), jsonb_build_object('vehicle_id', test.id('vehicle:h51o_a'))) as r;
update vehicle_buyouts set closes_by = app.today() - 1 where id = ((select r from h51o_buy3) ->> 'id')::uuid;
select test.ok('the hourly job lapses it', app.job_buyouts_lapse() >= 1);
select test.eq('lapsed: the To do is cancelled and the owner is told',
  (select status from vehicle_buyouts where id = ((select r from h51o_buy3) ->> 'id')::uuid)
  || '/' || (select status from tasks where task_type = 'owner_buyout' and related_id = ((select r from h51o_buy3) ->> 'id')::uuid)
  || '/' || (select payload ->> 'decision_word' from app_events where code = 'owner_buyout_decided' and entity_id = ((select r from h51o_buy3) ->> 'id')::uuid),
  'lapsed/cancelled/lapsed');
