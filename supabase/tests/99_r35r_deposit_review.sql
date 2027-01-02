-- 99: release 35 part RR (migration 1010): the two-step deposit review of a returned booking (Fleet signs each item, then
-- Finance; the ticket places and the toll check; the deposit stays held until both signed, unless an Admin gives the reason),
-- the Finance sweep, the Finance countdowns with their alerts and digest lines, Finance staff opting in to Sales, and the plan
-- policy number on the accident card. Uses the helpers of 97 (test.dg_hold, test.dg_settle, test.dgl). Fixtures start with
-- "rr" and "RR-".
-- needs: 97_deposit_guard.sql
select test.suite('99 r35r deposit review');
alter table program_settings alter column deposit_review_required set default true;   -- off for the older suites (helpers.sql)
update program_settings set deposit_review_required = true;

select test.mk_user('rr_admin', 'admin');
select test.mk_user('rr_fleet', 'va', 'fleet');
select test.mk_user('rr_fin', 'va', 'finance');
select test.mk_user('rr_fin2', 'va', 'finance');
select test.mk_user('rr_cs', 'va', 'cs');
update staff_profiles set single_limit_cents = 500000 where user_id in (test.id('rr_fin'), test.id('rr_fin2'));
select test.mk_owner('rr_o');
select test.mk_vehicle('RRA', 'rr_o'); select test.mk_vehicle('RRB', 'rr_o'); select test.mk_vehicle('RRC', 'rr_o');
select test.mk_vehicle('RRD', 'rr_o'); select test.mk_vehicle('RRE', 'rr_o');
select test.mk_renter('rr_r');

create function test.rr_do(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', p_name, p) $$;
create function test.rr_read(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_read', p_name, p) $$;
create function test.rr_tasks(p text, p_type text) returns text language sql stable as $$
  select count(*) || ':' || coalesce(min(queue), '-') || ':' || coalesce(min(priority), '-') from tasks where booking_id = test.dgb(p) and task_type = p_type $$;
create function test.rr_sign(p_user text, p_booking text, p_side text, p_item text, p_result text default 'ok', p_extra jsonb default '{}') returns jsonb language sql as $$
  select test.rr_do(p_user, 'deposit_review_sign', jsonb_build_object('booking', p_booking, 'side', p_side, 'item', p_item, 'result', p_result) || p_extra) $$;
grant execute on all functions in schema test to authenticated, anon, service_role;

-- ================================================================ 1. settings
select test.eq('settings: on, Monday Wednesday Friday, the toll link and the ticket places with their links',
  (select deposit_review_required || '/' || deposit_review_sweep_days || '/' || (deposit_review_toll_url like 'https://%') || '/' || jsonb_array_length(deposit_review_ticket_places)
          || '/' || (select bool_and(x ->> 'url' like 'https://%' and x ? 'key' and x ? 'name') from jsonb_array_elements(deposit_review_ticket_places) x) from program_settings limit 1),
  'true/mon,wed,fri/true/20/true');
select test.ok('settings: the places include Toronto, the Durham towns and the provincial cameras',
  (select count(*) = 6 from jsonb_array_elements((select deposit_review_ticket_places from program_settings limit 1)) x
    where x ->> 'key' in ('toronto', 'pickering', 'ajax', 'whitby', 'oshawa', 'ontario_cameras')));
select test.throws('settings: the sweep days are checked', $$update program_settings set deposit_review_sweep_days = 'monday'$$, 'check');

-- ================================================================ 2. a returned booking gets its review
select test.mk_booking('RR-1', 'RRA', 'rr_r', test.dgl(-4), test.dgl(-2), 'returned');
select test.dg_hold('RR-1', now() + interval '30 hours');
select test.dg_statement('RR-1');
select test.eq('review: made at the return with the seven items and the places', (select count(*) from deposit_review_items where booking_id = test.dgb('RR-1')) || '/' ||
  (select jsonb_array_length(places) || ':' || coalesce(plate, '-') from deposit_reviews where booking_id = test.dgb('RR-1')),
  '7/20:' || (select coalesce(plate, '-') from vehicles where id = test.id('vehicle:RRA')));
select test.eq('review: Fleet gets the To do', test.rr_tasks('RR-1', 'deposit_review_fleet'), '1:fleet:high');
select test.mk_booking('RR-O', 'RRB', 'rr_r', test.dgl(-6), test.dgl(-5), 'returned', null, 'owner');
select test.ok('review: an Owner Booking gets none', not exists (select 1 from deposit_reviews where booking_id = test.dgb('RR-O')));
select test.eq('review: the deposit is blocked by the review, in plain words',
  (select x ->> 'label' from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-1'))) x where x ->> 'kind' = 'review'),
  'The deposit review is not finished: Fleet checked 0 of 7 items');
select test.throws('review: Finance cannot release any of the deposit before the review', $$select test.dg_settle('rr_fin', 'RR-1', '{"hold_back_cents": 0, "release_now": true}')$$, 'whole deposit stays held');

-- the view: who opens it
select test.throws('view: customer service does not open it', format($$select test.rr_read('rr_cs', 'deposit_review', jsonb_build_object('booking', %L))$$, 'RR-1'), 'Fleet, Finance or an Admin');
select test.eq('view: Fleet opens it: the items in order, the facts, the places with links, the toll link, who may sign',
  (select (v -> 'items' -> 0 ->> 'item') || ':' || (v -> 'items' -> 6 ->> 'item') || ':' || (v -> 'items' -> 0 -> 'facts' ? 'suggest') || ':' || jsonb_array_length(v -> 'places') || ':'
          || ((v ->> 'toll_url') like 'https://%') || ':' || (v #>> '{may,fleet}') || ':' || (v #>> '{may,finance}')
     from (select test.rr_read('rr_fleet', 'deposit_review', jsonb_build_object('booking', 'RR-1')) v) x),
  'fuel:tolls:true:20:true:true:false');

-- ================================================================ 3. Fleet first
select test.throws('fleet: Finance cannot check an item before Fleet', $$select test.rr_sign('rr_fin', 'RR-1', 'finance', 'fuel')$$, 'Fleet checks this item first');
select test.throws('fleet: customer service does not sign', $$select test.rr_sign('rr_cs', 'RR-1', 'fleet', 'fuel')$$, 'Fleet or an Admin');
select test.throws('fleet: an issue says what it is', $$select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'fuel', 'issue')$$, 'Say what the issue is');
select test.throws('fleet: photo numbers must be on the return report', $$select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'damage', 'issue', '{"note": "Scratch rear bumper", "photos": "4"}')$$, 'not on the return report');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role) values (test.id('vehicle:RRA'), test.dgb('RR-1'), 'return', 'staff');
insert into condition_report_photos (condition_report_id, seq, shot, storage_path)
select id, 4, 'rear', 'bookings/rr/return/4-rear.jpg' from condition_reports where booking_id = test.dgb('RR-1') and kind = 'return';
select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'fuel', 'issue', '{"note": "Quarter tank short", "amount_cents": 2500}');
select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'damage', 'issue', '{"note": "Scratch rear bumper", "photos": "4", "amount_cents": 30000}');
select test.rr_sign('rr_fleet', 'RR-1', 'fleet', x) from unnest(array['km', 'late', 'cleaning', 'tickets']) x;
select test.eq('fleet: six of seven, still Fleet''s stage', (select (s ->> 'fleet_signed') || ':' || (s ->> 'stage') from (select app.drr_state(test.dgb('RR-1')) s) x), '6:fleet');
select test.eq('fleet: the photo kept with the issue', (select fleet_photos::text || ':' || fleet_amount_cents from deposit_review_items where booking_id = test.dgb('RR-1') and item = 'damage'), '{4}:30000');
create temp table rr_s as select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'tolls') s;
select test.eq('fleet: all seven signed: done, Finance''s stage', (select (s ->> 'fleet_signed') || ':' || (s ->> 'stage') from rr_s), '7:finance');
select test.eq('fleet: the Fleet To do is done, Finance gets one', (select status from tasks where booking_id = test.dgb('RR-1') and task_type = 'deposit_review_fleet') || '/' || test.rr_tasks('RR-1', 'deposit_review_finance'),
  'done/1:finance:high');
select test.ok('fleet: in the booking history, with the issues', exists (select 1 from booking_events where booking_id = test.dgb('RR-1') and note like 'Fleet finished the deposit review: Fuel (Quarter tank short); Damage (Scratch rear bumper)%'));
select test.eq('fleet: the blocker now names Finance''s part',
  (select x ->> 'label' from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-1'))) x where x ->> 'kind' = 'review'),
  'The deposit review is not finished: Finance checked 0 of 7 items and 0 of 20 ticket places');

-- ================================================================ 4. then Finance
select test.throws('finance: Fleet does not sign Finance''s check', $$select test.rr_sign('rr_fleet', 'RR-1', 'finance', 'fuel')$$, 'Finance or an Admin');
select test.rr_sign('rr_fin', 'RR-1', 'finance', 'fuel', 'issue', '{"note": "Agreed, two eighths", "amount_cents": 2000}');
select test.throws('finance: Fleet cannot change an item Finance checked', $$select test.rr_sign('rr_fleet', 'RR-1', 'fleet', 'fuel')$$, 'Finance already checked');
select test.throws('finance: tickets wait for every place', $$select test.rr_sign('rr_fin', 'RR-1', 'finance', 'tickets')$$, 'Check every ticket place first (0 of 20)');
select test.throws('finance: a place of the review only', $$select test.rr_do('rr_fin', 'deposit_review_ticket', '{"booking": "RR-1", "place": "nowhere", "result": "none_found"}')$$, 'Choose a place');
select test.throws('finance: Fleet does not check the places', $$select test.rr_do('rr_fleet', 'deposit_review_ticket', '{"booking": "RR-1", "place": "toronto", "result": "none_found"}')$$, 'Finance or an Admin');
select test.rr_do('rr_fin', 'deposit_review_ticket', jsonb_build_object('booking', 'RR-1', 'place', x ->> 'key', 'result', 'none_found'))
  from deposit_reviews r, jsonb_array_elements(r.places) x where r.booking_id = test.dgb('RR-1') and x ->> 'key' <> 'mississauga' and not x ->> 'key' = any (app.drr_number_places());
select test.throws('finance: a place searched only by ticket number is never "None found"', $$select test.rr_do('rr_fin', 'deposit_review_ticket', '{"booking": "RR-1", "place": "vaughan", "result": "none_found"}')$$, 'only be searched with a ticket number');
select test.throws('finance: Fleet does not record those places', $$select test.rr_do('rr_fleet', 'deposit_review_ticket', '{"booking": "RR-1", "result": "number_only"}')$$, 'Finance or an Admin');
select test.rr_do('rr_fin', 'deposit_review_ticket', '{"booking": "RR-1", "result": "number_only"}');
select test.eq('finance: one press records them all as that, and no other place', (select count(*) || ':' || bool_and(place_key = any (app.drr_number_places())) from deposit_review_ticket_checks where booking_id = test.dgb('RR-1') and result = 'number_only'),
  cardinality(app.drr_number_places()) || ':true');
select test.throws('finance: a ticket needs the amount and the time', $$select test.rr_do('rr_fin', 'deposit_review_ticket', '{"booking": "RR-1", "place": "mississauga", "result": "ticket"}')$$, 'Enter the amount');
create temp table rr_t as select test.rr_do('rr_fin', 'deposit_review_ticket', jsonb_build_object('booking', 'RR-1', 'place', 'mississauga', 'result', 'ticket', 'kind', 'parking',
  'amount_cents', 4500, 'occurred_at', (select pickup_at + interval '1 day' from bookings where id = test.dgb('RR-1')), 'notice_number', 'RRM-1')) t;
select test.eq('finance: the ticket is logged in Tolls and tickets, by the place and the plate, and tied to the check',
  (select kind || ':' || authority || ':' || amount_cents || ':' || (plate is not distinct from (select plate from vehicles where id = test.id('vehicle:RRA')))
     from toll_tickets where id = (select (t ->> 'toll_ticket_id')::uuid from rr_t)) || '/' ||
  (select result from deposit_review_ticket_checks where booking_id = test.dgb('RR-1') and place_key = 'mississauga'),
  'parking:Mississauga:4500:true/ticket');
select test.throws('finance: a recorded ticket is changed in Tolls and tickets', $$select test.rr_do('rr_fin', 'deposit_review_ticket', '{"booking": "RR-1", "place": "mississauga", "result": "none_found"}')$$, 'already recorded');
select test.rr_sign('rr_fin', 'RR-1', 'finance', 'tickets', 'issue', '{"note": "Mississauga parking ticket, logged", "amount_cents": 4500}');
select test.rr_sign('rr_fin', 'RR-1', 'finance', x) from unnest(array['km', 'damage', 'late', 'cleaning']) x;
select test.eq('finance: six of seven, the blocker still on', (select (app.drr_state(test.dgb('RR-1')) ->> 'finance_signed')) || ':' ||
  (select count(*) from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-1'))) x where x ->> 'kind' = 'review'), '6:1');
select test.rr_sign('rr_fin', 'RR-1', 'finance', 'tolls', 'ok', '{"note": "Toll operator checked: nothing"}');
select test.eq('finance: done: stage, the Finance To do done, the review no longer blocks',
  (select (s ->> 'stage') || ':' || (s ->> 'tickets_found') || ':' || (s ->> 'issues') from (select app.drr_state(test.dgb('RR-1')) s) x) || '/' ||
  (select status from tasks where booking_id = test.dgb('RR-1') and task_type = 'deposit_review_finance') || '/' ||
  (select count(*) from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-1'))) x where x ->> 'kind' = 'review'),
  'done:1:3/done/0');
select test.eq('REQ-1430: the renter is not told tickets are checked while the ticket search holds the deposit',
  app.tickets_clear(test.dgb('RR-1')) || '/' || (public.server_renter_after_trip(test.dgb('RR-1'), test.id('rr_r')) -> 'deposit' ->> 'tolls_checked'), 'false/false');
select test.eq('finance: the ticket found is on the car, in the Tolls and tickets queue', (select vehicle_id from toll_tickets where id = (select (t ->> 'toll_ticket_id')::uuid from rr_t)), test.id('vehicle:RRA'));

-- someone else double-checks, unless an Admin
select test.mk_booking('RR-2', 'RRB', 'rr_r', test.dgl(-5), test.dgl(-3), 'returned');
select test.dg_hold('RR-2', now() + interval '10 days');
update staff_profiles set functions = array['fleet', 'finance'] where user_id = test.id('rr_fin2');
select test.rr_sign('rr_fin2', 'RR-2', 'fleet', 'fuel');
select test.throws('finance: nobody double-checks their own Fleet check', $$select test.rr_sign('rr_fin2', 'RR-2', 'finance', 'fuel')$$, 'Someone else double-checks');
update staff_profiles set functions = array['finance'] where user_id = test.id('rr_fin2');

-- 7842 (REQ-1454): one tap signs what the site has read and found fine; both people still sign, damage and the unknown stay one by one
select test.mk_booking('RR-F', 'RRB', 'rr_r', test.dgl(-14), test.dgl(-12), 'returned');
select test.dg_hold('RR-F', now() + interval '10 days');
create function test.rr_fine(p_user text, p_side text, p_items text[]) returns jsonb language sql as $$
  select test.rr_do(p_user, 'deposit_review_sign', jsonb_build_object('booking', 'RR-F', 'side', p_side, 'items', to_jsonb(p_items))) $$;
create function test.rr_fines(p_user text, p_side text) returns text language sql as $$
  select coalesce((select string_agg(x, ',') from jsonb_array_elements_text(test.rr_read(p_user, 'deposit_review', '{"booking": "RR-F"}') #> array['fine', p_side]) x), '-') $$;
grant execute on all functions in schema test to authenticated, anon, service_role;
update bookings set checked_in_at = return_at, fuel_in_pct = null, odometer_in_km = null where id = test.dgb('RR-F');
select test.eq('one tap: a reading that is missing is not "fine", nor tickets and tolls nobody has checked yet (7850)', test.rr_fines('rr_fleet', 'fleet'), 'late');
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.dgb('RR-F'), x ->> 'key', x ->> 'name', 'none_found', test.id('rr_fin') from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'lookup' is distinct from 'number';
select test.eq('one tap: tickets once the cities are clear, tolls not before the 407 account was read', test.rr_fines('rr_fleet', 'fleet'), 'late,tickets');
insert into toll_account_checks (checked_through, note, plates) values (test.dgl(-12)::date, 'RR-F', (select array_agg(app.norm_plate(plate)) from vehicles where plate is not null));
insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role, cleanliness) values (test.id('vehicle:RRB'), test.dgb('RR-F'), 'return', 'staff', 'clean');
update condition_reports set completed_at = now() where booking_id = test.dgb('RR-F') and kind = 'return';
update bookings set fuel_out_pct = 100, fuel_in_pct = 100, odometer_out_km = 1000, odometer_in_km = 1050 where id = test.dgb('RR-F');
select test.eq('one tap: Fleet: everything read and fine, never damage', test.rr_fines('rr_fleet', 'fleet'), 'fuel,km,late,cleaning,tickets,tolls');
select test.eq('one tap: nothing for Finance before Fleet, and Fleet is offered nothing of Finance''s', test.rr_fines('rr_fin', 'finance') || '/' || test.rr_fines('rr_fleet', 'finance'), '-/-');
select test.throws('one tap: damage is looked at', $$select test.rr_fine('rr_fleet', 'fleet', array['fuel', 'damage'])$$, 'needs a look');
select test.throws('one tap: Finance does not sign Fleet''s side', $$select test.rr_fine('rr_fin', 'fleet', array['fuel'])$$, 'needs a look');
select test.throws('one tap: customer service signs nothing', $$select test.rr_fine('rr_cs', 'fleet', array['fuel'])$$, '');
select test.eq('one tap: refused whole, nothing signed', (select app.drr_state(test.dgb('RR-F')) ->> 'fleet_signed'), '0');
select test.rr_fine('rr_fleet', 'fleet', array['fuel', 'km', 'late', 'cleaning', 'tickets', 'tolls']);
select test.eq('one tap: Fleet signed six, damage waits, still Fleet''s stage', (select (s ->> 'fleet_signed') || ':' || (s ->> 'stage') from (select app.drr_state(test.dgb('RR-F')) s) x), '6:fleet');
select test.eq('the photo review of the return is still open', (select reviewed_at is null from condition_reports where booking_id = test.dgb('RR-F') and kind = 'return'), true);
select test.rr_sign('rr_fleet', 'RR-F', 'fleet', 'damage');
select test.eq('Fleet''s last signature closes the photo review too: nobody checks the same photos twice',
  (select (c.reviewed_by = test.id('rr_fleet'))::text || '/' || (select count(*) from tasks t where t.booking_id = c.booking_id and t.task_type = 'review_photos' and t.status in ('open', 'in_progress', 'waiting'))
     from condition_reports c where c.booking_id = test.dgb('RR-F') and c.kind = 'return'), 'true/0');
select test.eq('the site''s own note of a clean return is not a message about damage', jsonb_array_length(app.deposit_damage_messages(test.dgb('RR-F'))), 0);
select test.ok('Finance issues the statement right after Fleet''s last signature', app.issue_booking_statement(test.dgb('RR-F'), test.id('rr_fin')) is not null);
select test.eq('one tap: Finance: not damage, the tickets or the tolls', test.rr_fines('rr_fin', 'finance'), 'fuel,km,late,cleaning');
select test.throws('one tap: Finance checks the toll operator itself', $$select test.rr_fine('rr_fin', 'finance', array['fuel', 'tolls'])$$, 'needs a look');
select test.rr_fine('rr_fin', 'finance', array['fuel', 'km', 'late', 'cleaning']);
select test.eq('one tap: the deposit stays held until the rest is checked', (select (app.drr_state(test.dgb('RR-F')) ->> 'finance_signed')) || ':' ||
  (select count(*) from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-F'))) x where x ->> 'kind' = 'review'), '4:1');
-- 7871: a search counts when the ticket could show, and one read says what was checked for each rental
select test.eq('coverage: this rental is fully checked', (select (x ->> 'tolls_open') is null and (x ->> 'tickets_clear')::boolean from jsonb_array_elements(app.ticket_coverage(test.id('rr_fin')) -> 'rows') x where x ->> 'booking' = 'RR-F'), true);
select test.throws('coverage: Finance or an Admin only', $$select app.ticket_coverage(test.id('rr_fleet'))$$, 'Finance or an Admin');
update deposit_review_ticket_checks set checked_at = checked_at - interval '11 days' where booking_id = test.dgb('RR-F');
select test.eq('coverage: searched the day after the return only: open again', (select string_agg(p.place_key, ',' order by p.place_key) from app.booking_ticket_places(test.dgb('RR-F')) p where not p.clear and p.place_key in ('toronto', 'burlington', 'markham')), 'burlington,toronto');
select test.ok('coverage: and the tickets are not clear', not app.tickets_clear(test.dgb('RR-F')), null);
update deposit_review_ticket_checks set checked_at = checked_at + interval '11 days' where booking_id = test.dgb('RR-F');
delete from toll_account_checks where note = 'RR-F';

-- 7842: "Review done" on a photo review is the review (no screen ever recorded one, so it was always refused)
select test.mk_booking('RR-P', 'RRB', 'rr_r', test.dgl(-24), test.dgl(-22), 'returned');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by_role, cleanliness) values (test.id('vehicle:RRB'), test.dgb('RR-P'), 'return', 'staff', 'clean');
update condition_reports set completed_at = now() where booking_id = test.dgb('RR-P') and kind = 'return';
select test.throws('photo review: customer service does not press Done', $$select app.complete_task((select id from tasks where booking_id = test.dgb('RR-P') and task_type = 'review_photos'), test.id('rr_cs'))$$, 'Not permitted');
select app.complete_task((select id from tasks where booking_id = test.dgb('RR-P') and task_type = 'review_photos'), test.id('rr_fleet'));
select test.eq('photo review: Done records the review and closes the To do',
  (select (c.reviewed_by = test.id('rr_fleet'))::text || '/' || t.status from condition_reports c join tasks t on t.booking_id = c.booking_id and t.task_type = 'review_photos' where c.booking_id = test.dgb('RR-P') and c.kind = 'return'), 'true/done');
insert into messages (direction, channel, subject, body, booking_id, status, occurred_at) select 'inbound', 'email', 'The car', 'I scratched the door on Friday', id, 'received', checked_in_at + interval '1 hour' from bookings where id = test.dgb('RR-P');
select test.eq('what the renter writes about damage still holds the deposit', jsonb_array_length(app.deposit_damage_messages(test.dgb('RR-P'))), 1);

-- ================================================================ 5. an Admin releases past the review with the reason
select test.dg_statement('RR-2');
select test.throws('override: an Admin needs the reason', $$select test.dg_settle('rr_admin', 'RR-2', '{"hold_back_cents": 0, "release_now": true}')$$, 'whole deposit stays held');
select test.dg_settle('rr_admin', 'RR-2', '{"hold_back_cents": 0, "release_now": true, "override_reason": "Renter is a long-time client, checked by phone"}');
select test.eq('override: recorded with the review as the blocker (audited, append-only)',
  (select kind || ':' || (blockers -> 0 ->> 'kind') from deposit_overrides where booking_id = test.dgb('RR-2')), 'release_past_blockers:review');

-- ================================================================ 6. the countdowns
select test.mk_booking('RR-3', 'RRC', 'rr_r', test.dgl(-10), test.dgl(11), 'on_rent');
update bookings set pay_every = 'weekly' where id = test.dgb('RR-3');
update payments set amount_cents = (select round(total_due_at_booking_cents / 3.0)::bigint from bookings where id = test.dgb('RR-3')) where id = test.id('payment:RR-3');
select test.throws('countdowns: customer service does not see them', $$select test.rr_read('rr_cs', 'finance_countdowns', '{}')$$, 'Finance or an Admin');
create temp table rr_c as select test.rr_read('rr_fin', 'finance_countdowns', '{}') v;
select test.eq('countdowns: the hold expiring in 30 hours is amber, its re-authorization 24 hours before',
  (select (r ->> 'hold_level') || ':' || ((r ->> 'reauth_at')::timestamptz = (r ->> 'hold_expires_at')::timestamptz - interval '24 hours')
     from rr_c, jsonb_array_elements(v -> 'rows') r where r ->> 'booking_number' = 'RR-1'), 'amber:true');
select test.eq('countdowns: the deposit return promised 7 business days after the return',
  (select (r ->> 'return_due_on') from rr_c, jsonb_array_elements(v -> 'rows') r where r ->> 'booking_number' = 'RR-1'),
  (select coalesce(d.release_due_on, app.add_business_days(app.local_date(b.checked_in_at), 7))::text from deposits d join bookings b on b.id = d.booking_id where b.id = test.dgb('RR-1')));
select test.eq('countdowns: the weekly plan''s payment is overdue and red',
  (select (r ->> 'pay_state') || ':' || (r ->> 'pay_plan') || ':' || (r ->> 'level') from rr_c, jsonb_array_elements(v -> 'rows') r where r ->> 'booking_number' = 'RR-3'), 'overdue:weekly:red');
select test.ok('countdowns: soonest first', (select bool_and(a <= b) from (select (r ->> 'soonest_at')::timestamptz a, lead((r ->> 'soonest_at')::timestamptz) over (order by o) b
  from rr_c, jsonb_array_elements(v -> 'rows') with ordinality t(r, o)) x where b is not null));
select test.eq('countdowns: one booking, sorted by the hold',
  (select jsonb_array_length(v -> 'rows') || ':' || (v ->> 'sort') from (select test.rr_read('rr_admin', 'finance_countdowns', '{"booking": "RR-1", "sort": "hold"}') v) x), '1:hold');

-- the alerts: once at 48 hours, once at 24, never twice; an overdue payment once
-- 7318 (REQ-1100): no hold alerts while cards are off, so this block runs with card payments on
update program_settings set card_payments = true;
update card_processor_state set charges_enabled = true;
-- and a booking still out: a returned booking gets no hold alert (7318)
set session_replication_role = replica;
update bookings set status = 'on_rent' where id = test.dgb('RR-1');
reset session_replication_role;
select app.drr_alerts(now());
select app.drr_alerts(now());
select test.eq('alerts: the hold (48 hours) and the overdue payment, each once',
  (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'finance_hold_expiring' and entity_id = test.dgb('RR-1')) || ':' ||
  (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'finance_payment_due' and entity_id = test.dgb('RR-3')), '1:1');
select test.eq('alerts: normal tier (held through the quiet hours) for Finance on duty and the Admins',
  (select string_agg(tier || ':' || array_to_string(who, ','), ' ' order by rule) from staff_alert_rules where rule like 'finance\_%' and rule in ('finance_hold_expiring', 'finance_deposit_return_due', 'finance_payment_due')),
  'normal:admin,on_duty:finance normal:admin,on_duty:finance normal:admin,on_duty:finance');
update deposits set hold_expires_at = now() + interval '20 hours' where booking_id = test.dgb('RR-1');
select app.drr_alerts(now());
select test.eq('alerts: inside 24 hours, a second alert', (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'finance_hold_expiring' and entity_id = test.dgb('RR-1')), 2::bigint);
set session_replication_role = replica;
update bookings set status = 'returned' where id = test.dgb('RR-1');
reset session_replication_role;
select test.ok('digest: the Finance morning lines (from 5:00 Toronto)', extract(hour from now() at time zone 'America/Toronto') < 5
  or (select count(*) >= 2 from staff_digest_items where dedupe_key like 'drr:%:va_finance:' || to_char(app.local_date(now()), 'YYYY-MM-DD')));

-- ================================================================ 7. the sweep
-- REQ-1231 (7877): a rental with no deposit review is searched too, long after the window, and so is a review made before the car had a plate
select test.mk_vehicle('RRN', 'rr_o'); select test.mk_vehicle('RRM', 'rr_o');
select test.mk_booking('RR-N', 'RRN', 'rr_r', test.dgl(-62), test.dgl(-60), 'returned'); select test.mk_booking('RR-M', 'RRM', 'rr_r', test.dgl(-62), test.dgl(-60), 'returned');
update bookings set checked_in_at = return_at where id in (test.dgb('RR-N'), test.dgb('RR-M'));
delete from deposit_reviews where booking_id = test.dgb('RR-N');
update deposit_reviews set plate = null, finance_done_at = now() where booking_id = test.dgb('RR-M');
select test.eq('coverage: a place never searched says no date of a search', (select bool_or(p.why like 'Needs a search on or after ___%') || '/' || bool_or(p.why like '%last one%') from app.booking_ticket_places(test.dgb('RR-N')) p), 'true/false');
create temp table rr_w as select app.drr_sweep(test.base(1)) t;
select test.ok('sweep: Monday from 6:00 makes one Finance To do with the plates', (select status from tasks where id = (select t from rr_w)) = 'open'
  and (select detail like '%' || (select plate from vehicles where id = test.id('vehicle:RRA')) || '%' from tasks where id = (select t from rr_w)));
select test.eq('sweep: once a day', app.drr_sweep(test.base(1) + interval '2 hours'), null::uuid);
select test.eq('sweep: not on Tuesday', app.drr_sweep(test.base(2)), null::uuid);
select test.ok('sweep: Wednesday again', app.drr_sweep(test.base(3)) is not null);
select test.ok('sweep: Wednesday''s counts from Monday''s sweep', (select since is not null from deposit_review_sweeps where run_on = app.local_date(test.base(3))));
select test.eq('sweep: the list for the page groups by plate', (select jsonb_typeof(test.rr_read('rr_fin', 'deposit_reviews', '{"view": "sweep"}') -> 'sweep')), 'array');
-- REQ-1231 (7410): the agent checks the sweep with two tools, no portal page; what is left, what is refused, what is kept
create temp table rr_pl as select id, deposit_review_ticket_places p from program_settings;
create temp table rr_ar as select role, user_id, enabled from agent_roles where role = 'finance';
select test.eq('ticket sweep: Richmond Hill is searched by plate, and an error there is no answer (7854)',
  (select max((x ->> 'lookup') || '/' || (x ->> 'lookup_note' like '%search that plate again%')) from rr_pl, jsonb_array_elements(rr_pl.p) x where x ->> 'key' = 'richmond_hill'), 'plate/true');
-- one place that is searched by plate (7829: Burlington itself needs the notice number now)
update program_settings s set deposit_review_ticket_places = (select jsonb_agg(case when x.v ->> 'key' = 'burlington' then x.v || '{"lookup": "plate"}' else x.v end order by x.o)
  from jsonb_array_elements(s.deposit_review_ticket_places) with ordinality x(v, o));
-- the list as it would be with every place searched for this rental (rolled back)
create function test.rr_all_searched(p text, p_hold boolean default false) returns text language plpgsql as $$ declare v text; begin
  insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.dgb(p), x ->> 'key', x ->> 'name', 'none_found', test.id('rr_fin')
    from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x on conflict (booking_id, place_key) do nothing;
  if p_hold then perform test.dg_hold(p, now() + interval '10 days'); end if;
  v := app.drr_sweep_rows(now(), now())::text;
  raise exception 'back' using errcode = 'P0099';
exception when sqlstate 'P0099' then return v; end $$;
create function test.rr_plates() returns jsonb language sql as $$ select jsonb_agg(y ->> 'plate') from (select plates from deposit_review_sweeps order by run_on desc limit 1) w, jsonb_array_elements(w.plates) y where y ->> 'plate' <> '(no plate)' $$;
create function test.rr_check(p jsonb, p_user text default 'rr_fin') returns jsonb language sql as $$ select test.rr_do(p_user, 'ticket_sweep_record', p) $$;
select test.eq('ticket sweep: a place searched by plate and one not known yet are left, one that needs the ticket number is not',
  (select string_agg(x ->> 'key' || ':' || (x ->> 'lookup'), ',' order by x ->> 'key') from jsonb_array_elements(app.ticket_sweep_state(test.id('rr_fin')) -> 'places_left') x where x ->> 'key' in ('burlington', 'ajax', 'vaughan')),
  'ajax:unknown,burlington:plate');
select test.throws('ticket sweep: Finance only', $$select test.rr_check('{"place": "burlington", "result": "none_found"}', 'rr_cs')$$, 'Finance or an Admin');
select test.throws('ticket sweep: nothing found is refused where a plate cannot be searched', $$select test.rr_check(jsonb_build_object('place', 'vaughan', 'result', 'none_found', 'plates', test.rr_plates()))$$, 'not searched by plate');
select test.eq('ticket sweep: a rental without a review, and one whose review has no plate, are on it under the plate of the car (7877)',
  (select string_agg(p.booking_number, ',' order by p.booking_number) from app.ticket_sweep_pairs((select id from deposit_review_sweeps order by run_on desc limit 1)) p
    where p.place_key = 'burlington' and p.booking_id in (test.dgb('RR-N'), test.dgb('RR-M')) and p.plate = (select v.plate from bookings b join vehicles v on v.id = b.vehicle_id where b.id = p.booking_id)), 'RR-M,RR-N');
select test.throws('ticket sweep: only plates of the sweep', $$select test.rr_check('{"place": "burlington", "result": "none_found", "plates": ["NOTOURS1"]}')$$, 'Not a plate of this sweep');
select test.throws('ticket sweep: a place left out says why', $$select test.rr_check('{"place": "ajax", "result": "number_needed"}')$$, 'Say in note');
select test.rr_check(jsonb_build_object('place', 'burlington', 'result', 'none_found', 'plates', test.rr_plates()));
select test.eq('ticket sweep: the search is kept for the rental without a review, and that city is clear for it (7877)',
  (select clear from app.booking_ticket_places(test.dgb('RR-N')) where place_key = 'burlington'), true);
select test.ok('ticket sweep: once every city is searched late enough, an old rental with nothing held leaves the list (7877)',
  test.dgb('RR-N') is not null and app.drr_sweep_rows(now(), now())::text like '%RR-N%' and test.rr_all_searched('RR-N') not like '%RR-N%', null);
select test.ok('ticket sweep: with a deposit still held it stays (7877)', test.rr_all_searched('RR-N', true) like '%RR-N%', null);
-- REQ-1231 (7985): a plate put right is searched again under the right one; a car that got new plates keeps the old one on its past rentals
create function test.rr_replate(p_real boolean) returns text language plpgsql as $$ declare v text; w text; begin
  update deposit_reviews set plate = (select plate from vehicles where id = test.id('vehicle:RRM')) where booking_id = test.dgb('RR-M');
  if p_real then insert into vehicle_plate_history (vehicle_id, plate, from_date) select id, plate, current_date - 200 from vehicles where id = test.id('vehicle:RRM'); end if;   -- date-safe: only has to be long before the rental
  update vehicles set plate = 'RIGHT77' where id = test.id('vehicle:RRM');
  v := (select (plate = 'RIGHT77')::text from deposit_reviews where booking_id = test.dgb('RR-M')) || '/' || (select clear from app.booking_ticket_places(test.dgb('RR-M')) where place_key = 'burlington')
    || '/' || (select clear from app.booking_ticket_places(test.dgb('RR-N')) where place_key = 'burlington');
  begin perform test.rr_check('{"place": "burlington", "result": "none_found", "plates": ["RIGHT77"]}'); w := 'taken'; exception when sqlstate '22023' then w := 'refused'; end;
  v := v || '/' || w || '/' || (select clear from app.booking_ticket_places(test.dgb('RR-M')) where place_key = 'burlington');
  raise exception 'back' using errcode = 'P0099';
exception when sqlstate 'P0099' then return v; end $$;
select test.eq('ticket sweep: a corrected plate moves to the review and the sweep, its search is made again, another car keeps its own (7985)', test.rr_replate(false), 'true/false/true/taken/true');
select test.eq('ticket sweep: new plates on a car leave its past rental and its search as they were (7985)', test.rr_replate(true), 'false/true/true/refused/true');
create function test.rr_all_mark(p text) returns void language sql as $$
  insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.dgb(p), x ->> 'key', x ->> 'name', 'none_found', test.id('rr_fin')
    from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x on conflict (booking_id, place_key) do nothing $$;
create function test.rr_shared_plate() returns text language plpgsql as $$ declare v text; begin
  update vehicles set plate = 'XXXXXXXX' where id in (test.id('vehicle:RRM'), test.id('vehicle:RRN'));
  perform test.dg_hold('RR-M', now() + interval '10 days');
  update deposit_review_sweeps set plates = app.drr_sweep_rows(null) where run_on = (select max(run_on) from deposit_review_sweeps);
  update vehicles set plate = 'WRONG77' where id = test.id('vehicle:RRM');
  perform test.rr_check('{"place": "burlington", "result": "none_found", "plates": ["XXXXXXXX"]}');
  v := (select string_agg(b.booking_number || ':' || p.clear, ',' order by b.booking_number) from bookings b cross join lateral app.booking_ticket_places(b.id) p where b.id in (test.dgb('RR-M'), test.dgb('RR-N')) and p.place_key = 'burlington')
    || '/' || (select count(*) from tasks where task_type = 'plate_changed_checks');
  update vehicles set plate = 'RIGHT77' where id = test.id('vehicle:RRM');
  v := v || '/' || (select count(*) from tasks where task_type = 'plate_changed_checks' and detail like '%WRONG77 to RIGHT77%RR-M.%');
  perform test.rr_all_mark('RR-M');
  v := v || '/' || app.tickets_clear(test.dgb('RR-M')) || '/' || (app.deposit_blockers(test.dgb('RR-M'))::text like '%The plate was changed after this rental%');
  update tasks set status = 'done', completed_at = now() where task_type = 'plate_changed_checks';
  v := v || '/' || app.tickets_clear(test.dgb('RR-M'));
  raise exception 'back' using errcode = 'P0099';
exception when sqlstate 'P0099' then return v; end $$;
select test.eq('ticket sweep: a car leaves the placeholder it shared with another; a real looking old plate is asked about, and the deposit waits for the answer (7985)', test.rr_shared_plate(), 'RR-M:false,RR-N:true/0/1/false/true/true');
-- REQ-1231 (7942): a ticket known from its mailed notice is no search of the plate
create temp table rr_kb as select count(*) n from deposit_review_ticket_checks where place_key in ('ajax', 'vaughan');
create temp table rr_k0 as select test.rr_check(jsonb_build_object('place', p, 'result', 'ticket', 'note', 'Mailed notice', 'plates', jsonb_build_array((select plate from vehicles where id = test.id('vehicle:RRA'))),
  'notice_number', 'ML-' || p, 'amount_cents', 4000 + length(p), 'occurred_at', (select pickup_at + length(p) * interval '2 hours' from bookings where id = test.dgb('RR-1')))) r from unnest(array['ajax', 'vaughan']) p;
select test.eq('ticket sweep: a mailed ticket is logged, also at a place that needs its number, and no rental counts as searched',
  (select count(*) from toll_tickets where notice_number in ('ML-ajax', 'ML-vaughan')) || '/' || (select sum((r ->> 'bookings_checked')::integer) from rr_k0) || '/' ||
  (select count(*) filter (where place_key in ('ajax', 'vaughan')) - (select n from rr_kb) + count(*) filter (where toll_ticket_id in (select id from toll_tickets where notice_number like 'ML-%')) from deposit_review_ticket_checks) || '/' ||
  (select count(*) from jsonb_array_elements(app.ticket_sweep_state(test.id('rr_fin')) -> 'places_left') x where x ->> 'key' = 'ajax' and x ->> 'lookup' = 'unknown') || '/' ||
  (select count(*) from deposit_review_sweeps where place_results ? 'ajax' and run_on = (select max(run_on) from deposit_review_sweeps)), '2/0/0/1/0');
create temp table rr_k1 as select test.rr_check(jsonb_build_object('place', 'ajax', 'result', 'ticket', 'searched', true, 'plates', jsonb_build_array((select plate from vehicles where id = test.id('vehicle:RRA'))),
  'notice_number', 'AJ-77', 'amount_cents', 3000, 'occurred_at', (select pickup_at + interval '5 hours' from bookings where id = test.dgb('RR-1')))) r;
create temp table rr_k2 as select test.rr_check(jsonb_build_object('place', 'ajax', 'result', 'ticket', 'searched', true, 'plates', jsonb_build_array((select plate from vehicles where id = test.id('vehicle:RRA'))),
  'notice_number', 'aj 77', 'amount_cents', 3000, 'occurred_at', (select pickup_at + interval '5 hours' from bookings where id = test.dgb('RR-1')))) r;
select test.eq('ticket sweep: a ticket is logged once, tied to the booking that had the car, and the same number again is not a second one',
  (select (r ->> 'already_logged') from rr_k1) || '/' || (select (r ->> 'already_logged') from rr_k2) || '/' || (select count(*) from toll_tickets where notice_number ilike 'aj%77') || '/' ||
  (select c.result from deposit_review_ticket_checks c where c.booking_id = test.dgb('RR-1') and c.place_key = 'ajax' and c.toll_ticket_id = (select (r ->> 'toll_ticket_id')::uuid from rr_k1)), 'false/true/1/ticket');
select test.rr_check(jsonb_build_object('place', 'mississauga', 'result', 'none_found', 'plates', test.rr_plates()));
select test.eq('ticket sweep: a ticket already recorded for a booking is kept',
  (select result || ':' || (toll_ticket_id is not null) from deposit_review_ticket_checks where booking_id = test.dgb('RR-1') and place_key = 'mississauga'), 'ticket:true');
select test.throws('ticket sweep: a place already searched by plate is not switched off for good', $$select test.rr_check('{"place": "burlington", "result": "number_needed", "note": "x"}')$$, 'is searched by plate');
select test.rr_check('{"place": "hamilton", "result": "blocked", "note": "The page is down"}');
select test.eq('ticket sweep: a page that is down is over for this sweep only',
  (select count(*) from jsonb_array_elements(app.ticket_sweep_state(test.id('rr_fin')) -> 'places_left') x where x ->> 'key' = 'hamilton') || '/' ||
  (select coalesce(x ->> 'lookup', 'unknown') from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'key' = 'hamilton'), '0/unknown');
select test.eq('ticket sweep: the notice of a ticket already logged, under the issuer''s longer name, is the same ticket',
  app.toll_intake_row(jsonb_build_object('kind', 'parking', 'authority', 'Town of Ajax', 'notice_number', 'AJ-77', 'plate', (select plate from vehicles where id = test.id('vehicle:RRA')),
    'occurred_at', now() - interval '3 days', 'amount_cents', 3500), test.id('rr_fin')) ->> 'result', 'duplicate');
-- a run that stopped half way goes on by itself; one that recorded nothing does not
update agent_roles set enabled = true, user_id = test.id('rr_fin') where role = 'finance';
delete from agent_escalations where role = 'finance' and source = 'todo';
insert into agent_escalations (role, source, source_ref, title, status, claimed_at, finished_at)
select 'finance', 'todo', w.task_id::text, 'Sweep', 'failed', now() + interval '1 minute', now() from deposit_review_sweeps w order by run_on desc limit 1;
select test.eq('ticket sweep: a run that recorded nothing is not repeated', app.ticket_sweep_continue(now()), null::uuid);
update agent_escalations set claimed_at = now() - interval '1 hour' where role = 'finance' and source = 'todo';
select test.ok('ticket sweep: a run that recorded something goes on, once at a time', app.ticket_sweep_continue(now()) is not null and app.ticket_sweep_continue(now()) is null);
delete from agent_escalations where role = 'finance' and source = 'todo';
do $$ declare k text; begin
  for k in select x ->> 'key' from jsonb_array_elements(app.ticket_sweep_state(test.id('rr_fin')) -> 'places_left') x where x ->> 'lookup' = 'unknown' loop
    perform test.rr_check(jsonb_build_object('place', k, 'result', 'number_needed', 'note', 'Asks for the ticket number'));
  end loop;
  for k in select x ->> 'key' from jsonb_array_elements(app.ticket_sweep_state(test.id('rr_fin')) -> 'places_left') x loop
    perform test.rr_check(jsonb_build_object('place', k, 'result', 'none_found', 'plates', test.rr_plates()));
  end loop; end $$;
select test.eq('ticket sweep: with no place left every open sweep To do is done, with a result per place',
  (select count(*) from tasks where task_type = 'deposit_review_sweep' and status in ('open', 'in_progress', 'waiting')) || ' ' ||
  (select (t.completion_note like 'NOT COMPLETE. Not checked,%Hamilton. Searched by plate: %Burlington (nothing)%' and t.completion_note like '%Ajax (1 found)%' and t.completion_note like '%only the mailed notice%Vaughan%' and t.completion_note like '%next sweep: Hamilton.%')::text
     from tasks t where t.task_type = 'deposit_review_sweep' and t.status = 'done' order by t.completed_at desc limit 1), '0 true');
-- REQ-1231 (7829): an Admin hears of a place that could not be checked, once, with what its page showed; it closes when the page works
select test.eq('ticket sweep: a blocked place is one Admin To do with the reason, said once, closed when nothing is blocked',
  (select count(*) || (bool_and(queue = 'admin' and title like '%at Hamilton' and detail like '%showed: The page is down%'))::text from tasks where task_type = 'ticket_places_blocked' and status = 'open')
  || '/' || (select (app.ticket_sweep_state(test.id('rr_fin')) #>> '{not_checked,0,why}')), '1true/The page is down');
update tasks set status = 'done', completed_at = now() where task_type = 'ticket_places_blocked';
select app.ticket_sweep_close((select id from deposit_review_sweeps order by run_on desc, created_at desc limit 1), test.id('rr_fin'));
select test.eq('ticket sweep: the same blocked place is not said again', (select count(*) from tasks where task_type = 'ticket_places_blocked'), 1::bigint);
update deposit_review_sweeps set place_results = place_results || '{"hamilton": {"name": "Hamilton", "result": "blocked", "note": "x"}, "ajax": {"name": "Ajax", "result": "blocked", "note": "Down"}}' where run_on = (select max(run_on) from deposit_review_sweeps);
select app.ticket_sweep_close((select id from deposit_review_sweeps order by run_on desc, created_at desc limit 1), test.id('rr_fin'));
update deposit_review_sweeps set place_results = place_results - 'hamilton' - 'ajax' where run_on = (select max(run_on) from deposit_review_sweeps);
select app.ticket_sweep_close((select id from deposit_review_sweeps order by run_on desc, created_at desc limit 1), test.id('rr_fin'));
select test.eq('ticket sweep: another blocked place is a new To do, and with nothing blocked none is open', (select count(*) || '/' || count(*) filter (where status = 'open') from tasks where task_type = 'ticket_places_blocked'), '2/0');
update deposit_review_sweeps set place_results = place_results || '{"hamilton": {"name": "Hamilton", "result": "blocked", "note": "x"}}' where run_on = (select max(run_on) from deposit_review_sweeps);
select app.ticket_sweep_close((select id from deposit_review_sweeps order by run_on desc, created_at desc limit 1), test.id('rr_fin'));
select test.eq('ticket sweep: a place that worked and is blocked again is said again', (select string_agg(title, '|') from tasks where task_type = 'ticket_places_blocked' and status = 'open'), 'Tickets cannot be checked at Hamilton');
delete from tasks where task_type = 'ticket_places_blocked';
update program_settings s set deposit_review_ticket_places = x.p from rr_pl x where x.id = s.id;
update agent_roles a set user_id = r.user_id, enabled = r.enabled from rr_ar r where r.role = a.role;
delete from deposit_review_sweeps where run_on >= app.local_date(test.base(1));
delete from tasks where task_type = 'deposit_review_sweep';

-- ================================================================ 8. Finance staff opt in to Sales
select test.throws('sales: only Finance here', $$select test.rr_do('rr_fleet', 'finance_sales_optin', '{"on": true}')$$, 'Only Finance');
create temp table rr_so as select test.rr_do('rr_fin', 'finance_sales_optin', '{"on": true}') s;
select test.eq('sales: Finance opts in: the Sales path on their academy, not yet Sales',
  (select (s ->> 'opted_in') || ':' || ((s ->> 'path') in ('sales_remote', 'sales_in_person')) || ':' || (s ->> 'ready') from rr_so) || '/' ||
  (select count(*) from academy_enrollments where user_id = test.id('rr_fin') and path_code in ('sales_remote', 'sales_in_person')), 'true:true:false/1');
select test.eq('sales: the state reads the same', (select (s ->> 'opted_in') from (select test.rr_read('rr_fin', 'finance_sales_state', '{}') s) x), 'true');
create temp table rr_so2 as select test.rr_do('rr_fin', 'finance_sales_optin', '{"on": false}') s;
select test.eq('sales: opting out takes the path off', (select (s ->> 'opted_in') from rr_so2) || '/' ||
  (select count(*) from academy_enrollments where user_id = test.id('rr_fin') and path_code in ('sales_remote', 'sales_in_person')), 'false/0');

-- ================================================================ 9. the accident card: the renter's plan policy and the claim page
select test.mk_booking('RR-5', 'RRD', 'rr_r', test.dgl(3), test.dgl(6), 'confirmed');
update bookings set coverage_option = 3 where id = test.dgb('RR-5');
insert into coverage_proofs (booking_id, coverage_option, status, activation_ref, activated_at, confirmed_at) values (test.dgb('RR-5'), 3, 'confirmed', 'ACT-RR5', now(), now());
select test.eq('card: the plan reference from the purchase and the provider''s claim page, no CarmaCars policy',
  (select (c #>> '{coverage,plan_policy_number}') || ' ' || (c #>> '{coverage,plan_claim_url}') from (select app.accident_card(test.dgb('RR-5')) c) x),
  'ACT-RR5 https://www.rentalcover.com/en-us/claim/start');
select test.throws('card: the renter does not enter it', $$select test.rr_do('rr_r', 'plan_policy_set', '{"booking": "RR-5", "policy_number": "RC-1"}')$$, null);
select test.rr_do('rr_cs', 'plan_policy_set', '{"booking": "RR-5", "policy_number": "RC-778899"}');
select test.eq('card: the number staff entered is printed', (select (c #>> '{coverage,plan_policy_number}') || ':' || (c #>> '{coverage,plan_policy_entered}') from (select app.accident_card(test.dgb('RR-5')) c) x), 'RC-778899:true');
select test.throws('card: only on a booking with the plan', $$select test.rr_do('rr_cs', 'plan_policy_set', '{"booking": "RR-1", "policy_number": "RC-1"}')$$, 'does not have the plan');

-- ================================================================ 9b. REQ-1384 (7688): damage in the messages, the Fleet check chased, a prepared release that is no longer right
select test.eq('words: what counts as damage and what does not', (select string_agg(case when app.damage_words(x) is null then '-' else 'D' end, '' order by n) from unnest(array[
  'Someone hit the car on the passenger side', 'there is a dent on the bumper', 'I scratched it, sorry', 'the mirror got broken', 'It was rear-ended',
  'No damage at all', 'is collision coverage included?', 'The website is broken', 'I hit traffic', E'thanks\nOn Dec 5 we wrote:\n> damage report', 'When is my damage deposit back?', E'ok\n-----Original Message-----\nthe damage',
  E'On Mon, Dec 1 we wrote:\n> how was it?\n\nsorry, I dented the door',
  'No damage or scratches, all good', 'late, there''s an accident on the 401', 'I had an accident on the 401', 'someone keyed the car', 'I bumped into a pole', 'smashed window',
  'no scratches, dent on the door though', 'there was an accident on the highway and I was in it']) with ordinality u(x, n)), 'DDDDD-------D--DDDDDD');
select test.mk_renter('rr_dr'); select test.mk_renter('rr_dr2'); select test.mk_vehicle('RRG', 'rr_o'); select test.mk_vehicle('RRH', 'rr_o');
select test.mk_booking('RR-7', 'RRG', 'rr_dr', test.dgl(-9), test.dgl(-7), 'returned');
select test.dg_hold('RR-7', now() + interval '10 days');
create function test.rr_msg(p text, p_body text, p_at timestamptz, p_dir text default 'inbound', p_by uuid default null) returns void language sql as $$
  insert into messages (channel, direction, body, occurred_at, renter_id, sent_by) select 'sms', p_dir, p_body, p_at, renter_id, p_by from bookings where booking_number = p $$;
create function test.rr_held(p text) returns text language sql stable as $$
  select coalesce(string_agg(x ->> 'label', ' | '), '-') from jsonb_array_elements(app.deposit_blockers(test.dgb(p))) x where x ->> 'kind' = 'message' $$;
select test.rr_msg('RR-7', 'the last car had a dent', test.dgl(-12)::timestamptz);
select test.rr_msg('RR-7', 'Your deposit covers any damages', test.dgl(-8)::timestamptz, 'outbound');
select test.eq('messages: one from before the pickup and one the website wrote do not hold the deposit', test.rr_held('RR-7'), '-');
select test.rr_msg('RR-7', 'Hi, someone hit the car in the parking lot', test.dgl(-7)::timestamptz);
select test.ok('messages: the renter''s words hold the deposit and are shown', test.rr_held('RR-7') like 'A message mentions damage: "Hi, someone hit the car in the parking lot" (the renter, %');
select test.eq('messages: on the review for Fleet', (select (v #>> '{messages,0,by}') || ':' || jsonb_array_length(v -> 'messages') from (select test.rr_read('rr_fleet', 'deposit_review', '{"booking": "RR-7"}') v) x), 'renter:1');
create function test.rr_clear(p_user text, p_note text) returns jsonb language sql as $$
  select test.rr_do(p_user, 'deposit_message_clear', jsonb_build_object('booking', 'RR-7', 'note', p_note, 'sources', (select jsonb_agg(m -> 'source') from jsonb_array_elements(app.deposit_damage_messages(test.dgb('RR-7'))) m))) $$;
select test.throws('messages: Finance does not clear them', $$select test.rr_clear('rr_fin', 'It was another car')$$, 'Fleet or an Admin');
select test.throws('messages: the reason is asked', $$select test.rr_clear('rr_fleet', ' ')$$, 'Say why');
create temp table rr_cl as select test.rr_clear('rr_fleet', 'Their own car, not ours') r;
select test.eq('messages: Fleet clears it with the reason', (select r ->> 'checked' from rr_cl) || ':' || test.rr_held('RR-7') || ':' ||
  (select count(*) from booking_events where booking_id = test.dgb('RR-7') and note like 'Messages that mention damage checked%Their own car, not ours'), '1:-:1');
select test.rr_msg('RR-7', 'Paint is scratched at the back', now() - interval '1 hour', 'outbound', test.id('rr_cs'));
select test.ok('messages: a later one, from our own staff, holds it again', test.rr_held('RR-7') like '%Paint is scratched%our side%');
-- 7728: an e-Transfer reported for the deposit holds it until an Admin confirms or declines it; one for the rental does not
create function test.rr_et(p text) returns text language sql stable as $$
  select coalesce(string_agg(x ->> 'label', ' | '), '-') from jsonb_array_elements(app.deposit_blockers(test.dgb(p))) x where x ->> 'kind' = 'etransfer' $$;
insert into etransfer_reports (report_number, booking_id, amount_cents, covers, reported_by, proof_document_id)
values ('ET-RR7', test.dgb('RR-7'), 100000, 'rental', test.id('rr_dr'), (select min(id::text)::uuid from documents));
select test.eq('e-Transfer: one for the rental does not hold the deposit', test.rr_et('RR-7'), '-');
update etransfer_reports set covers = 'deposit' where report_number = 'ET-RR7';
select test.eq('e-Transfer: one for the deposit, not confirmed, holds it', test.rr_et('RR-7'), 'The e-Transfer ET-RR7 of $1,000.00 that replaces the card hold is not confirmed yet: once the money is in the bank, an Admin releases the hold with that reason and then confirms it');
select test.throws('e-Transfer: a release is not prepared before it', $$select app.deposit_release_ask_check(test.dgb('RR-7'), 100)$$, 'ET-RR7');
-- the Admin releases the hold with the reason, then confirms: the e-Transfer is the deposit now
begin;
select test.rr_do('rr_admin', 'hold_action_begin', '{"booking": "RR-7", "action": "release", "override_reason": "The e-Transfer that replaces it is in the bank"}') is not null as begun;
select app.hold_action_finish(test.id('rr_admin'), jsonb_build_object('deposit', d.id, 'ok', true, 'action', 'release')) from deposits d where d.booking_id = test.dgb('RR-7');
select (app.etransfer_plan(id) ->> 'over_cents') = (amount_cents - app.deposit_for_method((select b from bookings b where b.id = booking_id), 'e_transfer'))::text
    or (app.etransfer_plan(id) ->> 'over_cents') = '0' as rr_et_plan from etransfer_reports where report_number = 'ET-RR7' \gset
select test.rr_do('rr_admin', 'etransfer_decide', '{"report": "ET-RR7", "decision": "confirm", "reference": "CARR7728TEST"}') ->> 'status' as rr_et_status \gset
select d.method || '/' || d.paid_method || '/' || d.status || '/' || (app.deposit_guard_facts(d.booking_id) ->> 'available_cents') as rr_et_dep, test.rr_et('RR-7') as rr_et_left from deposits d where d.booking_id = test.dgb('RR-7') \gset
rollback;
select test.ok('e-Transfer: with the hold released its deposit is owed again', :'rr_et_plan'::boolean);
select test.eq('e-Transfer: hold released with the reason, then confirmed: it is the deposit, and nothing waits', :'rr_et_status' || ':' || :'rr_et_dep' || ':' || :'rr_et_left', 'confirmed:offline/e_transfer/captured/100000:-');
update etransfer_reports set status = 'declined', decided_at = now(), decided_by = test.id('rr_fin'), decline_reason = 'Test: not received' where report_number = 'ET-RR7';
select test.eq('e-Transfer: decided, it no longer holds the deposit', test.rr_et('RR-7'), '-');
-- a repeat renter: a text the site tied to their next booking, before that one starts, is still about this return
select test.mk_booking('RR-9', 'RRE', 'rr_dr', test.dgl(20), test.dgl(22), 'confirmed');
select test.rr_msg('RR-7', 'sorry, I dented the door', now() - interval '30 minutes');
update messages set booking_id = test.dgb('RR-9') where body = 'sorry, I dented the door';
select test.ok('messages: one tied to the next booking counts until that one starts', app.deposit_damage_messages(test.dgb('RR-7'))::text like '%dented the door%');
update bookings set pickup_at = pickup_at - interval '21 days', return_at = return_at - interval '21 days' where booking_number = 'RR-9';
select test.ok('messages: also when the next booking never started', app.deposit_damage_messages(test.dgb('RR-7'))::text like '%dented the door%');
update messages set booking_id = test.dgb('RR-3') where body = 'sorry, I dented the door';
select test.ok('messages: not when it is tied to a rental the renter had by then', test.dgb('RR-3') is not null and app.deposit_damage_messages(test.dgb('RR-7'))::text not like '%dented the door%');
-- a text our staff send from the site counts, one the site sends by itself does not
insert into phone_threads (id, number, renter_id) select test.id('rr_th'), '+14165550177', renter_id from bookings where id = test.dgb('RR-7');
insert into phone_outbox (id, thread_id, kind, to_number, body) values (test.id('rr_ox1'), test.id('rr_th'), 'staff', '+14165550177', 'x'), (test.id('rr_ox2'), test.id('rr_th'), 'notify', '+14165550177', 'x');
insert into phone_activity (thread_id, kind, direction, status, body, started_at, outbox_id) values
  (test.id('rr_th'), 'text', 'out', 'sent', 'We saw the dent on the hood', now() - interval '20 minutes', test.id('rr_ox1')),
  (test.id('rr_th'), 'text', 'out', 'sent', 'You pay for damage to the hood', now() - interval '20 minutes', test.id('rr_ox2'));
select test.eq('messages: staff texts sent from the site count, automatic ones do not',
  (select count(*) filter (where m ->> 'words' like '%dent on the hood%') || ':' || count(*) filter (where m ->> 'words' like '%damage to the hood%') from jsonb_array_elements(app.deposit_damage_messages(test.dgb('RR-7'))) m), '1:0');
insert into incidents (kind, vehicle_id, booking_id, status, closed_at) values ('damage_at_return', test.id('vehicle:RRG'), test.dgb('RR-7'), 'closed', now());
select test.eq('messages: an incident of the booking carries what was said before it closed', test.rr_held('RR-7'), '-');

-- the chase: RR-7 is late, RR-8 is due tomorrow at the latest; nobody signed
select test.mk_booking('RR-8', 'RRH', 'rr_dr2', test.dgl(-9), test.dgl(-7), 'returned');
select test.dg_hold('RR-8', now() + interval '10 days');
create temp table rr_due as select id, booking_id, release_due_on from deposits where booking_id in (test.dgb('RR-7'), test.dgb('RR-8'));
update deposits set release_due_on = app.today() - 10 where booking_id = test.dgb('RR-7');
update deposits set release_due_on = app.add_business_days(app.today(), 1) where booking_id = test.dgb('RR-8');
select test.rr_msg('RR-8', 'the bumper has a crack', now() - interval '2 hours');
create temp table rr_t0 as select clock_timestamp() as t0;
create temp table rr_ch as select app.deposit_review_chase() c;
select test.ok('chase: both counted, one late, one soon', (select (c ->> 'reviews_late')::integer >= 1 and (c ->> 'reviews_soon')::integer >= 1 from rr_ch));
select test.eq('chase: the Fleet To do is high', test.rr_tasks('RR-7', 'deposit_review_fleet') || ' ' || test.rr_tasks('RR-8', 'deposit_review_fleet'), '1:fleet:high 1:fleet:high');
select test.eq('chase: no email to anyone, an Admin least of all', (select count(*) from notification_outbox where created_at >= (select t0 from rr_t0)), 0::bigint);
select test.ok('chase: the To do says when and points to the words', exists (select 1 from tasks where booking_id = test.dgb('RR-7') and title like '%was due back%')
  and exists (select 1 from tasks where booking_id = test.dgb('RR-8') and detail like '%mention damage%'));
select test.eq('chase: one notice each for Fleet and (3 business days late) Finance, none for an Admin',
  (select string_agg(k || ':' || (select count(*) from notifications where code = 'staff_deposit_review_due' and user_id = test.id(k)), ' ' order by k) from unnest(array['rr_admin', 'rr_cs', 'rr_fin', 'rr_fleet']) k),
  'rr_admin:0 rr_cs:0 rr_fin:1 rr_fleet:1');
select app.deposit_review_chase();
select test.eq('chase: again the same day: no second notice or To do', (select count(*) from notifications where code = 'staff_deposit_review_due' and user_id = test.id('rr_fleet')) || '/' || test.rr_tasks('RR-7', 'deposit_review_fleet'), '1/1:fleet:high');
-- 7744: nobody has the Fleet function: the Admins sign, so each Admin gets the one notice
begin;
update staff_profiles set is_active = false where functions && array['fleet'];
delete from notifications where code = 'staff_deposit_review_due';
select app.deposit_review_chase();
select app.deposit_review_chase();
select count(*) || ':' || min(url) as rr_no_fleet from notifications where code = 'staff_deposit_review_due' and user_id = test.id('rr_admin') \gset
rollback;
select test.ok('chase: with nobody in Fleet an Admin gets one notice a day, to the Admin page', :'rr_no_fleet' like '1:%/admin/deposit-reviews', :'rr_no_fleet');
update deposit_reviews set fleet_done_at = now() where booking_id = test.dgb('RR-8');
select app.deposit_review_chase();
select test.eq('chase: signed, but a message mentions damage: its own To do for Fleet', test.rr_tasks('RR-8', 'deposit_message_check'), '1:fleet:high');
-- the money gone: nothing left to check
begin; set local session_replication_role = replica;
update deposits set released_cents = amount_cents where booking_id = test.dgb('RR-8');
set local session_replication_role = origin;
select app.deposit_review_chase();
create temp table rr_gone on commit drop as select status from tasks where booking_id = test.dgb('RR-8') and task_type = 'deposit_message_check';
select status as gone from rr_gone \gset
rollback;
select test.eq('chase: no deposit held any more: that To do closes', :'gone', 'done');
select test.rr_do('rr_fleet', 'deposit_message_clear', jsonb_build_object('booking', 'RR-8', 'note', 'Old crack, in the pickup photos', 'sources', (app.deposit_damage_messages(test.dgb('RR-8')) -> 0 ->> 'source')));
select test.eq('chase: checked: that To do closes', (select status from tasks where booking_id = test.dgb('RR-8') and task_type = 'deposit_message_check'), 'done');

-- a prepared release that is no longer right comes off the list; a right one stays
create function test.rr_prepare(p text, p_amount text) returns text language plpgsql as $$
declare v_id uuid;
begin
  insert into tasks (task_type, title, booking_id, queue) values ('api_prepared_money', 'Prepared by Claude: deposit release of ' || p_amount || ' on ' || p, test.dgb(p), 'admin') returning id into v_id;
  perform app.job_todo_sweep();
  return (select status || ':' || coalesce(completion_note, '-') from tasks where id = v_id);
end $$;
select test.ok('prepared: more than what is left is taken off', test.rr_prepare('RR-8', '$99,999.00') like 'cancelled:Not released: only $%');
select test.eq('prepared: no money held is taken off', test.rr_prepare('RR-5', '$50.00'), 'cancelled:Not released: no deposit is held on this booking');
select test.ok('prepared: one already released is done, not refused', test.rr_prepare('RR-2', '$50.00') like 'done:Already released: $%');
select test.eq('prepared: one the deposit covers stays', test.rr_prepare('RR-8', '$1.00'), 'open:-');
-- REQ-1428 (Jan 1 2027): two refunds of other amounts on one booking both stay beside the release; the same one twice is one To do
insert into tasks (task_type, title, booking_id, queue) select 'api_prepared_money', 'Prepared by Claude: refund of ' || x || ' on RR-8', test.dgb('RR-8'), 'admin' from unnest(array['$800.00', '$200.00', '$200.00']) x;
select app.job_todo_sweep();
select test.eq('prepared: each amount stays, a second one of the same goes', (select string_agg(substring(title from '\$[0-9.]+') || ':' || status, ' ' order by title, status) from tasks where task_type = 'api_prepared_money' and booking_id = test.dgb('RR-8') and title not like '%99,999%'), '$1.00:open $200.00:cancelled $200.00:open $800.00:open');
select test.rr_msg('RR-8', 'the door is dented too', now());
select app.job_todo_sweep();
select test.ok('prepared: damage in a message takes it off, with the words', (select status || ':' || completion_note from tasks where task_type = 'api_prepared_money' and title like '%$1.00 on RR-8') like 'cancelled:Not released: A message mentions damage%dented%');
delete from tasks where booking_id in (test.dgb('RR-7'), test.dgb('RR-8')) or task_type = 'api_prepared_money' and booking_id = test.dgb('RR-5');
delete from notifications where code = 'staff_deposit_review_due';
update deposits d set release_due_on = x.release_due_on from rr_due x where x.id = d.id;

-- ================================================================ 10. switched off (as for the suites after this one)
alter table program_settings alter column deposit_review_required set default false;
update program_settings set deposit_review_required = false;
select test.mk_booking('RR-6', 'RRE', 'rr_r', test.dgl(-3), test.dgl(-1), 'returned');
select test.eq('off: no review for a new return, and no review blocker', (select count(*) from deposit_reviews where booking_id = test.dgb('RR-6')) || ':' ||
  (select count(*) from jsonb_array_elements(app.deposit_blockers(test.dgb('RR-2'))) x where x ->> 'kind' = 'review'), '0:0');
