-- 99: referral credits (migration 5250, REQ-153). The $100 for referring an owner and the lead generator's $100 are only
-- for referrals and leads from Program settings owner_reward_refer_from (2026-11-28) on. Owner refers owner: earned once
-- the referred owner has been with us 180 days (6 months) with a car still listed and the owner still active. Lead
-- generator: earned when the owner's first insurance invoice is collected and 7 days have passed since signing. Fixtures
-- start with "rfr"; example.test.
select test.suite('99 r50 hotfix 2 referral credits (5250)');

select test.eq('settings: 180 days (6 months), the cutoff Nov 28, 2026, a 7 day wait',
  (select s.owner_reward_refer_live_days || '/' || s.owner_reward_refer_from || '/' || s.lead_gen_wait_days || '/' || app.owner_refer_live_words(s.owner_reward_refer_live_days) from (select (app.settings()).*) s),
  '180/2026-11-28/7/6 months');

-- ================================================================ 1. owner refers owner
select test.mk_user('rfr_admin', 'admin');
select test.mk_owner('rfr_olga', 'RFROLGA1');
select test.mk_owner('rfr_newa', 'RFRNEWA1');
select test.mk_owner('rfr_oldb', 'RFROLDB1');
select test.mk_owner('rfr_gone', 'RFRGONE1');
update owners set first_name = initcap(split_part(legal_name, ' ', 2)) where id in (test.id('owner:rfr_newa'), test.id('owner:rfr_oldb'));
select test.mk_vehicle('rfr_olga_car', 'rfr_olga');
select test.mk_vehicle('rfr_newa_car', 'rfr_newa');
select test.mk_vehicle('rfr_oldb_car', 'rfr_oldb');
select test.mk_vehicle('rfr_gone_car', 'rfr_gone');
insert into owner_referral_links (referrer_owner_id, referred_owner_id, created_at) values
  (test.id('owner:rfr_olga'), test.id('owner:rfr_newa'), now()),
  (test.id('owner:rfr_olga'), test.id('owner:rfr_oldb'), timestamptz '2026-11-20 12:00-05'),
  (test.id('owner:rfr_olga'), test.id('owner:rfr_gone'), now());
insert into vehicle_listings (vehicle_id, slug, status, first_published_at, published_at)
select test.id('vehicle:' || x), replace(x, '_', '-'), 'published', now() - interval '31 days', now() - interval '31 days'
  from unnest(array['rfr_newa_car', 'rfr_oldb_car', 'rfr_gone_car']) x
on conflict (vehicle_id) do update set status = 'published', first_published_at = excluded.first_published_at;
select app.owner_reward_sync(test.id('owner:rfr_olga'));
select test.eq('refer: live 31 days earns nothing now (6 months)',
  (select count(*)::int from owner_reward_ledger where owner_id = test.id('owner:rfr_olga') and kind = 'refer_owner'), 0);
update vehicle_listings set first_published_at = now() - interval '181 days' where vehicle_id in (test.id('vehicle:rfr_newa_car'), test.id('vehicle:rfr_oldb_car'), test.id('vehicle:rfr_gone_car'));
update owners set status = 'exited' where id = test.id('owner:rfr_gone');
select app.owner_reward_sync(test.id('owner:rfr_olga'));
select app.owner_reward_sync(test.id('owner:rfr_olga'));
select test.eq('refer: 181 days active: $100 once, only for the owner referred from Nov 28 (not the earlier referral, not the owner who left)',
  (select count(*)::int || '/' || max(g.ref_key) || '/' || max(g.amount_cents) || '/' || max(c.kind) from owner_reward_ledger g join owner_credits c on c.id = g.owner_credit_id
    where g.owner_id = test.id('owner:rfr_olga') and g.kind = 'refer_owner'),
  '1/' || test.id('owner:rfr_newa') || '/10000/reward_credit');
select test.ok('refer: the owner is told in months', exists (select 1 from app_events where code = 'owner_reward_update' and entity_id = test.id('owner:rfr_olga')
  and payload ->> 'reward_text' like '%has been with CarmaCars 6 months with a car live%'));
-- a car that is no longer listed does not earn it
select test.mk_owner('rfr_unl', 'RFRUNL01');
select test.mk_vehicle('rfr_unl_car', 'rfr_unl');
insert into owner_referral_links (referrer_owner_id, referred_owner_id) values (test.id('owner:rfr_olga'), test.id('owner:rfr_unl'));
insert into vehicle_listings (vehicle_id, slug, status, first_published_at, published_at)
values (test.id('vehicle:rfr_unl_car'), 'rfr-unl-car', 'unpublished', now() - interval '200 days', now() - interval '200 days')
on conflict (vehicle_id) do update set status = 'unpublished', first_published_at = excluded.first_published_at;
select app.owner_reward_sync(test.id('owner:rfr_olga'));
select test.ok('refer: a car no longer listed earns nothing',
  not exists (select 1 from owner_reward_ledger where owner_id = test.id('owner:rfr_olga') and kind = 'refer_owner' and ref_key = test.id('owner:rfr_unl')::text));
create temp table rfr_state as select public.owner_portal_rewards(test.id('rfr_olga')) r;
select test.eq('refer: the Rewards tab says 6 months and the cutoff', (select (r #>> '{refer_owner,live_words}') || '/' || (r #>> '{refer_owner,from}') from rfr_state), '6 months/2026-11-28');
select test.eq('refer: the earlier referral is marked as not counting, the new one as counting',
  (select string_agg((x ->> 'name') || '=' || (x ->> 'counts'), ',' order by x ->> 'name') from rfr_state, jsonb_array_elements(r #> '{refer_owner,referred}') x where x ->> 'name' in ('Newa', 'Oldb')),
  'Newa=true,Oldb=false');
select test.ok('refer: the rules say 6 months', (select (r -> 'rules')::text like '%with CarmaCars 6 months with a car live%' from rfr_state));
select test.eq('refer: Admin owner rewards reads 6 months and the cutoff',
  (select (a #>> '{settings,refer_live_words}') || '/' || (a #>> '{settings,refer_from}') || '/' || (a #>> '{settings,refer_live_days}') from (select app.owner_rewards_admin(test.id('rfr_admin'), '{}') a) s),
  '6 months/2026-11-28/180');

-- ================================================================ 2. the lead generator
select test.mk_user('rfr_eric', 'va', 'sales');
select app.door(test.id('rfr_admin'), 'aal2', 'admin_do', 'lead_gen_set', jsonb_build_object('staff', test.id('rfr_eric'), 'on', true));
select app.door(test.id('rfr_eric'), 'aal2', 'va_do', 'owner_lead_add', '{"name": "Rfr Lena Owner", "phone": "416-555-0171", "email": "rfr_lena@example.test", "_va": "sales"}');
select app.door(test.id('rfr_eric'), 'aal2', 'va_do', 'owner_lead_add', '{"name": "Rfr Moe Owner", "phone": "416-555-0172", "email": "rfr_moe@example.test", "_va": "sales"}');
-- a lead he found before the cutoff
insert into leads (id, kind, name, email, phone, source, pipeline_source, pipeline_stage, generated_by, created_at)
values (test.id('lead:rfr_pete'), 'owner_program', 'Rfr Pete Owner', 'rfr_pete@example.test', '416-555-0173', 'lead_gen', 'manual', 'new', test.id('rfr_eric'), timestamptz '2026-11-25 12:00-05');
create function test.rfr_credit(p_email text) returns text language sql stable as $$
  select coalesce(string_agg(c.status || '/' || c.amount_cents, ','), 'none') from lead_gen_credits c join leads l on l.id = c.lead_id where l.email = p_email and c.status <> 'void' $$;
create function test.rfr_invoice(p_label text) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, days_billed, days_in_month, billing_date, status)
  values (test.id('inv:' || p_label), test.id('owner:' || p_label), test.id('vehicle:' || p_label || '_car'), 'monthly', date_trunc('month', current_date)::date, 30, 30, current_date, 'issued');
  insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents)
  values (test.id('inv:' || p_label), 'insurance_fee', 'Insurance Fee', 45000, true, 5850);
  set local session_replication_role = origin;
end $$;

-- the owners sign (test.mk_owner makes a signed enrollment agreement with the lead's email)
select test.mk_owner('rfr_lena');
select test.mk_owner('rfr_moe');
select test.mk_owner('rfr_pete');
select test.eq('lead gen: signed from the cutoff on: the $100 waits (not yet for an Admin)', test.rfr_credit('rfr_lena@example.test'), 'waiting/10000');
select test.eq('lead gen: a lead found before the cutoff earns nothing when the owner signs', test.rfr_credit('rfr_pete@example.test'), 'none');
select test.ok('lead gen: Eric is told when it is due', exists (select 1 from app_events e where e.code like 'staff_alert_%' and e.payload ->> 'rule' = 'lead_gen_closed'
  and e.payload::text like '%first insurance invoice%'));
select test.throws('lead gen: a waiting credit is not approved', format($$select app.door(test.id('rfr_admin'), 'aal2', 'admin_do', 'lead_gen_credit', jsonb_build_object('credit', %L, 'action', 'approve'))$$,
  (select c.id from lead_gen_credits c join leads l on l.id = c.lead_id where l.email = 'rfr_lena@example.test')), '%This credit is waiting%');

-- Lena: the first insurance invoice is paid the day she signed: still waiting for the 7 days
select test.mk_vehicle('rfr_lena_car', 'rfr_lena');
select test.rfr_invoice('rfr_lena');
update owner_invoices set status = 'paid' where id = test.id('inv:rfr_lena');
select test.eq('lead gen: invoice paid, signed today: still waiting (7 days after signing at the earliest)', test.rfr_credit('rfr_lena@example.test'), 'waiting/10000');
update lead_gen_credits set signed_at = now() - interval '8 days' where lead_id = (select id from leads where email = 'rfr_lena@example.test');
select app.job_lead_gen_credits();
select test.eq('lead gen: invoice paid and 8 days since signing: due, waiting for an Admin', test.rfr_credit('rfr_lena@example.test'), 'pending_approval/10000');
select test.ok('lead gen: the Admins are told it is due', exists (select 1 from app_events e where e.code like 'staff_alert_%' and e.payload ->> 'rule' = 'lead_gen_credit_due'));

-- Moe: 8 days since signing, no insurance invoice paid: waiting; the invoice paid moves it on at once
update lead_gen_credits set signed_at = now() - interval '8 days' where lead_id = (select id from leads where email = 'rfr_moe@example.test');
select app.job_lead_gen_credits();
select test.eq('lead gen: 8 days since signing, no insurance invoice paid: still waiting', test.rfr_credit('rfr_moe@example.test'), 'waiting/10000');
select test.mk_vehicle('rfr_moe_car', 'rfr_moe');
select test.rfr_invoice('rfr_moe');
select test.eq('lead gen: an unpaid insurance invoice changes nothing', (select count(*)::int from lead_gen_credits where status = 'waiting' and lead_id = (select id from leads where email = 'rfr_moe@example.test')), 1);
update owner_invoices set status = 'paid' where id = test.id('inv:rfr_moe');
select test.eq('lead gen: the first insurance invoice paid: due at once', test.rfr_credit('rfr_moe@example.test'), 'pending_approval/10000');

select app.door(test.id('rfr_admin'), 'aal2', 'admin_do', 'lead_gen_credit', jsonb_build_object('credit',
  (select c.id from lead_gen_credits c join leads l on l.id = c.lead_id where l.email = 'rfr_lena@example.test'), 'action', 'approve'));
select test.eq('lead gen: an Admin approves a due credit', test.rfr_credit('rfr_lena@example.test'), 'approved/10000');

create temp table rfr_mine as select app.door(test.id('rfr_eric'), 'aal2', 'va_read', 'my_owner_leads', '{"_va": "sales"}') r;
select test.eq('lead gen: My owner leads gives the cutoff and the wait', (select (r ->> 'from') || '/' || (r ->> 'wait_days') from rfr_mine), '2026-11-28/7');
select test.eq('lead gen: each lead says whether it counts',
  (select string_agg((x ->> 'name') || '=' || (x ->> 'counts'), ',' order by x ->> 'name') from rfr_mine, jsonb_array_elements(r -> 'rows') x), 'Rfr Lena Owner=true,Rfr Moe Owner=true,Rfr Pete Owner=false');
select test.eq('lead gen: the totals: $100 approved, $100 waiting for an Admin, none due later',
  (select (r #>> '{totals,earned_cents}') || '/' || (r #>> '{totals,waiting_cents}') || '/' || (r #>> '{totals,due_later_cents}') from rfr_mine), '10000/10000/0');
select test.eq('lead gen: Admin reads the cutoff, the wait and the signing day',
  (select (a ->> 'from') || '/' || (a ->> 'wait_days') || '/' || (select count(*) from jsonb_array_elements(a -> 'credits') x where x ->> 'signed_at' is not null and x ->> 'staff' = 'Rfr Eric')
     from (select app.door(test.id('rfr_admin'), 'aal2', 'admin_read', 'lead_generators', '{}') a) s), '2026-11-28/7/2');

-- one credit a lead, ever: a voided credit is not made again when the lead changes
select app.door(test.id('rfr_admin'), 'aal2', 'admin_do', 'lead_gen_credit', jsonb_build_object('credit',
  (select c.id from lead_gen_credits c join leads l on l.id = c.lead_id where l.email = 'rfr_moe@example.test'), 'action', 'void', 'note', 'Test: voided'));
update leads set pipeline_stage = 'car_onboarded' where email = 'rfr_moe@example.test';
select test.eq('lead gen: a voided credit is not made again',
  (select count(*)::int || '/' || max(c.status) from lead_gen_credits c join leads l on l.id = c.lead_id where l.email = 'rfr_moe@example.test'), '1/void');
