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

-- 12. REQ-1363 (migration 7581): issue_payout, one payout approved through a key an Admin allows to send payouts. Every refusal
-- one by one, the same preview confirmed twice, two calls at once, the daily limit, and the happy path up to the queue the site sends from.
create temp table apo_was as select p.api_payout_daily_cap_cents as cap, p.api_calls_per_minute as calls from program_settings p where p.id = (app.settings()).id;
update program_settings set api_calls_per_minute = 600, api_payout_daily_cap_cents = 50000, payouts_airwallex_on = true, payouts_held_at = null where id = (app.settings()).id;
select test.eq('7581: the daily limit is a program setting an Admin saves',
  (select public.door(test.id('apo_a1'), 'aal2', 'admin_save', 'program_settings', '{"key": null, "values": {"api_payout_daily_cap_cents": 50000}}') ->> 'api_payout_daily_cap_cents'), '50000');
update admin_call_decks set call_at = now() where id = (select id from apo_deck);
update owners set is_shareholder = true, payout_invoice_choice_at = now() where id = test.id('owner:apo_owner');   -- a shareholder's payout waits on the bank account only
set session_replication_role = replica;
insert into owner_statements (id, statement_number, owner_id, statement_month, payout_date, status, approved_by, payout_cents)
values (test.id('apo_st3'), 'ST-APO-3', test.id('owner:apo_owner'), date '2031-03-01', date '2031-04-10', 'approved', test.id('apo_a1'), 30000),
       (test.id('apo_st4'), 'ST-APO-4', test.id('owner:apo_owner'), date '2031-04-01', date '2031-05-10', 'approved', test.id('apo_a1'), 30000);
insert into payouts (id, payee_type, owner_id, kind, owner_statement_id, amount_cents, scheduled_for, status, failure_reason, created_at)
values (test.id('apo_i0'), 'owner', test.id('owner:apo_owner'), 'owner_statement', test.id('apo_st3'), 30000, app.today(), 'failed', 'Airwallex refused it: test', now() - interval '1 day'),
       (test.id('apo_i3'), 'owner', test.id('owner:apo_owner'), 'owner_statement', test.id('apo_st3'), 30000, app.today(), 'pending_approval', null, now()),
       (test.id('apo_i4'), 'owner', test.id('owner:apo_owner'), 'owner_statement', test.id('apo_st4'), 30000, app.today(), 'pending_approval', null, now());
insert into payout_sources (payout_id, source, source_id, amount_cents, released_at)
values (test.id('apo_i0'), 'owner_statement', test.id('apo_st3'), 30000, now()), (test.id('apo_i3'), 'owner_statement', test.id('apo_st3'), 30000, null), (test.id('apo_i4'), 'owner_statement', test.id('apo_st4'), 30000, null);
insert into field_pay_runs (id, period_start, period_end, status, approved_by, approved_at)
values (test.id('apo_run5'), date '2031-05-01', date '2031-05-31', 'approved', test.id('apo_a1'), now()), (test.id('apo_run6'), date '2031-05-15', date '2031-06-14', 'approved', test.id('apo_a1'), now());
insert into field_pay_lines (id, run_id, staff_id, rate_cents, gross_cents, wage_cents, net_cents, statement_number)
values (test.id('apo_line5'), test.id('apo_run5'), test.id('apo_staff'), 2000, 10000, 10000, 10000, 'PS-APO-5'), (test.id('apo_line6'), test.id('apo_run6'), test.id('apo_staff'), 2000, 9000, 9000, 9000, 'PS-APO-6');
insert into payouts (id, payee_type, staff_user_id, kind, field_pay_line_id, amount_cents, scheduled_for, status)
values (test.id('apo_i5'), 'field_staff', test.id('apo_staff'), 'staff_pay', test.id('apo_line5'), 10000, app.today(), 'pending_approval');
insert into payout_sources (payout_id, source, source_id, amount_cents) values (test.id('apo_i5'), 'field_pay_line', test.id('apo_line5'), 10000);
set session_replication_role = default;
select app.api_key_create(test.id('apo_a1'), test.id('apo_a1'), 'Second', array['admin:read', 'admin:write'], test.apo_h('cc_live_apo_two'), 'cc_live_apo2');
select app.api_key_create(test.id('apo_a1'), test.id('apo_a1'), 'Reads', array['admin:read'], test.apo_h('cc_live_apo_read'), 'cc_live_apo3');
create function test.apo_key(p text) returns uuid language sql as $$ select id from api_keys where key_hash = test.apo_h('cc_live_apo_' || p) $$;
create function test.apo_i(p_id text, p_cents bigint, p jsonb default '{}', p_key text default 'full') returns jsonb language sql as $$
  select app.api_call(test.apo_h('cc_live_apo_' || p_key), 'issue_payout', jsonb_build_object('payout_id', test.id(p_id), 'amount_cents', p_cents, 'reason', 'The owner asked for it') || p, 'test') $$;
create function test.apo_state() returns text language sql as $$
  select string_agg(concat_ws('/', status, amount_cents, call_approved_at, awx_request_id, awx_attempts), ',' order by id) || (select count(*) from tasks) || '/' || (select count(*) from notification_outbox)
    from payouts where id in (test.id('apo_i0'), test.id('apo_i3'), test.id('apo_i4'), test.id('apo_i5')) $$;
-- the answer to a call after one change, everything undone: 'accepted' when it is not refused
create function test.apo_if(p_sql text, p_id text default 'apo_i3', p_cents bigint default 30000, p jsonb default '{}') returns text language plpgsql as $$
declare v jsonb;
begin
  begin
    perform set_config('session_replication_role', 'replica', true);
    if p_sql <> '' then execute p_sql; end if;
    perform set_config('session_replication_role', 'origin', true);
    v := test.apo_i(p_id, p_cents, p);
    raise exception 'undo' using errcode = 'RB999';
  exception when sqlstate 'RB999' then null; end;
  return coalesce(v ->> 'error', 'accepted');
end $$;
-- these checks start from the strict setting; the default (any day) has its own lines below
update program_settings set api_payout_window = 'call';
create temp table apo_s as select test.apo_state() s;

-- the permission: off for every key, on only by an Admin with two-step sign-in, never for an agent
select test.ok('7581: a key may not send payouts until an Admin allows it, not even preview one', test.apo_i('apo_i3', 30000) ->> 'error' like 'This key may not send payouts%');
select test.throws('7581: allowing needs two-step sign-in', format($s$select public.server_api_key_payouts(%L, 'aal1', %L, true)$s$, test.id('apo_a1'), test.apo_key('full')), '%two-step%');
select test.throws('7581: and an Admin', format($s$select public.server_api_key_payouts(%L, 'aal2', %L, true)$s$, test.id('apo_staff'), test.apo_key('full')), '%Only an Admin%');
select test.throws('7581: a read-only key cannot have it', format($s$select public.server_api_key_payouts(%L, 'aal2', %L, true)$s$, test.id('apo_a1'), test.apo_key('read')), '%cannot act as the Admin%');
create temp table apo_ar as select role, user_id from agent_roles where role = 'finance';
update agent_roles set user_id = test.id('apo_a1') where role = 'finance';
select test.throws('7581: an agent''s key can never have it', format($s$select public.server_api_key_payouts(%L, 'aal2', %L, true)$s$, test.id('apo_a2'), test.apo_key('full')), '%agent%');
update agent_roles a set user_id = z.user_id from apo_ar z where a.role = z.role;
insert into api_keys (user_id, kind, name, prefix, key_hash, scopes, payouts_allowed_at, payouts_allowed_by)
values (test.id('apo_a1'), 'key', 'Made with it', 'cc_live_apo4', test.apo_h('cc_live_apo_made'), array['admin:write'], now(), test.id('apo_a1'));
select test.eq('7581: no key is made with it', (select payouts_allowed_at is null from api_keys where id = test.apo_key('made')), true);
select test.lives('7581: an Admin allows it', format($s$select public.server_api_key_payouts(%L, 'aal2', %L, true)$s$, test.id('apo_a1'), test.apo_key('full')));
select test.eq('7581: the key list shows it, on that key only', (select string_agg(k ->> 'name', ',') from jsonb_array_elements(app.api_access_view(test.id('apo_a1')) -> 'keys') k where (k ->> 'payouts')::boolean), 'Laptop');
select test.eq('7581: logged', (select after ->> 'can_send_payouts' from audit_log where action = 'api_key_payouts' and entity_id = test.apo_key('full')::text), 'true');
select test.ok('7581: another key of the same person stays refused', test.apo_i('apo_i3', 30000, '{}', 'two') ->> 'error' like 'This key may not send payouts%');
select test.ok('7581: a read-only key is refused by its scope', test.apo_i('apo_i3', 30000, '{}', 'read') ->> 'error' like '%admin:write scope%');

-- each refusal alone: with nothing changed the same call is accepted, so each one below is refused for its own reason
select test.eq('7581: with nothing wrong the preview is accepted', test.apo_if(''), 'accepted');
select test.ok('7581: outside the Admin call window', test.apo_if($$update admin_call_decks set call_at = call_at - interval '30 days' where call_at > now() - interval '1 day'$$) like '%during the Sunday Admin call%');
select test.ok('7581: the run is held', test.apo_if($$update program_settings set payouts_held_at = now()$$) like '%Held: the payout run waits%');
select test.ok('7581: Airwallex payouts are off', test.apo_if($$update program_settings set payouts_airwallex_on = false$$) like '%switched off%');
select test.ok('7581: API access is off', test.apo_if($$update program_settings set api_access_enabled = false$$) like 'API access is turned off%');
select test.ok('7581: the person is no longer an Admin', test.apo_if(format($$delete from user_roles where user_id = %L$$, test.id('apo_a1'))) like 'Only an active Admin%');
select test.ok('7581: the person became an agent', test.apo_if(format($$update agent_roles set user_id = %L where role = 'finance'$$, test.id('apo_a1'))) like 'An agent never%');
select test.ok('7581: the statement is a draft', test.apo_if(format($$update owner_statements set status = 'draft' where id = %L$$, test.id('apo_st3'))) like 'Statement ST-APO-3 is draft%');
select test.ok('7581: the statement was paid by hand', test.apo_if(format($$update owner_statements set status = 'paid' where id = %L$$, test.id('apo_st3'))) like 'Statement ST-APO-3 is paid%');
select test.ok('7581: the statement is carried by a later one', test.apo_if(format($$insert into owner_statement_lines (owner_statement_id, line_type, amount_cents, brought_forward_statement_id) values (%L, 'balance_brought_forward', 30000, %L)$$, test.id('apo_st4'), test.id('apo_st3'))) like '%brought forward%');
select test.ok('7581: no verified bank account', test.apo_if(format($$update owner_payout_accounts set verified_at = null where owner_id = %L$$, test.id('owner:apo_owner'))) like '%bank account%');
select test.ok('7581: an owner with something still to do', test.apo_if(format($$update owners set is_shareholder = false where id = %L$$, test.id('owner:apo_owner'))) like 'Waiting on the owner:%');
select test.eq('7581: a cent off the amount', test.apo_if('', 'apo_i3', 30001), 'The payout is $300.00, not $300.01: nothing was sent');
select test.ok('7581: the statement amount changed after the payout was made', test.apo_if(format($$update owner_statements set payout_cents = 29900 where id = %L$$, test.id('apo_st3'))) like '%statement amount changed%');
select test.ok('7581: the payout is not what it pays for', test.apo_if(format($$update payout_sources set amount_cents = 29900 where payout_id = %L$$, test.id('apo_i3'))) like '%is not what it pays for%');
select test.ok('7581: it says nothing it pays for', test.apo_if(format($$delete from payout_sources where payout_id = %L$$, test.id('apo_i3'))) like '%does not say what it pays for%');
select test.ok('7581: it needs two Admins', test.apo_if(format($$update payouts set requires_both_principals = true where id = %L$$, test.id('apo_i3'))) like '%needs two Admins%');
select test.eq('7581: sent, paid, cancelled and merged are each refused', (select string_agg(test.apo_if(format($$update payouts set status = %L, paid_at = now(), approved_by = %L where id = %L$$, s, test.id('apo_a1'), test.id('apo_i3'))), '|' order by s)
  from unnest(array['cancelled', 'merged', 'paid', 'sent']) s), 'This payout is cancelled and cannot be issued|This payout is merged and cannot be issued|This payout is paid and cannot be issued|This payout is sent and cannot be issued');
select test.ok('7581: already approved', test.apo_if(format($$update payouts set status = 'approved', approved_by = %1$L, call_approved_by = %1$L, call_approved_at = now() where id = %2$L$$, test.id('apo_a1'), test.id('apo_i3'))) like '%already approved%');
select test.ok('7581: a failed payout with a live replacement', test.apo_if('', 'apo_i0') like 'This payout failed and was replaced by payout ' || test.id('apo_i3') || ' (pending_approval)%');
select test.ok('7581: a failed payout with a paid replacement', test.apo_if(format($$update payouts set status = 'paid', paid_at = now(), approved_by = %L where id = %L$$, test.id('apo_a1'), test.id('apo_i3')), 'apo_i0') like '%replaced by payout % (paid)%');
select test.ok('7581: a failed payout with no replacement', test.apo_if(format($$update payouts set status = 'cancelled' where id = %L$$, test.id('apo_i3')), 'apo_i0') like 'This payout failed. The next payout run%');
select test.ok('7581: another payout of the same owner and month was paid (its statement was voided and made again)',
  test.apo_if(format($$update owner_statements set status = 'void', statement_month = date '2031-03-01' where id = %L; update payouts set status = 'paid', paid_at = now(), approved_by = %L where id = %L$$, test.id('apo_st4'), test.id('apo_a1'), test.id('apo_i4'))) like 'Payout % (paid) is for the same thing%');
select test.eq('7581: staff pay is accepted too', test.apo_if('', 'apo_i5', 10000), 'accepted');
select test.ok('7581: staff pay whose parts do not add up', test.apo_if(format($$update field_pay_lines set gross_cents = 10100 where id = %L$$, test.id('apo_line5')), 'apo_i5', 10000) like 'This pay is held%');
select test.ok('7581: a held staff run', test.apo_if(format($$update field_pay_runs set payouts_held_at = now() where id = %L$$, test.id('apo_run5')), 'apo_i5', 10000) like '%Held until an Admin approves%');
select test.ok('7581: the same person paid for an overlapping period', test.apo_if(format($$insert into payouts (payee_type, staff_user_id, kind, field_pay_line_id, amount_cents, scheduled_for, status, approved_by, paid_at)
  values ('field_staff', %L, 'staff_pay', %L, 9000, app.today(), 'paid', %L, now())$$, test.id('apo_staff'), test.id('apo_line6'), test.id('apo_a1')), 'apo_i5', 10000) like 'Payout % (paid) is for the same thing%');
select test.ok('7581: over the daily limit on its own', test.apo_if($$update program_settings set api_payout_daily_cap_cents = 29999$$) like 'Over the daily limit%');
select test.eq('7581: an id that is no payout', test.apo_if('', 'apo_nobody'), 'No payout has this id: take it from list_payouts');
select test.ok('7581: no reason', test.apo_if('', 'apo_i3', 30000, '{"reason": " "}') like 'reason:%');
select test.ok('7581: confirm without a preview', test.apo_if('', 'apo_i3', 30000, '{"confirm": true}') like 'Preview first%');
select test.eq('7581: no refusal changed, approved or told anybody anything', test.apo_state(), (select s from apo_s));

-- one statement is paid once, also through a "brought forward" line: asked by the key, by Approve on the site, by the send step and
-- when a statement is approved. Each runs after one change, everything undone.
create function test.apo_try(p_sql text, p_call text) returns text language plpgsql as $$
declare v text;
begin
  begin
    perform set_config('session_replication_role', 'replica', true);
    if p_sql <> '' then execute p_sql; end if;
    perform set_config('session_replication_role', 'origin', true);
    begin
      execute p_call into v;
    exception when others then v := sqlerrm; end;
    raise exception 'undo' using errcode = 'RB999';
  exception when sqlstate 'RB999' then null; end;
  return v;
end $$;
-- ST-APO-4 brings ST-APO-3 forward; the status of statement 4 and of statement 3's payout (claimed: approved, Airwallex may have it)
create function test.apo_carry(p_st4 text, p_i3 text) returns text language sql as $$
  select format($s$insert into owner_statement_lines (owner_statement_id, line_type, amount_cents, brought_forward_statement_id) values (%1$L, 'balance_brought_forward', 30000, %2$L);
    update owner_statements set status = %3$L where id = %1$L;
    update payouts set status = %4$L, approved_by = %5$L, paid_at = case when %4$L = 'paid' then now() end, awx_request_id = %6$L where id = %7$L;$s$,
    test.id('apo_st4'), test.id('apo_st3'), p_st4, case p_i3 when 'claimed' then 'approved' else p_i3 end, test.id('apo_a1'), case p_i3 when 'claimed' then 'apo_req3' end, test.id('apo_i3')) $$;
create function test.apo_ready(p_id text) returns text language sql as $$
  select format($s$update payouts set status = 'approved', approved_by = %1$L, call_approved_by = %1$L, call_approved_at = now() where id = %2$L;$s$, test.id('apo_a1'), test.id(p_id)) $$;
create function test.apo_site(p_id text) returns text language sql as $$ select format($s$select test.apo_do('payout_approve', jsonb_build_object('id', %L)) ->> 'status'$s$, test.id(p_id)) $$;
create function test.apo_claim(p_id text) returns text language sql as $$ select format($s$select coalesce(c ->> 'reason', '') || case when (c ->> 'ok')::boolean then ': claimed' else '' end from public.server_payout_claim(%L) c$s$, test.id(p_id)) $$;
create temp view apo_paths as select i.id, x.path, x.pre, x.call from (values ('apo_i3'), ('apo_i4')) i(id) cross join lateral (values
  ('key', '', format($s$select coalesce(test.apo_i(%L, 30000) ->> 'error', 'accepted')$s$, i.id)), ('site', '', test.apo_site(i.id)), ('send', test.apo_ready(i.id), test.apo_claim(i.id))) x(path, pre, call);
select test.eq('7581: with nothing carried the key, the site and the send step each take it', (select string_agg(test.apo_try(pre, call), '|' order by path) from apo_paths where id = 'apo_i4'), 'accepted|professional_business_services: claimed|approved');
select test.eq('7581: ' || v.i3 || ': the later statement that carries it is refused by ' || path,
    (select r like '%Statement ST-APO-4 brings forward ST-APO-3, ' || v.says from test.apo_try(test.apo_carry('approved', v.i3) || pre, call) r), true)
  from apo_paths, (values ('pending_approval', 'which has a payout of its own waiting. Cancel that payout%'), ('approved', 'which has a payout of its own waiting. Cancel that payout%'),
    ('claimed', 'which is already paid or on its way to the bank. Press Reissue on ST-APO-4%'), ('sent', 'which is already paid or on its way to the bank. Press Reissue on ST-APO-4%'),
    ('paid', 'which is already paid or on its way to the bank. Press Reissue on ST-APO-4%')) v(i3, says) where id = 'apo_i4';
select test.eq('7581: the earlier one is refused by ' || path || ' while a later ' || v.st4 || ' statement carries it',
    (select r like '%Statement ST-APO-3 is brought forward to statement ST-APO-4 and is paid there, not on its own. ' || v.says from test.apo_try(test.apo_carry(v.st4, 'pending_approval') || pre, call) r), true)
  from apo_paths, (values ('draft', 'Approve ST-APO-4 instead.%'), ('approved', 'Cancel this payout%'), ('paid', 'Cancel this payout%')) v(st4, says) where id = 'apo_i3';
select test.eq('7581: a void statement carries nothing: ' || path, test.apo_try(test.apo_carry('void', 'pending_approval') || pre, call) in ('accepted', 'approved', 'professional_business_services: claimed'), true) from apo_paths where id = 'apo_i3';
select test.eq('7581: carried after its payout ' || v.i3 || ', the later one is paid: ' || path, test.apo_try(test.apo_carry('approved', v.i3) || pre, call) in ('accepted', 'approved', 'professional_business_services: claimed'), true)
  from apo_paths, (values ('failed'), ('cancelled'), ('merged')) v(i3) where id = 'apo_i4';
select test.eq('7581: a claimed payout is asked for again, a later draft or not: its transfer may exist', test.apo_try(test.apo_carry('draft', 'pending_approval') || test.apo_ready('apo_i3') || format($$update payouts set awx_request_id = 'apo_req3', awx_attempts = 1 where id = %L;$$, test.id('apo_i3')), test.apo_claim('apo_i3')), 'professional_business_services: claimed');
create function test.apo_app4() returns text language plpgsql as $$
declare v uuid := app.approve_owner_statement(test.id('apo_st4'), test.id('apo_a1'));
begin return (v is not null)::text || '/' || (select status from payouts where id = test.id('apo_i3')); end $$;
create function test.apo_no4() returns text language sql as $$ select format($s$delete from payouts where id = %L;$s$, test.id('apo_i4')) $$;
select test.ok('7581: a draft that brings forward a payout ' || v.i3 || ' is not approved', test.apo_try(test.apo_no4() || test.apo_carry('draft', v.i3), 'select test.apo_app4()')
    = 'Statement ST-APO-4 brings forward ST-APO-3, which is already paid or on its way to the bank. Press Rebuild on ST-APO-4: that line goes away. Then approve it.')
  from (values ('claimed'), ('sent'), ('paid')) v(i3);
select test.eq('7581: a draft that brings forward an unpaid payout is approved and takes it over: ' || v.i3, test.apo_try(test.apo_no4() || test.apo_carry('draft', v.i3), 'select test.apo_app4()'), 'true/' || v.after)
  from (values ('pending_approval', 'merged'), ('approved', 'merged'), ('failed', 'merged')) v(i3, after);
-- what the refusal says to do works: Rebuild drops the line once the payout left, also on a held draft, and keeps it while it is unpaid
create function test.apo_build() returns text language plpgsql as $$
declare b uuid := app.build_owner_statement(test.id('owner:apo_owner'), date '2031-04-01', test.id('apo_a1'));
begin return (select count(*) from owner_statement_lines where owner_statement_id = b and brought_forward_statement_id = test.id('apo_st3')) || '/' || (select held_at is not null from owner_statements where id = b); end $$;
select test.eq('7581: Rebuild, the earlier payout ' || v.i3 || case when v.held then ', held' else '' end, test.apo_try(test.apo_no4() || test.apo_carry('draft', v.i3) || case when v.held then format($$update owner_statements set held_at = now() where id = %L;$$, test.id('apo_st4')) else '' end, 'select test.apo_build()'), v.lines || '/' || v.held)
  from (values ('claimed', false, 0), ('paid', false, 0), ('paid', true, 0), ('claimed', true, 0), ('approved', false, 1), ('approved', true, 1)) v(i3, held, lines);
select test.ok('7581: a statement paid on a later one is not made again beside it', test.apo_try(test.apo_carry('approved', 'cancelled'), format($$select app.reissue_owner_statement(%L, %L, 'test')::text$$, test.id('apo_st3'), test.id('apo_a1'))) like 'Statement ST-APO-3 was brought forward to statement ST-APO-4 and is paid there: reissue that one%');

-- the payee is the one the statement, the pay line or the commission names
select test.mk_owner('apo_other');
select test.ok('7581: a payout to another ' || v.what || ' than its source names is refused: ' || x.path, test.apo_try(v.change || x.pre, x.call) like '%payee%not the one its statement, pay line or commission names%')
  from (values ('owner', 'apo_i3', 30000, format($$update owner_statements set owner_id = %L where id = %L;$$, test.id('owner:apo_other'), test.id('apo_st3'))),
               ('person', 'apo_i5', 10000, format($$update field_pay_lines set staff_id = %L where id = %L;$$, test.id('apo_a2'), test.id('apo_line5'))),
               ('statement', 'apo_i3', 30000, format($$update payout_sources set source_id = gen_random_uuid() where payout_id = %L; update payout_sources set source_id = %L where payout_id = %L;$$, test.id('apo_i4'), test.id('apo_st4'), test.id('apo_i3')))) v(what, id, cents, change)
  cross join lateral (values ('key', '', format($s$select test.apo_i(%L, %s) ->> 'error'$s$, v.id, v.cents)), ('site', '', test.apo_site(v.id)), ('send', test.apo_ready(v.id), test.apo_claim(v.id))) x(path, pre, call);
select test.eq('7581: a commission of another partner', (select app.payout_payee_differs(jsonb_populate_record(p, jsonb_build_object('referral_partner_id', gen_random_uuid()))) || '/' || app.payout_payee_differs(p) from payouts p join payout_sources z on z.payout_id = p.id and z.source = 'partner_earning' and z.released_at is null limit 1), 'true/false');
select test.ok('7581: paid, then sent back by the bank', test.apo_if(format($$update payouts set failure_reason = 'Returned after it was paid: Airwallex failed' where id = %L$$, test.id('apo_i0')), 'apo_i0') like 'This payout was paid and the bank sent it back. No run makes a new one%');
select test.eq('7581: staff pay goes to the account as entered; the preview says if it was verified', test.apo_i('apo_i5', 10000) #>> '{result,payout,bank_verified}' || '/' ||
  test.apo_try(format($$update staff_payout_accounts set verified_at = null where user_id = %L;$$, test.id('apo_staff')), $$select r #>> '{result,payout,bank_verified}' || '/' || (r #>> '{result,will_do}' like '%pay details not verified yet%') from test.apo_i('apo_i5', 10000) r$$), 'true/false/true');

-- the two settings: two-step sign-in, a ceiling, never the connector; any day lifts the call window only
create function test.apo_set(p_aal text, p jsonb) returns text language sql as $$ select format($s$select public.door(%L, %L, 'admin_save', 'program_settings', jsonb_build_object('key', null, 'values', %L::jsonb)) ->> %L$s$, test.id('apo_a1'), p_aal, p, (select min(k) from jsonb_object_keys(p) k)) $$;
select test.ok('7581: ' || v.p || ' without two-step sign-in', test.apo_try('', test.apo_set(v.aal, v.p::jsonb)) like 'Sign in with two-step sign-in first%')
  from (values ('aal1', '{"api_payout_daily_cap_cents": 60000}'), ('', '{"api_payout_daily_cap_cents": 60000}'), ('aal1', '{"api_payout_window": "any_day"}')) v(aal, p);
select test.eq('7581: another setting needs none', test.apo_try('', test.apo_set('aal1', '{"api_calls_per_minute": 599}')), '599');
select test.eq('7581: a dated row of a later day is asked too', test.apo_try('', format($$select public.door(%L, 'aal1', 'admin_save', 'program_settings', jsonb_build_object('key', null, 'effective_from', app.today() + 3, 'values', '{"api_payout_window": "any_day"}'::jsonb))::text$$, test.id('apo_a1'))) like 'Sign in with two-step%', true);
select test.ok('7581: more than $50,000 a day', test.apo_try('', test.apo_set('aal2', '{"api_payout_daily_cap_cents": 5000001}')) like '%api_payout_daily_cap_cents_check%');
select test.eq('7581: the window with two-step sign-in', test.apo_try('', test.apo_set('aal2', '{"api_payout_window": "call"}')), 'call');
select test.ok('7581: the connector never sets ' || k, test.apo_try('', format($$select app.api_call(%L, 'set_setting', jsonb_build_object('key', %L, 'value', 1), 'test') ->> 'error'$$, test.apo_h('cc_live_apo_full'), k)) like k || ' is a secret or payment setting%') from unnest(array['api_payout_window', 'api_payout_daily_cap_cents']) k;
create function test.apo_nocall(p_window text) returns text language sql as $$ select format($s$update admin_call_decks set call_at = call_at - interval '30 days' where call_at > now() - interval '1 day'; update program_settings set api_payout_window = %L;$s$, p_window) $$;
select test.eq('7581: any day is the default (the owner, Dec 25)', (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'program_settings' and column_name = 'api_payout_window'), '''any_day''::text');
select test.ok('7581: outside the call, only around the Sunday call: refused', test.apo_if(test.apo_nocall('call')) like '%during the Sunday Admin call%');
select test.eq('7581: outside the call, any day: accepted', test.apo_if(test.apo_nocall('any_day')), 'accepted');
select test.ok('7581: any day keeps every other check', test.apo_if(test.apo_nocall('any_day') || $$update program_settings set payouts_held_at = now()$$) like '%Held: the payout run waits%'
  and test.apo_if(test.apo_nocall('any_day') || $$update program_settings set api_payout_daily_cap_cents = 29999$$) like 'Over the daily limit%'
  and test.apo_if(test.apo_nocall('any_day') || test.apo_carry('draft', 'pending_approval')) like '%is brought forward to statement ST-APO-4%');
select test.ok('7581: any day is for keys: Approve on the site still waits for the call, also right after a key issued one',
  test.apo_try(test.apo_nocall('any_day'), format($$select (test.apo_i('apo_i4', 30000) ->> 'error') is null$$)) = 'true'
  and test.apo_try(test.apo_nocall('any_day') || $$select test.apo_i('apo_i4', 30000);$$, test.apo_site('apo_i3')) like '%during the Sunday Admin call%');
select test.eq('7581: the key page says which one is on', app.api_access_view(test.id('apo_a1')) ->> 'payout_window', 'call');
select test.eq('7581: none of it left anything behind', test.apo_state(), (select s from apo_s));

-- preview, then what may change before the confirm
create temp table apo_iv as select test.apo_i('apo_i3', 30000) -> 'result' as v;
select test.eq('7581: the preview names the payee, the amount and the end of the account, and changes nothing',
  (select concat_ws('|', v #>> '{payout,statement_number}', v #>> '{payout,amount_cents}', v #>> '{payout,bank_last4}') from apo_iv) || '|' || (test.apo_state() = (select s from apo_s)), 'ST-APO-3|30000|1234|true');
create function test.apo_ok() returns jsonb language sql as $$ select jsonb_build_object('confirm', true, 'preview_id', (select v ->> 'preview_id' from apo_iv)) $$;
select test.ok('7581: the amount changed after the preview', test.apo_if(format($$update payouts set amount_cents = 31000 where id = %1$L; update payout_sources set amount_cents = 31000 where payout_id = %1$L; update owner_statements set payout_cents = 31000 where id = %2$L$$,
  test.id('apo_i3'), test.id('apo_st3')), 'apo_i3', 30000, test.apo_ok()) = 'The payout is $310.00, not $300.00: nothing was sent');
select test.ok('7581: the bank account changed after the preview', test.apo_if(format($$update owner_payout_accounts set id = gen_random_uuid(), account_last4 = '9999' where owner_id = %L$$, test.id('owner:apo_owner')), 'apo_i3', 30000, test.apo_ok()) like 'The payout changed since the preview%');
select test.ok('7581: the same account changed in place after the preview', test.apo_if(format($$update owner_payout_accounts set transit_no = '54321' where owner_id = %L$$, test.id('owner:apo_owner')), 'apo_i3', 30000, test.apo_ok()) like 'The payout changed since the preview%');
select test.ok('7581: the preview does not show the internals of the account', (select not (v -> 'payout') ?| array['bank_hash', 'bank_account_id'] from apo_iv));
create function test.apo_day() returns text language plpgsql as $$
declare v jsonb := test.apo_i('apo_i3', 30000, test.apo_ok());
begin return concat_ws('/', v #>> '{result,done}', (select concat_ws('/', status, call_deck_id is null, call_approved_at is not null) from payouts where id = test.id('apo_i3')), (select after ->> 'window' from audit_log where action = 'payout_issued_by_key' and entity_id = test.id('apo_i3')::text)); end $$;
select test.eq('7581: on any day the confirm approves it without a call', test.apo_try(test.apo_nocall('any_day'), 'select test.apo_day()'), 'true/approved/t/t/any_day');
select test.ok('7581: another payout than the previewed one', test.apo_if('', 'apo_i4', 30000, test.apo_ok()) like 'The arguments differ from the preview%');
select test.ok('7581: a preview older than ten minutes', test.apo_if($$update api_previews set created_at = now() - interval '11 minutes' where tool = 'issue_payout'$$, 'apo_i3', 30000, test.apo_ok()) like '%more than 10 minutes old%');
select test.ok('7581: the permission was taken back after the preview', test.apo_if(format($$update api_keys set payouts_allowed_at = null, payouts_allowed_by = null where id = %L$$, test.apo_key('full')), 'apo_i3', 30000, test.apo_ok()) like 'This key may not send payouts%');

-- two previews of one payout confirmed at the same moment (two connections, where dblink is installed): one is done
create function pg_temp.apo_race(p_first text, p_second text) returns text language plpgsql as $$
declare
  c text := format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user);
  a text; b text;
begin
  begin
    create extension if not exists dblink with schema test;
    perform test.dblink_connect('apo1', c); perform test.dblink_connect('apo2', c);
  exception when others then return 'skipped';
  end;
  perform test.dblink_exec('apo1', 'begin');
  select x into a from test.dblink('apo1', p_first) as t(x text);
  perform test.dblink_send_query('apo2', p_second);
  perform pg_sleep(0.3);
  perform test.dblink_exec('apo1', 'commit');
  select x into b from test.dblink_get_result('apo2') as t(x text);
  perform test.dblink_disconnect('apo1'); perform test.dblink_disconnect('apo2');
  return a || ' | ' || b;
end $$;
create temp table apo_iw as select test.apo_i('apo_i3', 30000) #>> '{result,preview_id}' as id;
create function test.apo_sql(p_preview text) returns text language sql as $$
  select format($s$select coalesce(r #>> '{result,done}', r ->> 'error') from app.api_call(%L, 'issue_payout', %L, 'test') r$s$, test.apo_h('cc_live_apo_full'),
    jsonb_build_object('payout_id', test.id('apo_i3'), 'amount_cents', 30000, 'reason', 'The owner asked for it', 'confirm', true, 'preview_id', p_preview)) $$;
create temp table apo_two as select pg_temp.apo_race(test.apo_sql(test.apo_ok() ->> 'preview_id'), test.apo_sql((select id from apo_iw))) r;
select test.apo_i('apo_i3', 30000, test.apo_ok()) from apo_two where r = 'skipped';
select test.ok('7581: two confirms at once, one is done (or dblink is not installed)', (select r = 'skipped' or r = 'true | This payout is already approved: it is sent by itself' from apo_two), (select r from apo_two));
drop extension if exists dblink;
select test.eq('7581: approved as the person whose key it is, not claimed and not sent', (select concat_ws('|', status, call_approved_by = test.id('apo_a1'), call_deck_id = (select id from apo_deck), awx_request_id is null, awx_attempts) from payouts where id = test.id('apo_i3')), 'approved|t|t|t|0');
select test.ok('7581: it waits in the queue the site sends from', (public.server_payouts_due() -> 'send') ? test.id('apo_i3')::text);
select test.eq('7581: one approval, one log line with the key, the person, before and after',
  (select count(*) from audit_log where action = 'payout_approved_in_call' and entity_id = test.id('apo_i3')::text) || '|' ||
  (select string_agg(concat_ws('|', actor_user_id = test.id('apo_a1'), before ->> 'status', after ->> 'status', after ->> 'key', after ->> 'reason'), ';') from audit_log where action = 'payout_issued_by_key' and entity_id = test.id('apo_i3')::text) || '|' ||
  (select string_agg(concat_ws('|', key_id = test.apo_key('full'), before ->> 'status', after ->> 'status'), ';') from api_calls where tool = 'issue_payout' and ok and target = test.id('apo_i3')::text),
  '1|t|pending_approval|approved|Laptop|The owner asked for it|t|pending_approval|approved');
select test.eq('7581: the same preview does nothing twice', test.apo_i('apo_i3', 30000, test.apo_ok()) ->> 'error', 'This preview was already used: preview again');
select test.ok('7581: nor does a new one', test.apo_i('apo_i3', 30000) ->> 'error' like '%already approved%');
select test.ok('7581: the day''s total counts: a second 300 is over 500', test.apo_i('apo_i4', 30000) ->> 'error' like 'Over the daily limit: $500.00 a day for all keys of one person, $300.00 issued today.%');
select public.server_api_key_payouts(test.id('apo_a1'), 'aal2', test.apo_key('two'), true);
select test.ok('7581: another key of the same person shares the day''s total', test.apo_i('apo_i4', 30000, '{}', 'two') ->> 'error' like 'Over the daily limit: $500.00%$300.00 issued today.%');
select test.eq('7581: list_payouts says what replaced the failed one', (select r #>> '{replaced_by,payout_id}' || '|' || (r #>> '{replaced_by,status}') from app.api_row('list_payouts', test.id('apo_i0')) r), test.id('apo_i3') || '|approved');
select test.ok('7581: and nothing on one that did not fail', not (app.api_row('list_payouts', test.id('apo_i3')) ? 'replaced_by'));
update agent_roles set user_id = test.id('apo_a1') where role = 'finance';
select test.ok('7581: the guard refuses an agent''s key, preview too', app.agent_guard(test.apo_h('cc_live_apo_full'), 'issue_payout', false) like 'This tool is not allowed for an agent%');
update agent_roles a set user_id = z.user_id from apo_ar z where a.role = z.role;
select app.api_key_revoke(test.id('apo_a1'), test.apo_key('full'));
select test.eq('7581: revoked with the key', (select payouts_allowed_at is null and payouts_allowed_by is null from api_keys where id = test.apo_key('full')), true);
select test.ok('7581: the server only', not has_function_privilege('authenticated', 'public.server_api_key_payouts(uuid,text,uuid,boolean)', 'execute') and not has_function_privilege('anon', 'app.payout_issue(uuid,uuid,bigint,text,jsonb,boolean)', 'execute'));
set session_replication_role = replica;
update payouts set status = 'cancelled' where id in (test.id('apo_i0'), test.id('apo_i3'), test.id('apo_i4'), test.id('apo_i5'));
update payout_sources set released_at = now() where released_at is null and payout_id in (test.id('apo_i3'), test.id('apo_i4'), test.id('apo_i5'));
update owner_statements set status = 'void' where id in (test.id('apo_st3'), test.id('apo_st4'));
update field_pay_runs set status = 'void', void_reason = 'apo' where id in (test.id('apo_run5'), test.id('apo_run6'));
update program_settings p set api_payout_daily_cap_cents = w.cap, api_calls_per_minute = w.calls, api_payout_window = 'any_day' from apo_was w;
set session_replication_role = default;
