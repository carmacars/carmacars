-- 99: the deposit hold placed on the pickup day on the card on file (migration 0261). Fixtures start with "pd"; 555 numbers.
select test.suite('99 deposit on the pickup day');
select test.mk_user('dpd_admin', 'admin');
select test.mk_owner('dpd_o');
select test.mk_vehicle('DPDA', 'dpd_o');
select test.mk_vehicle('DPDB', 'dpd_o');
select test.mk_vehicle('DPDC', 'dpd_o');
select test.mk_vehicle('DPDD', 'dpd_o');
select test.mk_vehicle('DPDE', 'dpd_o');
select test.mk_renter('dpd_r');
select test.mk_renter('dpd_d');
select test.mk_renter('dpd_x');
select test.mk_renter('dpd_n', false);
update renters set mobile = null where id = test.id('renter:dpd_n');
update program_settings set phone_enabled = true where id = (app.settings()).id;
insert into payment_method_secrets (payment_method_id, processor, processor_customer_id, processor_method_id, fingerprint)
values (test.id('card:dpd_r'), 'stripe', 'cus_dpd_r', 'pm_dpd_r', 'fp_dpd_r'), (test.id('card:dpd_d'), 'stripe', 'cus_dpd_d', 'pm_dpd_d', 'fp_dpd_d');
update payment_methods set funding = 'debit', is_credit = false where id = test.id('card:dpd_d');
create or replace function test.dpd_at(p_hours int) returns text language sql as $$
  select to_char((now() + make_interval(hours => p_hours)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('CC-DPD1', 'DPDA', 'dpd_r', test.dpd_at(30), test.dpd_at(80), 'confirmed');
select test.mk_booking('CC-DPD2', 'DPDB', 'dpd_d', test.dpd_at(30), test.dpd_at(80), 'confirmed');
select test.mk_booking('CC-DPD3', 'DPDC', 'dpd_r', test.dpd_at(30 + 24 * 6), test.dpd_at(80 + 24 * 6), 'confirmed');
select test.mk_booking('CC-DPD4', 'DPDD', 'dpd_x', test.dpd_at(30), test.dpd_at(80), 'confirmed');
select test.mk_booking('CC-DPD5', 'DPDE', 'dpd_r', test.dpd_at(30 + 24 * 12), test.dpd_at(80 + 24 * 12), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number like 'CC-DPD%';
-- a run that starts in the last three minutes of the Toronto day waits for the new day, or the pickup is past before the checks end (Dec 26)
select pg_sleep(case when x.left_s < 180 then x.left_s + 1 else 0 end)
  from (select extract(epoch from date_trunc('day', now() at time zone 'America/Toronto') + interval '1 day' - now() at time zone 'America/Toronto')::float8 as left_s) x;
-- the pickup: soon and still ahead, the same Toronto day (20 minutes from now, or just before midnight when that is
-- sooner), with the hour at midnight so the test does not depend on the clock (a pickup a moment ago needs no link)
create function test.dpd_soon(p_number text) returns void language sql as $$
  update bookings b set pickup_at = x.at, return_at = x.at + (b.return_at - b.pickup_at), original_return_at = x.at + (b.return_at - b.pickup_at)
    from (select least(now() + interval '20 minutes',
                       (date_trunc('day', now() at time zone 'America/Toronto') + interval '1 day' - interval '1 second') at time zone 'America/Toronto') as at) x
   where b.booking_number = p_number $$;
create function test.dpd_due(p_number text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.server_deposit_autos_due()) x where x ->> 'booking_number' = p_number) $$;
create function test.dpd_link_due(p_number text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.server_deposit_links_due()) x where x ->> 'booking_number' = p_number) $$;
create function test.dpd_b(p_number text) returns bookings language sql as $$ select * from bookings where booking_number = p_number $$;
create function test.dpd_tok() returns text language sql as $$ select md5(random()::text) || md5(random()::text) $$;

select test.ok('on by default: the morning of the pickup day, at 8', (select deposit_timing = 'pickup_day' and deposit_auto_hour = 8 from program_settings where id = (app.settings()).id));
-- the time, Toronto
create function test.dpd_due_at(p_pickup text) returns text language sql as $$
  select to_char(app.deposit_auto_due_at(jsonb_populate_record(null::bookings, jsonb_build_object('pickup_at', p_pickup::timestamp at time zone 'America/Toronto'))) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
select test.eq('pickup at 10: the hold at 8 that morning', test.dpd_due_at('2026-12-05 10:00'), '2026-12-05 08:00');
select test.eq('pickup before 8: from midnight that day', test.dpd_due_at('2026-12-05 06:30'), '2026-12-05 00:00');
select test.eq('in summer time too', test.dpd_due_at('2026-07-05 18:00'), '2026-07-05 08:00');
select test.ok('a pickup days away: not due', not test.dpd_due('CC-DPD3'));
select test.ok('a pickup tomorrow: not due yet', not test.dpd_due('CC-DPD1'));
select test.ok('a card on file and the hold to come: the link before pickup is not sent', not test.dpd_link_due('CC-DPD1'));

update program_settings set deposit_auto_hour = 0 where id = (app.settings()).id;
select test.dpd_soon('CC-DPD1');
select test.dpd_soon('CC-DPD2');
select test.dpd_soon('CC-DPD4');
select test.ok('the pickup day: due', test.dpd_due('CC-DPD1'));
select test.ok('the deposit job runs for it', (app.server_jobs_due() ->> 'deposits')::boolean);
select test.ok('the Money tab: scheduled', (app.booking_money(test.id('dpd_admin'), '{"booking": "CC-DPD1"}') #>> '{deposit_auto,status}') = 'scheduled');

-- ================================================================ placed on the card on file
create temp table pd as select 'a'::text k, public.server_deposit_auto_begin((test.dpd_b('CC-DPD1')).id, test.dpd_tok()) v;
select test.eq('the try: the deposit, the saved card', (select (v ->> 'ok') || '/' || (v ->> 'amount_cents') || '/' || (v ->> 'customer_id') || '/' || (v ->> 'method_id') from pd where k = 'a'), 'true/50000/cus_dpd_r/pm_dpd_r');
select test.ok('a hold request made by the job, never sent', exists (select 1 from payment_requests q where q.id = (select (v ->> 'id')::uuid from pd where k = 'a')
  and q.kind = 'hold' and q.covers = 'deposit' and q.channel = 'auto' and q.auto and q.created_by is null and q.status = 'open' and q.texted_at is null));
select test.eq('one try per booking: a second is refused', public.server_deposit_auto_begin((test.dpd_b('CC-DPD1')).id, test.dpd_tok()) ->> 'reason', 'not due');
select test.throws('never two automatic holds', format($s$insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, token_sha256, channel, expires_at)
  values (%L, %L, 'hold', 'deposit', 50000, %L, 'auto', now() + interval '1 day')$s$, (test.dpd_b('CC-DPD1')).id, (test.dpd_b('CC-DPD1')).renter_id, test.dpd_tok()), 'duplicate');
select test.eq('the link is not made while the hold is under way', public.server_deposit_link_payreq((test.dpd_b('CC-DPD1')).id, test.dpd_tok()) ->> 'reason', 'the automatic hold is under way');
select public.server_payreq_attach((select (v ->> 'id')::uuid from pd where k = 'a'), 'pi_dpd_1');
select test.eq('authorized: the hold is recorded', public.server_payreq_settle((select (v ->> 'id')::uuid from pd where k = 'a'), jsonb_build_object('id', 'pi_dpd_1', 'status', 'requires_capture', 'amount', 50000,
  'amount_capturable', 50000, 'customer_id', 'cus_dpd_r', 'method_id', 'pm_dpd_r', 'card', '{"brand": "visa", "last4": "4242", "funding": "credit", "fingerprint": "fp_dpd_r", "exp_month": 12, "exp_year": 2030}'::jsonb)) ->> 'ok', 'true');
select test.eq('the deposit is held on the card, as a hold taken at pickup', (select d.method || '/' || d.status || '/' || d.amount_cents from deposits d where d.booking_id = (test.dpd_b('CC-DPD1')).id), 'card_hold/held/50000');
select test.ok('no longer due; the Money tab says held', not test.dpd_due('CC-DPD1') and (app.booking_money(test.id('dpd_admin'), '{"booking": "CC-DPD1"}') #>> '{deposit_auto,status}') = 'held');
select test.ok('the handover ready check carries it', app.deposit_auto_state((test.dpd_b('CC-DPD1')).id) ->> 'status' = 'held');

-- ================================================================ a debit card on a booking that needs credit
insert into pd select 'd', public.server_deposit_auto_begin((test.dpd_b('CC-DPD2')).id, test.dpd_tok());
select test.ok('a debit card is not used for the hold', (select (v ->> 'ok') = 'false' and v ->> 'reason' like '%debit card%' from pd where k = 'd'));
select test.ok('a task "Deposit not taken" on the booking', exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD2')).id and t.task_type = 'deposit_not_taken' and t.status = 'open'));
select test.ok('the deposit link goes at once', test.dpd_link_due('CC-DPD2'));
select test.eq('the Money tab: failed, with the reason', app.booking_money(test.id('dpd_admin'), '{"booking": "CC-DPD2"}') #>> '{deposit_auto,status}', 'failed');

-- ================================================================ no saved card
select test.ok('no card on file (none saved with Stripe): the link before pickup as before', test.dpd_link_due('CC-DPD4'));
insert into pd select 'x', public.server_deposit_auto_begin((test.dpd_b('CC-DPD4')).id, test.dpd_tok());
select test.eq('the pickup day with no card: not placed, the reason', (select v ->> 'reason' from pd where k = 'x'), 'no card saved for it');
select test.ok('the task opens for it too', exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD4')).id and t.task_type = 'deposit_not_taken'));

-- ================================================================ a decline, then the renter places it with the link
select test.dpd_soon('CC-DPD3');
insert into pd select 'c', public.server_deposit_auto_begin((test.dpd_b('CC-DPD3')).id, test.dpd_tok());
select test.ok('the try starts', (select (v ->> 'ok')::boolean from pd where k = 'c'));
select test.eq('declined at the bank: recorded', public.server_deposit_auto_failed((select (v ->> 'id')::uuid from pd where k = 'c'), 'Your card was declined.') ->> 'status', 'failed');
select test.eq('recorded once', public.server_deposit_auto_failed((select (v ->> 'id')::uuid from pd where k = 'c'), 'again') ->> 'status', 'failed');
select test.eq('one task, the reason in it', (select count(*) || '/' || bool_and(t.detail like '%Your card was declined.%') from tasks t where t.booking_id = (test.dpd_b('CC-DPD3')).id and t.task_type = 'deposit_not_taken'), '1/true');
select test.ok('the link is due at once', test.dpd_link_due('CC-DPD3'));
-- REQ-1293 (7435): the site tries the saved card again by itself, spaced, never beside a try under way
create function test.dpd_age(p_number text, p_minutes int) returns void language sql as $$
  update payment_requests set completed_at = now() - make_interval(mins => p_minutes) where booking_id = (test.dpd_b(p_number)).id and channel = 'auto' and status = 'failed' $$;
select test.ok('REQ-1293: not tried again at once', not test.dpd_due('CC-DPD3'));
select test.dpd_age('CC-DPD3', 31);
select test.ok('REQ-1293: the pickup is within the hour: tried again after 30 minutes', test.dpd_due('CC-DPD3'));
update payment_requests set last_error = 'the bank wants the renter to approve the hold' where booking_id = (test.dpd_b('CC-DPD3')).id and channel = 'auto';
select test.ok('REQ-1293: never again when the bank wants the renter', not test.dpd_due('CC-DPD3'));
update payment_requests set last_error = 'Your card was declined.' where booking_id = (test.dpd_b('CC-DPD3')).id and channel = 'auto';
insert into pd select 'c2', public.server_deposit_auto_begin((test.dpd_b('CC-DPD3')).id, test.dpd_tok());
select test.ok('REQ-1293: a new try, none beside it while it runs', (select v ->> 'ok' = 'true' and v ->> 'id' <> (select v ->> 'id' from pd where k = 'c') from pd where k = 'c2') and not test.dpd_due('CC-DPD3'));
select public.server_deposit_auto_failed((select (v ->> 'id')::uuid from pd where k = 'c2'), 'Your card was declined.');
select test.eq('REQ-1293: still one open task', (select count(*) from tasks t where t.booking_id = (test.dpd_b('CC-DPD3')).id and t.task_type = 'deposit_not_taken' and t.status = 'open'), 1::bigint);
insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, token_sha256, channel, expires_at, status, completed_at, last_error)
  select b.id, b.renter_id, 'hold', 'deposit', 50000, test.dpd_tok(), 'auto', now() + interval '1 day', 'failed', now(), 'Your card was declined.' from bookings b, generate_series(1, 3) where b.booking_number = 'CC-DPD3';
select test.dpd_age('CC-DPD3', 600);
select test.ok('REQ-1293: five tries, then no more', not test.dpd_due('CC-DPD3'));
insert into pd select 'l', public.server_deposit_link_payreq((test.dpd_b('CC-DPD3')).id, encode(sha256('pdlinkabcdefghijklmnopqrstuvwxyz'::bytea), 'hex'));
select test.ok('the link texted to the renter', (public.server_deposit_link_send((select (v ->> 'id')::uuid from pd where k = 'l'), 'https://carmacars.ca/pay/pdlinkabcdefghijklmnopqrstuvwxyz') ->> 'ok')::boolean);
select test.eq('REQ-1293: the link offers the card on file', public.server_payreq_saved_card((select (v ->> 'id')::uuid from pd where k = 'l')) - 'brand' - 'last4', '{"taken": false, "customer_id": "cus_dpd_r", "method_id": "pm_dpd_r"}'::jsonb);
insert into pd select 't', public.server_payreq_saved_claim((select (v ->> 'id')::uuid from pd where k = 'l'));
select test.ok('REQ-1293: one tap at a time, and the site does not try beside it', (select v ->> 'key' is not null from pd where k = 't')
  and public.server_payreq_saved_claim((select (v ->> 'id')::uuid from pd where k = 'l')) ->> 'busy' = 'true' and app.deposit_hold_running((test.dpd_b('CC-DPD3')).id));
update payment_requests set saved_hold_at = now() - interval '6 minutes' where id = (select (v ->> 'id')::uuid from pd where k = 'l');
select test.eq('REQ-1293: a tap with no answer is asked about again under the same key', (select x ->> 'key' || ' ' || (x ->> 'gone') from jsonb_array_elements(public.server_deposit_unclear()) x where x ->> 'booking_number' = 'CC-DPD3'),
  (select v ->> 'key' || ' false' from pd where k = 't'));
select test.eq('REQ-1293: its hold is the request''s own, whoever hears it', public.server_payreq_hold_match((select (v ->> 'id')::uuid from pd where k = 'l'), 'pi_dpd_tap', (select v ->> 'key' from pd where k = 't')), 'ok');
select test.eq('REQ-1293: and it is on the request', (select processor_intent_id from payment_requests where id = (select (v ->> 'id')::uuid from pd where k = 'l')), 'pi_dpd_tap');
select public.server_payreq_saved_release((select (v ->> 'id')::uuid from pd where k = 'l'));
select test.eq('REQ-1293: a hold of a try ended since is given back', public.server_payreq_hold_match((select (v ->> 'id')::uuid from pd where k = 'l'), 'pi_dpd_late', 'an old key'), 'stray');
select test.eq('REQ-1293: a hold of a request that failed or was replaced is given back', public.server_payreq_hold_match((select (v ->> 'id')::uuid from pd where k = 'c'), 'pi_dpd_late'), 'stray');
select test.ok('REQ-1293: only the server reads it', has_function_privilege('service_role', 'public.server_payreq_saved_card(uuid)', 'execute') and not has_function_privilege('anon', 'public.server_payreq_saved_card(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.server_payreq_saved_card(uuid)', 'execute'));
select public.server_payreq_attach((select (v ->> 'id')::uuid from pd where k = 'l'), 'pi_dpd_3');
select public.server_payreq_settle((select (v ->> 'id')::uuid from pd where k = 'l'), jsonb_build_object('id', 'pi_dpd_3', 'status', 'requires_capture', 'amount', 50000,
  'customer_id', 'cus_dpd_r', 'method_id', 'pm_dpd_r', 'card', '{"brand": "visa", "last4": "4242", "funding": "credit", "fingerprint": "fp_dpd_r", "exp_month": 12, "exp_year": 2030}'::jsonb));
select test.ok('placed by the renter: the task closes', not exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD3')).id and t.task_type = 'deposit_not_taken' and t.status in ('open', 'in_progress', 'waiting')));

-- ================================================================ the link by email when there is no mobile
select test.mk_vehicle('DPDF', 'dpd_o');
select test.mk_booking('CC-DPD6', 'DPDF', 'dpd_n', test.dpd_at(10), test.dpd_at(60), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number = 'CC-DPD6';
insert into pd select 'e', public.server_deposit_link_payreq((test.dpd_b('CC-DPD6')).id, encode(sha256('pdemailabcdefghijklmnopqrstuvwxyz'::bytea), 'hex'));
select test.eq('no mobile: the link goes by email', public.server_deposit_link_send((select (v ->> 'id')::uuid from pd where k = 'e'), 'https://carmacars.ca/pay/pdemailabcdefghijklmnopqrstuvwxyz') ->> 'by', 'email');
select test.ok('the booking''s message carries the link; no task', exists (select 1 from messages m where m.booking_id = (test.dpd_b('CC-DPD6')).id and m.body like '%/pay/pdemailabcdefghijklmnopqrstuvwxyz%')
  and not exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD6')).id and t.title like 'Deposit link not sent%'));

-- REQ-390 (second pass, Dec 20): email first even when the renter has a mobile; no email and no mobile makes the task
select test.mk_vehicle('DPDG', 'dpd_o');
select test.mk_booking('CC-DPD7', 'DPDG', 'dpd_r', test.dpd_at(10), test.dpd_at(60), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number = 'CC-DPD7';
insert into pd select 'e7', public.server_deposit_link_payreq((test.dpd_b('CC-DPD7')).id, encode(sha256('pdemail7abcdefghijklmnopqrstuvwxyz'::bytea), 'hex'));
select test.eq('REQ-390: a renter with a mobile and an email gets the link by email first',
  public.server_deposit_link_send((select (v ->> 'id')::uuid from pd where k = 'e7'), 'https://carmacars.ca/pay/pdemail7abcdefghijklmnopqrstuvwxyz') ->> 'by', 'email');
select test.mk_vehicle('DPDH', 'dpd_o');
select test.mk_booking('CC-DPD8', 'DPDH', 'dpd_n', test.dpd_at(10), test.dpd_at(60), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number = 'CC-DPD8';
update renters set email = null, mobile = null, user_id = null where id = (test.dpd_b('CC-DPD8')).renter_id;
insert into pd select 'e8', public.server_deposit_link_payreq((test.dpd_b('CC-DPD8')).id, encode(sha256('pdemail8abcdefghijklmnopqrstuvwxyz'::bytea), 'hex'));
select public.server_deposit_link_send((select (v ->> 'id')::uuid from pd where k = 'e8'), 'https://carmacars.ca/pay/pdemail8abcdefghijklmnopqrstuvwxyz');
select test.ok('REQ-390: no email and no mobile: a "Deposit link not sent" task, not silence',
  exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD8')).id and t.title like 'Deposit link not sent%' and t.status = 'open'));

-- ================================================================ REQ-412, REQ-1048 (7418): a rental over 7 days, the same hold
select test.mk_vehicle('DPDL', 'dpd_o');
select test.mk_renter('dpd_l');
insert into payment_method_secrets (payment_method_id, processor, processor_customer_id, processor_method_id, fingerprint)
values (test.id('card:dpd_l'), 'stripe', 'cus_dpd_l', 'pm_dpd_l', 'fp_dpd_l');
select test.mk_booking('CC-DPDL', 'DPDL', 'dpd_l', test.dpd_at(30), test.dpd_at(30 + 24 * 10), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number = 'CC-DPDL';
select test.dpd_soon('CC-DPDL');
select test.ok('a 10 day rental: due on the pickup day, the Money tab says scheduled', (test.dpd_b('CC-DPDL')).billable_days > (app.settings()).deposit_hold_max_days
  and test.dpd_due('CC-DPDL') and app.deposit_auto_state((test.dpd_b('CC-DPDL')).id) ->> 'status' = 'scheduled');
select test.ok('and staff can make its hold link', (app.payreq_create(test.id('dpd_admin'), jsonb_build_object('booking', 'CC-DPDL', 'kind', 'hold', 'covers', 'deposit', 'channel', 'device', 'token_sha256', test.dpd_tok())) ->> 'amount_cents')::bigint = 50000);
insert into pd select 'pd10', public.server_deposit_auto_begin((test.dpd_b('CC-DPDL')).id, test.dpd_tok());
select public.server_payreq_attach((select (v ->> 'id')::uuid from pd where k = 'pd10'), 'pi_dpd_l');
select public.server_payreq_settle((select (v ->> 'id')::uuid from pd where k = 'pd10'), jsonb_build_object('id', 'pi_dpd_l', 'status', 'requires_capture', 'amount', 50000,
  'amount_capturable', 50000, 'customer_id', 'cus_dpd_l', 'method_id', 'pm_dpd_l', 'card', '{"brand": "visa", "last4": "4242", "funding": "credit", "fingerprint": "fp_dpd_l", "exp_month": 12, "exp_year": 2030}'::jsonb));
select test.ok('its hold is recorded as held, once', (select count(*) = 1 from deposits d where d.booking_id = (test.dpd_b('CC-DPDL')).id and d.method = 'card_hold' and d.status = 'held' and d.amount_cents = 50000)
  and not test.dpd_due('CC-DPDL'));
select test.mk_booking('CC-DPDM', 'DPDL', 'dpd_x', test.dpd_at(30 + 24 * 20), test.dpd_at(30 + 24 * 30), 'confirmed');
update bookings set deposit_pay_method = 'card', deposit_cents = 50000 where booking_number = 'CC-DPDM';
select test.ok('a 10 day rental with no saved card: its deposit link is needed', app.deposit_link_needed(test.dpd_b('CC-DPDM')));

-- ================================================================ cash, and the setting back to the handover
update bookings set deposit_pay_method = 'cash' where booking_number = 'CC-DPD5';
select test.dpd_soon('CC-DPD5');
select test.ok('a cash deposit: never placed on a card', not test.dpd_due('CC-DPD5') and app.deposit_auto_state((test.dpd_b('CC-DPD5')).id) is null);
update bookings set deposit_pay_method = 'card' where booking_number = 'CC-DPD5';
select test.ok('back to a card: due', test.dpd_due('CC-DPD5'));
update program_settings set deposit_timing = 'handover' where id = (app.settings()).id;
select test.ok('At handover (the old way): nothing placed by the job', not test.dpd_due('CC-DPD5'));
select test.ok('and the link before pickup goes as before', test.dpd_link_due('CC-DPD5'));
select test.eq('the Money tab says off', app.deposit_auto_state((test.dpd_b('CC-DPD5')).id) ->> 'status', 'off');
update program_settings set deposit_timing = 'pickup_day', deposit_auto_hour = 8 where id = (app.settings()).id;

-- ================================================================ REQ-1293 (7739): one deposit amount, for the card on file
update bookings set renter_pay_choice = 'debit' where booking_number = 'CC-DPD2';
select test.dpd_soon('CC-DPD2');
insert into pd select 'debit', public.server_deposit_link_payreq((test.dpd_b('CC-DPD2')).id, test.dpd_tok());
select test.eq('a debit card on file: the link asks the debit amount', (select v ->> 'amount_cents' from pd where k = 'debit'), '100000');
select test.ok('the link stays, no second one', app.deposit_link_live(test.dpd_b('CC-DPD2')) and not test.dpd_link_due('CC-DPD2'));
select test.eq('the link offers the saved debit card', public.server_payreq_saved_card((select (v ->> 'id')::uuid from pd where k = 'debit')) ->> 'method_id', 'pm_dpd_d');
create function test.dpd_mail(p_code text, p_number text) returns jsonb language sql as $$
  select app.notification_payload(p_code, jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', p_code, 'entity', 'booking', 'entity_id', (test.dpd_b(p_number)).id,
    'payload', jsonb_build_object('booking_id', (test.dpd_b(p_number)).id))), '{}'::jsonb) $$;
select test.ok('the confirmation, the reminder and the pickup details say the debit amount', test.dpd_mail('renter_booking_confirmed', 'CC-DPD2') ->> 'deposit_line' like '$1,000.00, a hold%'
  and test.dpd_mail('renter_booking_reminder', 'CC-DPD2') ->> 'deposit_amount' = '$1,000.00' and test.dpd_mail('renter_pickup_details', 'CC-DPD2') ->> 'deposit_amount' = '$1,000.00');
select test.eq('the signing summary too', public.server_deposit_amount((test.dpd_b('CC-DPD2')).id), 100000::bigint);
select test.eq('the renter''s walkthrough reads the same amount', public.server_deposit_amount((test.dpd_b('CC-DPD2')).id, true), 100000::bigint);
select test.ok('the staff list at the handover too', array_to_string(app.pickup_outstanding((test.dpd_b('CC-DPD2')).id), ' ') like '%($1,000.00)%' );
select public.server_payreq_hold_reset((select (v ->> 'id')::uuid from pd where k = 'debit'), 'pi_dpd_other', 50000);
select test.ok('the renter typed a credit card on it: the same link goes on, not replaced', app.deposit_link_live(test.dpd_b('CC-DPD2')));
create function test.dpd_need(p_number text) returns bigint language sql as $$
  select (public.server_renter_after_trip((test.dpd_b(p_number)).id, (select user_id from renters where id = (test.dpd_b(p_number)).renter_id)) #>> '{deposit,required_cents}')::bigint $$;
select test.eq('the booking page: the debit amount', test.dpd_need('CC-DPD2'), 100000::bigint);
insert into deposit_pendings (booking_id, amount_cents, reason, started_at) values ((test.dpd_b('CC-DPD2')).id, 50000, 'Card declined at the lot', now() - interval '3 days');
alter table bookings disable trigger user;
update bookings set status = 'on_rent' where booking_number = 'CC-DPD2';
alter table bookings enable trigger user;
select test.eq('the car is out: still owed at the debit amount', app.deposit_pending_state((test.dpd_b('CC-DPD2')).id) ->> 'amount_cents', '100000');
select app.deposit_pending_sweep();
select test.ok('and the To do for staff says it', exists (select 1 from tasks t where t.booking_id = (test.dpd_b('CC-DPD2')).id and t.task_type = 'deposit_pending_overdue' and t.detail like '%$1,000.00%'));
alter table bookings disable trigger user;
update bookings set status = 'confirmed' where booking_number = 'CC-DPD2';
alter table bookings enable trigger user;
delete from deposit_pendings where booking_id = (test.dpd_b('CC-DPD2')).id;
select test.eq('a credit card on file: the deposit as before', app.deposit_amount_said(test.dpd_b('CC-DPD5')), 50000::bigint);
select test.eq('an offer keeps its own amount', app.deposit_amount_said(jsonb_populate_record(test.dpd_b('CC-DPD2'), '{"status": "offered"}')), 50000::bigint);
update bookings set deposit_pay_method = 'e_transfer' where booking_number = 'CC-DPD5';
select test.eq('an e-Transfer deposit: said at its own amount, a card hold asks the card amount', app.deposit_amount_said(test.dpd_b('CC-DPD5')) || '/' || app.deposit_card_amount(test.dpd_b('CC-DPD5')), '100000/50000');
select test.eq('its booking page says its own amount, the hold in the walkthrough the card amount', test.dpd_need('CC-DPD5') || '/' || public.server_deposit_amount((test.dpd_b('CC-DPD5')).id, true), '100000/50000');

-- ================================================================ REQ-1490 (8040): a delivery with no address or no deposit amount tells the renter nothing yet
select test.mk_booking('CC-DPV1', 'DPDE', 'dpd_r', test.dpd_at(24 * 20), test.dpd_at(24 * 22), 'confirmed');
select test.mk_booking('CC-DPV2', 'DPDE', 'dpd_r', test.dpd_at(24 * 24), test.dpd_at(24 * 26), 'confirmed');
select app.process_events(100000);
update bookings set pickup_method = 'delivered', pickup_place = null, deposit_cents = 0, deposit_pay_method = 'card' where booking_number = 'CC-DPV1';
update bookings set pickup_method = 'delivered', pickup_place = '100 Test Street, Toronto', deposit_cents = 50000, deposit_pay_method = 'card' where booking_number = 'CC-DPV2';
create function test.dpd_tell(p_number text, p_code text) returns void language sql as $$
  select app.emit_event(p_code, 'booking', (test.dpd_b(p_number)).id, '{}'::jsonb, 'rq1490:' || p_code || ':' || p_number) $$;
create function test.dpd_out(p_number text) returns text language sql as $$
  select coalesce(string_agg(distinct o.code, ',' order by o.code), 'nothing') from notification_outbox o join app_events e on e.id = o.event_id
   where o.entity_id = (test.dpd_b(p_number)).id and e.dedupe_key like 'rq1490:%' $$;
create function test.dpd_todo(p_number text) returns text language sql as $$
  select coalesce(string_agg(t.status || ' ' || t.queue || ': ' || t.title, '; '), 'none') from tasks t where t.dedupe_key = 'delivery_details:' || (test.dpd_b(p_number)).id $$;
select test.dpd_tell(n, c) from unnest(array['CC-DPV1', 'CC-DPV2']) n, unnest(array['renter_booking_confirmed', 'renter_pickup_details']) c;
select app.process_events(100000);
select test.eq('REQ-1490: no confirmation and no pickup message without the address and the deposit', test.dpd_out('CC-DPV1'), 'nothing');
select test.eq('REQ-1490: a complete delivery gets both', test.dpd_out('CC-DPV2') || ' / ' || test.dpd_todo('CC-DPV2'), 'renter_booking_confirmed,renter_pickup_details / none');
select test.eq('REQ-1490: no automatic deposit link', public.server_deposit_link_payreq((test.dpd_b('CC-DPV1')).id, test.dpd_tok()) ->> 'ok', 'false');
select test.eq('REQ-1490: one To do says what is missing', test.dpd_todo('CC-DPV1'), 'open admin: Delivery CC-DPV1: add the delivery address and the deposit amount');
select test.ok('REQ-1490: in plain words', (select detail like '%this delivery has no delivery address and no deposit amount. Add it with Edit booking%' from tasks where dedupe_key = 'delivery_details:' || (test.dpd_b('CC-DPV1')).id));
create function test.dpd_hold(p_number text, p_channel text) returns text language sql as $$
  select app.payreq_create(test.id('dpd_admin'), jsonb_build_object('booking', p_number, 'kind', 'hold', 'covers', 'deposit', 'channel', p_channel, 'token_sha256', test.dpd_tok())) ->> 'amount_cents' $$;
update bookings set deposit_cents = 50000 where booking_number = 'CC-DPV1';
select test.eq('REQ-1490: the same To do, now the address only', test.dpd_todo('CC-DPV1'), 'open admin: Delivery CC-DPV1: add the delivery address');
select test.throws('REQ-1490: staff cannot text the deposit link yet', $$select test.dpd_hold('CC-DPV1', 'text')$$, '%add the delivery address to the booking first%');
select test.eq('REQ-1490: the card can still be taken at the counter', test.dpd_hold('CC-DPV1', 'device'), '50000');
select test.eq('REQ-1490: a complete delivery gets its link', test.dpd_hold('CC-DPV2', 'text'), '50000');
update bookings set pickup_place = (app.settings()).company_address where booking_number = 'CC-DPV1';
select app.process_events(100000);
select test.eq('REQ-1490: our own office is not a delivery address', test.dpd_out('CC-DPV1'), 'nothing');
update bookings set pickup_place = '200 Sample Road, Toronto' where booking_number = 'CC-DPV1';
select app.process_events(100000);
select test.eq('REQ-1490: complete: both go out once and the To do closes', test.dpd_out('CC-DPV1') || ' / ' || test.dpd_todo('CC-DPV1'),
  'renter_booking_confirmed,renter_pickup_details / done admin: Delivery CC-DPV1: add the delivery address');
select test.ok('REQ-1490: with the address of the renter', (select bool_and(o.payload::text like '%200 Sample Road%') from notification_outbox o
  where o.entity_id = (test.dpd_b('CC-DPV1')).id and o.code = 'renter_booking_confirmed' and o.event_id in (select id from app_events where dedupe_key like 'rq1490:%')));
select test.ok('REQ-1490: a waived deposit counts, and a collected car needs no address', app.delivery_missing(jsonb_populate_record(test.dpd_b('CC-DPV2'), '{"deposit_cents": 0, "deposit_waived_at": "2026-12-01"}')) is null
  and app.delivery_missing(jsonb_populate_record(test.dpd_b('CC-DPV2'), '{"pickup_method": "self", "pickup_place": null, "deposit_cents": 0}')) is null);
