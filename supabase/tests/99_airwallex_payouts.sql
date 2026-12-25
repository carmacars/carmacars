-- 99: every payout goes out through Airwallex, approved in the Sunday Admin call (migration 6060, REQ-793).
-- The run is built from an approved owner statement, an approved staff pay line and approved partner commissions; approval
-- outside the call is refused; the claim re-checks the switch, the approval, the bank account and every source; a source
-- sits on one live payout only; paid at Airwallex, the existing steps record it; failed, the sources go back to the run.
-- Dummy data; every address is example.test; fixtures start with "apo_".
select test.suite('99 Airwallex payouts');
update admin_call_decks set call_at = call_at - interval '30 days'
 where now() between call_at - interval '1 day' and call_at + interval '1 day';   -- no call of the base data is "on now"
update program_settings set payouts_airwallex_on = true where id is not null;
select test.mk_user('apo_a1', 'admin');
select test.mk_user('apo_a2', 'admin');
select test.mk_user('apo_staff', 'field');
select test.mk_owner('apo_owner');
create function test.apo_do(p_name text, p jsonb, p_who text default 'apo_a1') returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'admin_do', p_name, p) $$;

-- fixtures: an approved statement, an approved pay line, two approved partner commissions (one a clawback), bank accounts
set session_replication_role = replica;
insert into owner_statements (id, owner_id, statement_month, payout_date, status, approved_by, payout_cents)
values (test.id('apo_st'), test.id('owner:apo_owner'), date '2031-01-01', date '2031-02-10', 'approved', test.id('apo_a1'), 150000);
insert into field_pay_runs (id, period_start, period_end, status, approved_by, approved_at) values (test.id('apo_run'), date '2031-01-05', date '2031-01-18', 'approved', test.id('apo_a1'), now());
insert into field_pay_lines (id, run_id, staff_id, rate_cents, gross_cents, wage_cents, net_cents, statement_number) values (test.id('apo_line'), test.id('apo_run'), test.id('apo_staff'), 2000, 70000, 70000, 64000, 'PS-APO-1');
insert into referral_partners (id, kind, business_name, contact_name, email, referral_code) values (test.id('apo_partner'), 'body_shop', 'Apo Collision', 'Sam Apo', 'apo.partner@example.test', 'APOPART1');
insert into referral_partner_earnings (id, booking_id, partner_id, rate_kind, rate_bps, base_cents, amount_cents, status, approved_by, approved_at)
values (test.id('apo_e1'), test.id('apo_b1'), test.id('apo_partner'), 'percent', 6000, 100000, 60000, 'approved', test.id('apo_a1'), now()),
       (test.id('apo_e2'), test.id('apo_b2'), test.id('apo_partner'), 'percent', 6000, 100000, 60000, 'approved', test.id('apo_a1'), now());
insert into referral_partner_earnings (id, booking_id, partner_id, kind, clawback_of, rate_kind, base_cents, amount_cents, status)
values (test.id('apo_e3'), test.id('apo_b2'), test.id('apo_partner'), 'clawback', test.id('apo_e2'), 'percent', 0, -10000, 'approved');
set session_replication_role = default;
insert into owner_payout_accounts (owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at)
values (test.id('owner:apo_owner'), 'bank_transfer', 'Apo Owner', '004', '12345', 'v1.aaaa.bbbb', '1234', true, now());
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at)
values (test.id('apo_staff'), 'bank_transfer', 'Apo Staff', '003', '54321', 'v1.cccc.dddd', '5678', true, now());

-- 1. the run
select test.lives('the run is built', $$select test.apo_do('payouts_build', '{}')$$);
create function test.apo_p(p_kind text) returns payouts language sql as $$
  select p from payouts p where p.status not in ('failed', 'cancelled') and ((p_kind = 'owner' and p.owner_statement_id = test.id('apo_st'))
    or (p_kind = 'staff' and p.field_pay_line_id = test.id('apo_line')) or (p_kind = 'partner' and p.referral_partner_id = test.id('apo_partner'))) order by p.created_at desc limit 1 $$;
select test.eq('owner: the statement''s payout, waiting', ((test.apo_p('owner')).amount_cents::text || '/' || (test.apo_p('owner')).status), '150000/pending_approval');
select test.eq('staff: the pay line''s net pay, not the gross (REQ-1258)', ((test.apo_p('staff')).amount_cents::text || '/' || (test.apo_p('staff')).kind), '64000/staff_pay');
select test.eq('partner: the commissions net of the clawback', ((test.apo_p('partner')).amount_cents::text || '/' || (test.apo_p('partner')).kind), '110000/partner_commission');
select test.lives('built again: nothing new', $$select test.apo_do('payouts_build', '{}')$$);
select test.eq('...one live payout each', (select count(*) from payouts where status not in ('failed', 'cancelled') and (owner_statement_id = test.id('apo_st') or field_pay_line_id = test.id('apo_line') or referral_partner_id = test.id('apo_partner'))), 3::bigint);
select test.throws('a source cannot sit on a second live payout', format($s$insert into payout_sources (payout_id, source, source_id, amount_cents) values (%L, 'field_pay_line', %L, 64000)$s$,
  (test.apo_p('owner')).id, test.id('apo_line')), '%payout_sources_live%');

-- 2. approval: only during the call
select test.throws('Approve outside the call is refused', format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L))$s$, (test.apo_p('staff')).id), '%during the Sunday Admin call%');
select test.eq('...still waiting', (test.apo_p('staff')).status, 'pending_approval');
create temp table apo_far as select app.admin_call_build(now() + interval '8 days', test.id('apo_a1')) id;
select test.throws('a deck for a call days away cannot approve a payout', format($s$select test.apo_do('admin_call_decide', jsonb_build_object('deck', %L, 'key', %L, 'decision', 'approve'))$s$,
  (select id from apo_far), 'payout:' || (test.apo_p('staff')).id), '%during the Sunday Admin call%');
create temp table apo_deck as select app.admin_call_build(now(), test.id('apo_a1')) id;
select test.ok('the deck has the Payouts slide with all three', (select count(*) = 3 from admin_call_decks d, jsonb_array_elements(d.slides) x, jsonb_array_elements(x -> 'items') i
  where d.id = (select id from apo_deck) and x ->> 'key' = 'payouts' and i ->> 'key' in ('payout:' || (test.apo_p('owner')).id, 'payout:' || (test.apo_p('staff')).id, 'payout:' || (test.apo_p('partner')).id)));
select test.ok('...and no payout item on any other slide', not exists (select 1 from admin_call_decks d, jsonb_array_elements(d.slides) x, jsonb_array_elements(coalesce(x -> 'items', '[]')) i
  where d.id = (select id from apo_deck) and x ->> 'key' <> 'payouts' and i ->> 'kind' = 'payout'));
select test.lives('approved in the call (staff)', format($s$select test.apo_do('admin_call_decide', jsonb_build_object('deck', %L, 'key', %L, 'decision', 'approve'))$s$,
  (select id from apo_deck), 'payout:' || (test.apo_p('staff')).id));
select test.eq('...approved, with the call recorded', ((test.apo_p('staff')).status || '/' || ((test.apo_p('staff')).call_approved_by = test.id('apo_a1'))::text), 'approved/true');
select test.lives('approved on the Payouts tab during the call (owner)', format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L), 'apo_a2')$s$, (test.apo_p('owner')).id));
select test.lives('held to the next call (partner)', format($s$select test.apo_do('admin_call_decide', jsonb_build_object('deck', %L, 'key', %L, 'decision', 'deny'))$s$,
  (select id from apo_deck), 'payout:' || (test.apo_p('partner')).id));
select test.eq('...still waiting', (test.apo_p('partner')).status, 'pending_approval');
select test.throws('an approved amount cannot change', format($s$update payouts set amount_cents = 1 where id = %L$s$, (test.apo_p('staff')).id), '%cannot be altered%');
select test.throws('Record paid by hand is refused while Airwallex sends it', format($s$select test.apo_do('payout_paid', jsonb_build_object('id', %L, 'reference', 'HAND1'))$s$, (test.apo_p('staff')).id), '%do not pay it by hand%');

-- 3. the job: due, claim, send, paid
-- 6690 (owner Dec 12 14:06 UTC): no owner payout goes out before the owner picked the invoice option, whoever approved it
select test.ok('owner with no invoice option picked: not due to send', not ((public.server_payouts_due() -> 'send') ? (test.apo_p('owner')).id::text));
select test.eq('...and the claim refuses it', (public.server_payout_claim((test.apo_p('owner')).id) ->> 'reason'), 'The owner has not picked the invoice option');
update owners set payout_invoice_choice_at = now() where id = test.id('owner:apo_owner');
select test.ok('due to send: staff and owner, not the held partner', (select (x -> 'send') ? (test.apo_p('staff')).id::text and (x -> 'send') ? (test.apo_p('owner')).id::text and not (x -> 'send') ? (test.apo_p('partner')).id::text
  from (select public.server_payouts_due() x) q));
select test.eq('the jobs plan has payouts', (app.server_jobs_due() ->> 'payouts'), 'true');
update program_settings set payouts_airwallex_on = false where id is not null;
select test.eq('switched off: the claim refuses', (public.server_payout_claim((test.apo_p('staff')).id) ->> 'reason'), 'Airwallex payouts are switched off');
update program_settings set payouts_airwallex_on = true where id is not null;
update field_pay_lines set net_cents = 99000 where id = test.id('apo_line');
select test.ok('a pay line changed after approval: refused', (public.server_payout_claim((test.apo_p('staff')).id) ->> 'reason') like '%pay line amount changed%');
select test.eq('7316 (REQ-1080): ...and the Admins get one urgent To do naming the fix, not a silent skip every 5 minutes',
  (select count(*) || '/' || max(priority) from tasks where task_type = 'payout_problem' and related_id = (test.apo_p('staff')).id and detail like '%pay line amount changed%Cancel it%'), '1/urgent');
select public.server_payout_claim((test.apo_p('staff')).id);
select test.eq('...asked again, still one', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (test.apo_p('staff')).id), 1::bigint);
update field_pay_lines set net_cents = 64000 where id = test.id('apo_line');
create temp table apo_c as select public.server_payout_claim((test.apo_p('staff')).id) c;
select test.eq('claimed: the request id, the bank, the reason', (select (c ->> 'ok') || '/' || (c ->> 'request_id' ~ '^cc_payout_[0-9a-f]{32}$')::text || '/' || (c -> 'bank' ->> 'account_last4') || '/' || (c ->> 'reason') from apo_c), 'true/true/5678/wages_salary');
select test.eq('...one attempt, the method left as the bank transfer it is', ((test.apo_p('staff')).method || '/' || (test.apo_p('staff')).awx_attempts), 'bank_transfer/1');
select test.lives('the beneficiary is kept for the account', format($s$select public.server_payout_beneficiary(%L, 'ben_apo_1')$s$, (test.apo_p('staff')).id));
select test.lives('the transfer is recorded', format($s$select public.server_payout_result(%L, '{"transfer_id": "tr_apo_1", "status": "PROCESSING"}')$s$, (test.apo_p('staff')).id));
select test.eq('...sent', (test.apo_p('staff')).status, 'sent');
select test.eq('a sent payout is not claimed again', (public.server_payout_claim((test.apo_p('staff')).id) ->> 'ok'), 'false');
select test.throws('a second transfer cannot be recorded on it', format($s$update payouts set awx_transfer_id = 'tr_other' where id = %L$s$, (test.apo_p('staff')).id), '%cannot change%');
select test.lives('Airwallex: paid', format($s$select public.server_payout_result(%L, '{"status": "PAID"}')$s$, (test.apo_p('staff')).id));
select test.eq('...the payout is paid', (select status from payouts where awx_transfer_id = 'tr_apo_1'), 'paid');
select test.eq('...the pay line is paid by bank transfer with the Airwallex reference', (select status || '/' || method || '/' || reference from field_pay_lines where id = test.id('apo_line')), 'paid/bank_transfer/Airwallex tr_apo_1');
select test.eq('...the pay statement email is on its way', (select count(*) from app_events where code = 'staff_pay_statement' and entity_id = test.id('apo_line')), 1::bigint);
select test.eq('paid twice: nothing more', (public.server_payout_result((select id from payouts where awx_transfer_id = 'tr_apo_1'), '{"status": "PAID"}') ->> 'status'), 'paid');
-- REQ-1296 (7443): a payout To do closes by itself once its problem is over, and never touches a payout
select app.payout_todos_settle();
select test.eq('7443: the staff payout was paid, so its To do is closed', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (select id from payouts where awx_transfer_id = 'tr_apo_1') and status not in ('done', 'cancelled')), 0::bigint);

-- 4. the owner: refused by Airwallex, back into the run, approved again, paid
select test.eq('owner claimed', (public.server_payout_claim((test.apo_p('owner')).id) ->> 'reason'), 'professional_business_services');
create temp table apo_o as select (test.apo_p('owner')).id id;
select test.lives('Airwallex refused it for good', format($s$select public.server_payout_result(%L, '{"error": "account_number is invalid", "final": true}')$s$, (select id from apo_o)));
select test.eq('...failed', (select status from payouts where id = (select id from apo_o)), 'failed');
select test.eq('...its statement is free for the next run', (select count(*) from payout_sources where source_id = test.id('apo_st') and released_at is null), 0::bigint);
select test.eq('...the Admins have a To do', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (select id from apo_o)), 1::bigint);
select app.payout_todos_settle();
select test.eq('7443: refused and nothing sent in its place: the To do stays open', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (select id from apo_o) and status not in ('done', 'cancelled')), 1::bigint);
begin;
update owner_statements set status = 'paid' where id = test.id('apo_st');
select app.payout_todos_settle();
select count(*) as apo_open from tasks where task_type = 'payout_problem' and related_id = (select id from apo_o) and status not in ('done', 'cancelled') \gset
rollback;
select test.eq('7443: ...paid by hand instead, it closes', :apo_open::bigint, 0::bigint);
select test.lives('the next run', $$select test.apo_do('payouts_build', '{}')$$);
select test.ok('...a new payout for the statement, waiting for the call again', (test.apo_p('owner')).id <> (select id from apo_o) and (test.apo_p('owner')).status = 'pending_approval');
select test.eq('...not due to send', ((public.server_payouts_due() -> 'send') ? (test.apo_p('owner')).id::text), false);
select test.lives('approved in the call', format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L))$s$, (test.apo_p('owner')).id));
select test.eq('claimed with a new request id', (public.server_payout_claim((test.apo_p('owner')).id) ->> 'request_id') <> (select awx_request_id from payouts where id = (select id from apo_o)), true);
select test.lives('sent and paid', format($s$select public.server_payout_result(%L, '{"transfer_id": "tr_apo_2", "status": "PAID"}')$s$, (test.apo_p('owner')).id));
select test.eq('...the statement is paid', (select status from owner_statements where id = test.id('apo_st')), 'paid');
select app.payout_todos_settle();
select test.eq('7443: the newer payout was sent, so the refused one''s To do is closed', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (select id from apo_o) and status not in ('done', 'cancelled')), 0::bigint);
select test.lives('the bank sent it back after it was paid', format($s$select public.server_payout_result(%L, '{"status": "FAILED", "error": "account closed"}')$s$, (select id from payouts where awx_transfer_id = 'tr_apo_2')));
select app.payout_todos_settle();
select test.eq('7443: money the bank sent back always waits for an Admin', (select count(*) from tasks where task_type = 'payout_problem' and related_id = (select id from payouts where awx_transfer_id = 'tr_apo_2') and status not in ('done', 'cancelled')), 1::bigint);
select test.eq('...recorded failed, the statement stays paid until an Admin looks (never sent again by itself)', (select p.status || '/' || st.status || '/' || (select count(*) from payout_sources s where s.payout_id = p.id and s.released_at is null)
  from payouts p, owner_statements st where p.awx_transfer_id = 'tr_apo_2' and st.id = test.id('apo_st')), 'failed/paid/1');
select test.lives('another run', $$select test.apo_do('payouts_build', '{}')$$);
select test.eq('...does not pay the statement again', (select count(*) from payouts where owner_statement_id = test.id('apo_st') and status = 'pending_approval'), 0::bigint);

-- 5. the partner: no bank account yet, asked for one; then paid with the email
select test.lives('next week''s call approves the partner payout', format($s$select app.payout_approve_in_call(%L, %L, %L)$s$, test.id('apo_a1'), (test.apo_p('partner')).id, (select id from apo_deck)));
select test.eq('...no bank account: not due to send', ((public.server_payouts_due() -> 'send') ? (test.apo_p('partner')).id::text), false);
select test.eq('...the partner email waits for the job (signed link)', (test.apo_p('partner')).partner_notice, 'partner_payout_bank_needed');
select test.eq('...Finance has a To do', (select count(*) from tasks where task_type = 'payout_bank_needed' and related_id = (test.apo_p('partner')).id), 1::bigint);
select test.lives('the job queues the email with the link', format($s$select public.server_payout_partner_notice(%L, 'https://carmacars.ca/partners/portal/x/y')$s$, (test.apo_p('partner')).id));
select test.eq('...queued to the partner', (select count(*) from notification_outbox where code = 'partner_payout_bank_needed' and entity_id = (test.apo_p('partner')).id and to_address = 'apo.partner@example.test'), 1::bigint);
select test.throws('the partner page refuses a short account number', format($s$select public.server_partner_bank_submit(%L, '{"holder": "Apo Collision", "institution_no": "004", "transit_no": "12345", "account_no": "x", "account_last4": "9999"}')$s$, test.id('apo_partner')), '%account number%');
create temp table apo_pb as select public.server_partner_bank_submit(test.id('apo_partner'), '{"holder": "Apo Collision", "institution_no": "004", "transit_no": "12345", "account_no": "v1.eeee.ffff", "account_last4": "9999"}') r;
select test.eq('...given, not verified: still not due', ((public.server_payouts_due() -> 'send') ? (test.apo_p('partner')).id::text), false);
select test.throws('Finance cannot verify it', format($s$select test.apo_do('partner_bank_verify', jsonb_build_object('id', %L, 'method', 'called'), 'apo_staff')$s$, (select r ->> 'id' from apo_pb)), '%');
select test.lives('an Admin verifies it', format($s$select test.apo_do('partner_bank_verify', jsonb_build_object('id', %L, 'method', 'Called the partner on the number on file'))$s$, (select r ->> 'id' from apo_pb)));
select test.ok('...now due to send', (public.server_payouts_due() -> 'send') ? (test.apo_p('partner')).id::text);
update referral_partner_earnings set status = 'reversed' where id = test.id('apo_e1');
select test.ok('a commission reversed after approval: refused', (public.server_payout_claim((test.apo_p('partner')).id) ->> 'reason') like '%commission reversed%');
update referral_partner_earnings set status = 'approved' where id = test.id('apo_e1');
select test.eq('claimed (company, partner bank)', (public.server_payout_claim((test.apo_p('partner')).id) -> 'bank' ->> 'account_last4'), '9999');
select test.lives('sent and paid', format($s$select public.server_payout_result(%L, '{"transfer_id": "tr_apo_3", "status": "PAID"}')$s$, (test.apo_p('partner')).id));
select test.eq('...each commission paid, one partner payout of the net', (select string_agg(distinct e.status, ',') || '/' || (select amount_cents from referral_partner_payouts rp where rp.partner_id = test.id('apo_partner'))
  from referral_partner_earnings e where e.partner_id = test.id('apo_partner')), 'paid/110000');
select test.lives('the paid email goes with the link', format($s$select public.server_payout_partner_notice(%L, 'https://carmacars.ca/partners/portal/x/y')$s$, (select id from payouts where awx_transfer_id = 'tr_apo_3')));
select test.eq('...queued once', (select count(*) from notification_outbox where code = 'partner_payout_sent' and entity_id = (select id from payouts where awx_transfer_id = 'tr_apo_3')), 1::bigint);

-- 6. review fixes: the statement approval's own payout is adopted; one run at a time; no hand cancel or pay while sending;
--    no "final" failure after the first try; an Admin's checked "not sent"; a cancel gives the sources back
set session_replication_role = replica;
insert into owner_statements (id, owner_id, statement_month, payout_date, status, approved_by, payout_cents)
values (test.id('apo_st2'), test.id('owner:apo_owner'), date '2031-02-01', date '2031-03-10', 'approved', test.id('apo_a1'), 20000);
insert into payouts (id, payee_type, owner_id, kind, owner_statement_id, amount_cents, method, scheduled_for, status, approved_by, approved_at)
values (test.id('apo_p2'), 'owner', test.id('owner:apo_owner'), 'owner_statement', test.id('apo_st2'), 20000, 'bank_transfer', app.today(), 'approved', test.id('apo_a1'), now());
insert into field_pay_runs (id, period_start, period_end, status, approved_by, approved_at) values (test.id('apo_run2'), date '2031-01-19', date '2031-02-01', 'approved', test.id('apo_a1'), now());
insert into field_pay_lines (id, run_id, staff_id, rate_cents, gross_cents, wage_cents, net_cents, statement_number) values (test.id('apo_line2'), test.id('apo_run2'), test.id('apo_staff'), 2000, 3000, 3000, 3000, 'PS-APO-2');
set session_replication_role = default;
select test.lives('a run with the statement approval''s own payout', $$select test.apo_do('payouts_build', '{}')$$);
select test.eq('...adopted: no second payout for the statement', (select count(*)::text || '/' || bool_and(id = test.id('apo_p2'))::text from payouts where owner_statement_id = test.id('apo_st2')), '1/true');
select test.eq('...its source is on it', (select count(*) from payout_sources where payout_id = test.id('apo_p2') and released_at is null), 1::bigint);
select test.eq('...not sent before the call approves it', ((public.server_payouts_due() -> 'send') ? test.id('apo_p2')::text), false);
select test.lives('the call approves it', format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L))$s$, test.id('apo_p2')));
select test.eq('...the approved bank account is pinned', (select awx_account_id is not null from payouts where id = test.id('apo_p2')), true);
select test.eq('claimed once', (public.server_payout_claim(test.id('apo_p2')) ->> 'ok'), 'true');
select test.eq('...a second run at the same time is refused', (public.server_payout_claim(test.id('apo_p2')) ->> 'reason'), 'Another run is sending it');
select test.throws('Cancel is refused while Airwallex sends it', format($s$select test.apo_do('payout_cancel', jsonb_build_object('id', %L, 'reason', 'x'))$s$, test.id('apo_p2')), '%Airwallex is sending%');
select test.throws('...also by any other path', format($s$update payouts set status = 'cancelled' where id = %L$s$, test.id('apo_p2')), '%Airwallex is sending%');
select test.lives('a timeout: tried again later', format($s$select public.server_payout_result(%L, '{"error": "timeout", "final": false}')$s$, test.id('apo_p2')));
select test.eq('...the second try', (public.server_payout_claim(test.id('apo_p2')) ->> 'recover'), 'true');
select test.lives('a refusal on the second try', format($s$select public.server_payout_result(%L, '{"error": "bad request", "final": true}')$s$, test.id('apo_p2')));
select test.eq('...is not final: a transfer may exist, so never failed and built again by itself', (select status from payouts where id = test.id('apo_p2')), 'approved');
select test.throws('Not sent at Airwallex is refused before five tries', format($s$select test.apo_do('payout_awx_not_sent', jsonb_build_object('id', %L))$s$, test.id('apo_p2')), '%stuck%');
update payouts set awx_attempts = 5 where id = test.id('apo_p2');
select test.lives('an Admin checked Airwallex: not sent', format($s$select test.apo_do('payout_awx_not_sent', jsonb_build_object('id', %L))$s$, test.id('apo_p2')));
select test.eq('...failed, the statement free for the next run', (select status from payouts where id = test.id('apo_p2')) || '/' || (select count(*) from payout_sources where source_id = test.id('apo_st2') and released_at is null), 'failed/0');
select test.lives('the next run', $$select test.apo_do('payouts_build', '{}')$$);
create temp table apo_p3 as select id from payouts where owner_statement_id = test.id('apo_st2') and status = 'pending_approval';
select test.eq('...a new payout for the statement (the failed one does not hold it)', (select count(*) from apo_p3), 1::bigint);
select test.lives('cancelled before the call', format($s$select test.apo_do('payout_cancel', jsonb_build_object('id', %L, 'reason', 'owner asked'))$s$, (select id from apo_p3)));
select test.eq('...its statement goes back to the next run', (select count(*) from payout_sources where source_id = test.id('apo_st2') and released_at is null), 0::bigint);
create temp table apo_l2 as select id from payouts where field_pay_line_id = test.id('apo_line2');
select test.lives('the call approves the second pay line', format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L))$s$, (select id from apo_l2)));
select test.throws('the pay line cannot be paid by hand now', format($s$select test.apo_do('field_pay_line_paid', jsonb_build_object('line_id', %L, 'method', 'e_transfer', 'reference', 'HAND22'))$s$, test.id('apo_line2')), '%approved for Airwallex%');

-- 7. the board
select test.ok('Admin reads the board', jsonb_array_length(public.door(test.id('apo_a1'), 'aal2', 'admin_read', 'payouts_board', '{}') -> 'rows') >= 4);
select test.throws('a field staff member cannot', format($s$select public.door(%L, 'aal2', 'va_read', 'payouts_board', '{}')$s$, test.id('apo_staff')), '%');
select test.eq('the Airwallex functions are the server''s only', has_function_privilege('authenticated', 'public.server_payout_claim(uuid)', 'execute'), false);


-- 8. REQ-1125 (6731): the wallet guard
select test.eq('wallet short: says short for an approved payout over the balance', (public.server_payout_wallet_check(array[(select id from apo_l2)], 100)->>'short')::boolean, true);
select test.eq('...and raises one urgent To do', (select count(*) from tasks where task_type = 'payout_problem' and dedupe_key like 'wallet_short:%'), 1::bigint);
select test.eq('wallet covers: not short', (public.server_payout_wallet_check(array[(select id from apo_l2)], 100000000)->>'short')::boolean, false);
-- REQ-1225 (7306): a short wallet sends what fits, staff first; the rest waits
select test.eq('wallet short: sends nothing that does not fit', public.server_payout_wallet_check(array[(select id from apo_l2)], 100)->'send', '[]'::jsonb);
select test.eq('wallet short: the staff payout that fits goes, the owner payout waits',
  public.server_payout_wallet_check(array[test.id('apo_p2'), (select id from apo_l2)], (select amount_cents from payouts where id = (select id from apo_l2))) -> 'send',
  jsonb_build_array((select id from apo_l2)));
select test.eq('the wallet check is the server''s only', has_function_privilege('authenticated', 'public.server_payout_wallet_check(uuid[], bigint)', 'execute'), false);
select app.payout_todos_settle();
select test.ok('7443: the wallet To do is open exactly while an approved payout with a bank account waits',
  ((select count(*) from tasks where dedupe_key like 'wallet_short:%' and status not in ('done', 'cancelled')) > 0)
  = exists (select 1 from payouts p where p.status = 'approved' and p.call_approved_at is not null and p.scheduled_for <= app.today() and app.payout_bank(p) is not null));
select test.eq('7443: the To do rule is the server''s only', has_function_privilege('authenticated', 'app.payout_todos_settle()', 'execute'), false);
-- 7597 (REQ-1127): the To dos that asked a person to approve a statement or check an owner's bank close once the step is over
begin;
insert into job_runs (id, job_name, run_key, status) values (test.id('apo_job'), 'statements-draft', '2031-01', 'succeeded');
insert into owner_payout_accounts (id, owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, created_at)
values (test.id('apo_old_bank'), test.id('owner:apo_owner'), 'bank_transfer', 'Apo Owner', '004', '12345', 'v1.old.old', '1111', false, now() - interval '9 days'),
       (test.id('apo_new_bank'), test.id('owner:apo_owner'), 'bank_transfer', 'Apo Owner', '004', '12345', 'v1.new.new', '2222', false, now() + interval '1 day');
insert into owner_statements (id, owner_id, statement_month, payout_date, status, payout_cents) values (test.id('apo_dr'), test.id('owner:apo_owner'), date '2031-03-01', date '2031-04-10', 'draft', 100);
insert into tasks (queue, task_type, title, related_table, related_id, dedupe_key) values
  ('admin', 'approve_owner_statements', 'apo1', 'job_runs', test.id('apo_job'), null),
  ('admin', 'statements_still_draft', 'apo2', null, null, 'statements_still_draft:2031-01'),
  ('admin', 'statements_still_draft', 'apo3', null, null, 'statements_still_draft:2031-03'),
  ('finance', 'owner_statement_problem', 'apo4', 'owner_statements', test.id('apo_st'), null),
  ('finance', 'owner_statement_problem', 'apo5', 'owner_statements', test.id('apo_dr'), null),
  ('admin', 'verify_payout_account', 'apo6', 'owner_payout_accounts', test.id('apo_old_bank'), null),
  ('admin', 'verify_payout_account', 'apo7', 'owner_payout_accounts', test.id('apo_new_bank'), null);
create temp table apo_before as select md5(string_agg(p::text, ',' order by p.id)) h from payouts p;
select app.payout_todos_settle();
select string_agg(title, ',' order by title) as apo_left from tasks where title ~ '^apo[1-7]$' and status not in ('done', 'cancelled') \gset
select (select h from apo_before) = (select md5(string_agg(p::text, ',' order by p.id)) from payouts p) as apo_same \gset
rollback;
select test.eq('7597: over: the approved month, the held statement that was approved, the replaced bank details; still open: a month and a statement in draft, details newer than those in use',
  :'apo_left', 'apo3,apo5,apo7');
select test.eq('7597: ...and no payout changed', :'apo_same', 't');

-- 7021 (REQ-473): the partner changes their contact name and mobile at once; a new email waits for its link
select public.server_partner_contact_save(test.id('apo_partner'), '{"contact_name": "Sam Apo-Lee", "phone": "+639171234567", "email": "apo.new@example.test"}'::jsonb);
select test.eq('contact: the name and any country''s mobile change at once, the email waits',
  (select contact_name || '/' || phone || '/' || email || '/' || pending_email from referral_partners where id = test.id('apo_partner')),
  'Sam Apo-Lee/+639171234567/apo.partner@example.test/apo.new@example.test');
select test.eq('contact: one confirmation email goes to the new address',
  (select count(*) from notification_outbox where code = 'partner_email_confirm' and entity_id = test.id('apo_partner') and to_address = 'apo.new@example.test'), 1::bigint);
select test.throws('contact: a phone without its country code is refused',
  format($$select public.server_partner_contact_save(%L, '{"contact_name": "Sam", "phone": "6475550123"}')$$, test.id('apo_partner')), 'country code');
select test.ok('contact: a wrong token changes nothing', public.server_partner_email_confirm(gen_random_uuid()) is null);
select test.eq('contact: the link answers with the partner',
  public.server_partner_email_confirm((select pending_email_token from referral_partners where id = test.id('apo_partner'))) ->> 'partner', test.id('apo_partner')::text);
select test.eq('contact: the new email is the partner''s and nothing waits',
  (select email || '/' || coalesce(pending_email, '-') || '/' || coalesce(pending_email_token::text, '-') from referral_partners where id = test.id('apo_partner')), 'apo.new@example.test/-/-');
select test.ok('contact: the server only', not has_function_privilege('anon', 'public.server_partner_contact_save(uuid,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_partner_email_confirm(uuid)', 'execute'));
-- 8. field staff expense cards (migration 6760, REQ-1129): frozen unless clocked in on a job or an Admin switches it on; a purchase
-- becomes a vendor invoice in review and a Finance To do; only an Admin manages them; the server-only functions stay server-only.
select test.mk_user('apo_field', 'field');
select test.mk_owner('apo_cowner');
select test.mk_vehicle('apo_cv', 'apo_cowner');
insert into staff_cards (id, user_id, state, card_id, last4, is_on) values (test.id('apo_card'), test.id('apo_field'), 'issued', 'card_apo_1', '4242', false);
select test.eq('field cards are off until the switch is on', (app.staff_card_want(test.id('apo_field'), null, null) ->> 'why'), 'switch_off');
select test.lives('an Admin turns field cards on', $$select test.apo_do('staff_cards_settings', '{"on": true, "limit_cents": 15000}')$$);
select test.eq('...no job, no shift: frozen', (app.staff_card_want(test.id('apo_field'), null, null) ->> 'on'), 'false');
insert into field_shifts (staff_id, started_at) values (test.id('apo_field'), now() - interval '1 hour');
insert into field_jobs (id, kind, vehicle_id, assigned_to, scheduled_at, status) values (test.id('apo_fj'), 'handover', test.id('vehicle:apo_cv'), test.id('apo_field'), now() + interval '1 hour', 'scheduled');
select test.eq('clocked in with a job within 6 hours: on, with the limit', (app.staff_card_want(test.id('apo_field'), null, null) ->> 'why') || '/' || (app.staff_card_want(test.id('apo_field'), null, null) ->> 'limit_cents'), 'job/15000');
update field_shifts set ended_at = now() where staff_id = test.id('apo_field') and ended_at is null;
select test.eq('clocked out: frozen again', (app.staff_card_want(test.id('apo_field'), null, null) ->> 'on'), 'false');
update staff_cards set txns_checked_at = now() where id = test.id('apo_card');
select test.eq('nothing to change and purchases read lately: the job is not due', (app.server_jobs_due() -> 'staff_cards')::text, 'false');
select test.lives('an Admin switches the card on for an hour', format($s$select test.apo_do('staff_card_do', jsonb_build_object('act', 'on', 'id', %L, 'minutes', 60))$s$, test.id('apo_card')));
select test.eq('...on by hand', (app.staff_card_want(test.id('apo_field'), (select manual_until from staff_cards where id = test.id('apo_card')), null) ->> 'why'), 'manual');
select test.eq('...the job is due', (app.server_jobs_due() -> 'staff_cards')::text, 'true');
select test.throws('a field staff member cannot switch cards', format($s$select public.door(%L, 'aal2', 'ops_do', 'staff_card_do', jsonb_build_object('act', 'on', 'id', %L))$s$, test.id('apo_field'), test.id('apo_card')), '%Only an Admin%');
select test.lives('a purchase on the card', $$select public.server_staff_card_txn('{"card_id": "card_apo_1", "txn_id": "tx_apo_1", "status": "APPROVED", "amount_cents": 4321, "currency": "CAD", "merchant": "Apo Parts", "occurred_at": "2031-01-05T15:00:00Z", "counts": true}')$$);
select test.eq('...a vendor invoice in review for it', (select v.status || '/' || v.amount_cents from staff_card_txns t join vendor_invoices v on v.id = t.vendor_invoice_id where t.txn_id = 'tx_apo_1'), 'review/4321');
select test.eq('...and a Finance To do for the receipt', (select count(*) from tasks where dedupe_key = 'staff_card_receipt:tx_apo_1' and queue = 'finance'), 1::bigint);
select test.lives('the same purchase again', $$select public.server_staff_card_txn('{"card_id": "card_apo_1", "txn_id": "tx_apo_1", "status": "CLEARED", "amount_cents": 4321, "occurred_at": "2031-01-05T15:00:00Z", "counts": true}')$$);
select test.eq('...is not counted twice', (select count(*) from vendor_invoices where hints ->> 'staff_card_txn' = 'tx_apo_1'), 1::bigint);
select test.lives('a declined purchase', $$select public.server_staff_card_txn('{"card_id": "card_apo_1", "txn_id": "tx_apo_2", "status": "DECLINED", "amount_cents": 900, "occurred_at": "2031-01-05T16:00:00Z", "counts": false}')$$);
select test.eq('...makes no invoice', (select count(*) from vendor_invoices where hints ->> 'staff_card_txn' = 'tx_apo_2'), 0::bigint);
select test.eq('the card functions are the server''s only', has_function_privilege('authenticated', 'public.server_staff_card_txn(jsonb)', 'execute') or has_function_privilege('authenticated', 'public.server_staff_cards_plan()', 'execute'), false);

-- 9. the connector for field staff cards (migration 6761): a read, and a switch that needs a preview and the same arguments
create function test.apo_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
select app.api_key_create(test.id('apo_a1'), test.id('apo_a1'), 'Laptop', array['admin:read', 'admin:write'], test.apo_h('cc_live_apo_full'), 'cc_live_apo_');
create function test.apo_k(p_tool text, a jsonb) returns jsonb language sql as $$ select app.api_call(test.apo_h('cc_live_apo_full'), p_tool, a, 'test') $$;
update program_settings set field_cards_on = true where id is not null;
select test.eq('list_staff_cards shows the card', (test.apo_k('list_staff_cards', '{}') #>> '{result,cards,0,last4}'), '4242');
update staff_cards set manual_until = null where id = test.id('apo_card');
create temp table apo_pv as select test.apo_k('staff_card_switch', jsonb_build_object('person', 'card_apo_person', 'on', true)) as r;
select test.eq('an unknown person is refused', (select r ->> 'ok' from apo_pv), 'false');
truncate apo_pv;
insert into apo_pv select test.apo_k('staff_card_switch', jsonb_build_object('person', (select email from users where id = test.id('apo_field')), 'on', true, 'minutes', 30));
select test.ok('a switch first shows a preview and changes nothing', (select (r #>> '{result,preview}')::boolean from apo_pv) and (select manual_until is null from staff_cards where id = test.id('apo_card')));
select test.eq('confirmed with the preview id: on for a set time', (test.apo_k('staff_card_switch', jsonb_build_object('person', (select email from users where id = test.id('apo_field')), 'on', true, 'minutes', 30, 'confirm', true,
  'preview_id', (select r #>> '{result,preview_id}' from apo_pv))) #>> '{result,done}'), 'true');
select test.ok('...the card now has a manual switch-on', (select manual_until > now() from staff_cards where id = test.id('apo_card')));
select test.eq('a card the Admin did not preview is refused', (test.apo_k('staff_card_switch', jsonb_build_object('person', 'x@example.test', 'on', true, 'confirm', true, 'preview_id', gen_random_uuid())) ->> 'ok'), 'false');

-- 10. a person asks for their own card (migration 6760): only active staff, only when cards are on, one live card
select test.mk_user('apo_f2', 'field');
select test.eq('a person with no card is told they can ask', public.door(test.id('apo_f2'), 'aal2', 'field_read', 'staff_card_mine', '{}') ->> 'can_request', 'true');
select test.lives('they ask for their own card', $$select public.door(test.id('apo_f2'), 'aal2', 'field_do', 'staff_card_self', '{}')$$);
select test.eq('...it opens a requested card for them', (select state from staff_cards where user_id = test.id('apo_f2')), 'requested');
select test.eq('...and they see it is being set up', public.door(test.id('apo_f2'), 'aal2', 'field_read', 'staff_card_mine', '{}') ->> 'state', 'requested');
update staff_cards set state = 'issued' where user_id = test.id('apo_f2');
select test.throws('a person who has a card cannot ask again', $$select public.door(test.id('apo_f2'), 'aal2', 'field_do', 'staff_card_self', '{}')$$, '%already have%');
update program_settings set field_cards_on = false where id is not null;
delete from staff_cards where user_id = test.id('apo_f2');
select test.throws('with cards switched off nobody can ask', $$select public.door(test.id('apo_f2'), 'aal2', 'field_do', 'staff_card_self', '{}')$$, '%not switched on%');

-- 11. REQ-1210 (migration 7390): open field jobs still showing the old company address move to the address on file; jobs under way stay
update program_settings set company_address = '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8' where id = (app.settings()).id;
insert into field_jobs (id, kind, vehicle_id, assigned_to, scheduled_at, status, place, auto_place) values
  (test.id('apo_fj_old1'), 'handover', test.id('vehicle:apo_cv'), test.id('apo_field'), now() + interval '2 hours', 'scheduled', '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2', '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2'),
  (test.id('apo_fj_old2'), 'handover', test.id('vehicle:apo_cv'), test.id('apo_field'), now() + interval '3 hours', 'in_progress', '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2', null),
  (test.id('apo_fj_old3'), 'handover', test.id('vehicle:apo_cv'), test.id('apo_field'), now() + interval '4 hours', 'acknowledged', '55 Airport Rd, Toronto', '55 Airport Rd, Toronto');
update field_jobs j
   set place = (app.settings()).company_address,
       auto_place = case when j.auto_place like '%2967 Dundas St W%' then (app.settings()).company_address else j.auto_place end
 where j.status in ('scheduled', 'acknowledged')
   and j.place like '%2967 Dundas St W%'
   and nullif(btrim((app.settings()).company_address), '') is not null
   and (app.settings()).company_address not like '%2967 Dundas St W%';
select test.eq('an open job at the old address moves to the new one', (select place from field_jobs where id = test.id('apo_fj_old1')), '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');
select test.eq('...and its auto place follows', (select auto_place from field_jobs where id = test.id('apo_fj_old1')), '1571 The Queensway, Unit D, Toronto, ON M8Z 1T8');
select test.eq('a job already under way keeps its place', (select place from field_jobs where id = test.id('apo_fj_old2')), '2967 Dundas St W, Unit 208B, Toronto, ON M6P 1Z2');
select test.eq('a job at another place is left alone', (select place from field_jobs where id = test.id('apo_fj_old3')), '55 Airport Rd, Toronto');
