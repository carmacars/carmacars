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
-- share_bps 0: a plain referral link (a share above 0 is a commission on the cars and earns no credit, 5290)
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps, created_at) values
  (test.id('owner:rfr_olga'), test.id('owner:rfr_newa'), 0, now()),
  (test.id('owner:rfr_olga'), test.id('owner:rfr_oldb'), 0, timestamptz '2026-11-20 12:00-05'),
  (test.id('owner:rfr_olga'), test.id('owner:rfr_gone'), 0, now());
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
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps) values (test.id('owner:rfr_olga'), test.id('owner:rfr_unl'), 0);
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
  values (test.id('inv:' || p_label), test.id('owner:' || p_label), test.id('vehicle:' || p_label || '_car'), 'monthly', date_trunc('month', current_date)::date, 30, 30, current_date, 'issued'); -- date-safe: billed today, any day of any month gives the same result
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

-- ================================================================ 3. 5290: no old refer-an-owner credit stays open; no credit with a commission on the cars
-- Olga's old referrals (before the cutoff) with credits made before 5290: one open (voided), one paid (left as it is)
select test.mk_owner('rfr_old1', 'RFROLD11');
select test.mk_owner('rfr_old2', 'RFROLD21');
select test.mk_vehicle('rfr_old1_car', 'rfr_old1');
select test.mk_vehicle('rfr_old2_car', 'rfr_old2');
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps, created_at) values
  (test.id('owner:rfr_olga'), test.id('owner:rfr_old1'), 0, timestamptz '2026-10-01 12:00-04'),
  (test.id('owner:rfr_olga'), test.id('owner:rfr_old2'), 0, timestamptz '2026-10-01 12:00-04');
select app.owner_reward_credit(test.id('owner:rfr_olga'), 'refer_owner', test.id('owner:rfr_old1')::text, 10000, 'you referred Old1 ($100.00 credit)');
select app.owner_reward_credit(test.id('owner:rfr_olga'), 'refer_owner', test.id('owner:rfr_old2')::text, 10000, 'you referred Old2 ($100.00 credit)');
update owner_credits set status = 'credited' where id = (select owner_credit_id from owner_reward_ledger where kind = 'refer_owner' and ref_key = test.id('owner:rfr_old2')::text);
-- an older 0217 referral credit, due and not paid, and one paid
insert into leads (id, kind, name, email, source, created_at) values
  (test.id('lead:rfr_k1'), 'owner_program', 'Rfr K1 Owner', 'rfr_k1@example.test', 'referral', timestamptz '2026-10-02 12:00-04'),
  (test.id('lead:rfr_k2'), 'owner_program', 'Rfr K2 Owner', 'rfr_k2@example.test', 'referral', timestamptz '2026-10-02 12:00-04');
insert into owner_referral_credits (lead_id, referrer_owner_id, referred_owner_id, status, amount_cents, created_at) values
  (test.id('lead:rfr_k1'), test.id('owner:rfr_olga'), test.id('owner:rfr_old1'), 'due', 5000, timestamptz '2026-10-02 12:00-04'),
  (test.id('lead:rfr_k2'), test.id('owner:rfr_olga'), test.id('owner:rfr_old2'), 'paid', 5000, timestamptz '2026-10-02 12:00-04');
create temp table rfr_audit_from as select coalesce(max(id), 0) as id from audit_log;
select test.ok('void: some old credits voided', app.refer_owner_void_old() >= 2);
select test.eq('void: the old unpaid credit is waived, its expense voided, the history says Voided with the reason',
  (select c.status || '/' || (e.voided_at is not null) || '/' || g.amount_cents || '/' || (g.title like 'Voided:%') || '/' || (g.detail like '%made before %Nov 28, 2026%')
     from owner_reward_ledger g join owner_credits c on c.id = g.owner_credit_id join company_expenses e on e.id = g.expense_id
    where g.kind = 'refer_owner' and g.ref_key = test.id('owner:rfr_old1')::text),
  'waived/true/0/true/true');
select test.eq('void: the old paid credit is untouched',
  (select c.status || '/' || (e.voided_at is null) || '/' || g.amount_cents || '/' || (g.title like 'Voided:%')
     from owner_reward_ledger g join owner_credits c on c.id = g.owner_credit_id join company_expenses e on e.id = g.expense_id
    where g.kind = 'refer_owner' and g.ref_key = test.id('owner:rfr_old2')::text),
  'credited/true/10000/false');
select test.eq('void: the older 0217 credit: due is void with the reason, paid stays paid',
  (select string_agg(c.status || '=' || coalesce((c.note like 'Voided (REQ-153)%')::text, 'none'), ',' order by l.email) from owner_referral_credits c join leads l on l.id = c.lead_id where l.email in ('rfr_k1@example.test', 'rfr_k2@example.test')),
  'void=true,paid=none');
select test.ok('void: each change has an audit row', (select count(*) from audit_log a, rfr_audit_from f where a.id > f.id
  and a.entity_table in ('owner_credits', 'company_expenses', 'owner_reward_ledger', 'owner_referral_credits') and a.action = 'UPDATE') >= 4);
select test.eq('void: the credit made from Nov 28 for a counting referral stays open',
  (select c.status from owner_reward_ledger g join owner_credits c on c.id = g.owner_credit_id where g.kind = 'refer_owner' and g.ref_key = test.id('owner:rfr_newa')::text), 'open');
select test.eq('void: run again, nothing more', app.refer_owner_void_old(), 0);

-- a referrer who earns a commission on the cars (a referral share link, as Karan) earns no credit
select test.mk_owner('rfr_karl', 'RFRKARL1');
select test.mk_vehicle('rfr_karl_car', 'rfr_karl');
select test.mk_owner('rfr_kref', 'RFRKREF1');
select test.mk_vehicle('rfr_kref_car', 'rfr_kref');
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps) values (test.id('owner:rfr_karl'), test.id('owner:rfr_kref'), 1000);
insert into vehicle_listings (vehicle_id, slug, status, first_published_at, published_at)
values (test.id('vehicle:rfr_kref_car'), 'rfr-kref-car', 'published', now() - interval '181 days', now() - interval '181 days')
on conflict (vehicle_id) do update set status = 'published', first_published_at = excluded.first_published_at;
select app.owner_reward_sync(test.id('owner:rfr_karl'));
select test.eq('commission: a referral share on the cars: no credit after 181 days, the Rewards tab says it does not count',
  (select count(*)::int from owner_reward_ledger where owner_id = test.id('owner:rfr_karl') and kind = 'refer_owner') || '/' ||
  (select x ->> 'counts' from jsonb_array_elements(public.owner_portal_rewards(test.id('rfr_karl')) #> '{refer_owner,referred}') x limit 1), '0/false');
-- a staff commission request of the referrer's own user for the referred owner: no credit either
select test.mk_owner('rfr_sam', 'RFRSAM01');
select test.mk_vehicle('rfr_sam_car', 'rfr_sam');
select test.mk_owner('rfr_sref', 'RFRSREF1');
select test.mk_vehicle('rfr_sref_car', 'rfr_sref');
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps) values (test.id('owner:rfr_sam'), test.id('owner:rfr_sref'), 0);
insert into owner_recruit_requests (owner_id, staff_id, kind, amount_cents, status, a_kind, a_amount_cents, decided_at) values (test.id('owner:rfr_sref'), (select user_id from owners where id = test.id('owner:rfr_sam')), 'flat', 5000, 'approved', 'flat', 5000, now());
insert into vehicle_listings (vehicle_id, slug, status, first_published_at, published_at)
values (test.id('vehicle:rfr_sref_car'), 'rfr-sref-car', 'published', now() - interval '181 days', now() - interval '181 days')
on conflict (vehicle_id) do update set status = 'published', first_published_at = excluded.first_published_at;
select app.owner_reward_sync(test.id('owner:rfr_sam'));
select test.eq('commission: a staff commission request for the owner: no credit',
  (select count(*)::int from owner_reward_ledger where owner_id = test.id('owner:rfr_sam') and kind = 'refer_owner'), 0);
-- a normal referrer (a link with no share) still earns it after 180 days
select test.mk_owner('rfr_nora', 'RFRNORA1');
select test.mk_vehicle('rfr_nora_car', 'rfr_nora');
select test.mk_owner('rfr_nref', 'RFRNREF1');
select test.mk_vehicle('rfr_nref_car', 'rfr_nref');
insert into owner_referral_links (referrer_owner_id, referred_owner_id, share_bps) values (test.id('owner:rfr_nora'), test.id('owner:rfr_nref'), 0);
insert into vehicle_listings (vehicle_id, slug, status, first_published_at, published_at)
values (test.id('vehicle:rfr_nref_car'), 'rfr-nref-car', 'published', now() - interval '181 days', now() - interval '181 days')
on conflict (vehicle_id) do update set status = 'published', first_published_at = excluded.first_published_at;
select app.owner_reward_sync(test.id('owner:rfr_nora'));
select test.eq('commission: a normal referrer still earns $100 after 180 days',
  (select count(*)::int || '/' || max(amount_cents) from owner_reward_ledger where owner_id = test.id('owner:rfr_nora') and kind = 'refer_owner'), '1/10000');
select test.eq('commission: the void run leaves the normal credit open', (select app.refer_owner_void_old()) || '/' ||
  (select c.status from owner_reward_ledger g join owner_credits c on c.id = g.owner_credit_id where g.owner_id = test.id('owner:rfr_nora') and g.kind = 'refer_owner'), '0/open');

-- ================================================================ REQ-1253 (7396): the Rewards game before the first request
select test.mk_user('rfr_newrenter', 'renter');
select test.mk_user('rfr_norole', 'owner');
update program_settings set game_enabled = true, rewards_game_on = true;
select test.eq('rewards game: a renter with no request yet plays, the points wait, and the day''s cap holds',
  (select (g ->> 'on') || '/' || (g ->> 'has_account') || '/' || (g ->> 'left') from (select public.server_rewards_game(test.id('rfr_newrenter'), 'state', '{"portal":"renter"}') g) x), 'true/false/1');
select test.ok('rewards game: that play gives a prize', (public.server_rewards_game(test.id('rfr_newrenter'), 'play', '{"portal":"renter"}') -> 'prize' ->> 'points')::int > 0);
select test.throws('rewards game: a second play the same day is refused',
  format('select public.server_rewards_game(%L, ''play'', ''{"portal":"renter"}'')', test.id('rfr_newrenter')), '%come back tomorrow%');
select test.throws('rewards game: a person without the renter role is refused the renter game',
  format('select public.server_rewards_game(%L, ''play'', ''{"portal":"renter"}'')', test.id('rfr_norole')), '%Not permitted%');

-- ================================================================ REQ-304 (4511, 5014): the incorporation referral
create temp table rfr_inc as select * from incorporation_affiliate;
create function pg_temp.inc_click(p_who text, p_car text) returns jsonb language sql as $$
  select public.server_incorporation_click(test.id(p_who), jsonb_build_object('vehicle_id', test.id('vehicle:' || p_car))) $$;
create function pg_temp.inc_admin(p_call text, p_name text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id('rfr_admin'), 'aal2', p_call, p_name, p) $$;
select test.throws('incorporation: only an Admin pastes the link', format($$select app.incorporation_referral_save(%L, '{"link_template":"https://inc.test/?r={ref}"}')$$, test.id('rfr_olga')));
select test.throws('incorporation: on needs a link', $$select pg_temp.inc_admin('admin_do', 'incorporation_referral_save', '{"link_template":"","enabled":true}')$$, '%Paste the affiliate link%');
select pg_temp.inc_admin('admin_do', 'incorporation_referral_save', '{"link_template":"","enabled":false}');
select test.eq('incorporation: with no link the owner is sent nowhere and nothing is recorded', pg_temp.inc_click('rfr_olga', 'rfr_olga_car') || jsonb_build_object('n', (select count(*) from incorporation_referrals)),
  '{"ok": false, "n": 0}'::jsonb);
select test.eq('incorporation: the pasted link turns the referral on', pg_temp.inc_admin('admin_do', 'incorporation_referral_save', '{"provider_name":"Inc Test","link_template":"https://inc.test/?r={ref}"}'),
  '{"usable": true, "enabled": true}'::jsonb);
select test.eq('incorporation: another owner''s car is refused', pg_temp.inc_click('rfr_olga', 'rfr_newa_car'), '{"ok": false}'::jsonb);
select pg_temp.inc_click('rfr_olga', 'rfr_olga_car');
select test.ok('incorporation: the owner goes to our link with their own code', (select (c ->> 'ok')::boolean and c ->> 'url' = 'https://inc.test/?r=' || (c ->> 'ref') and c ->> 'ref' ~ '^CC[0-9A-Z]{8}$'
  from pg_temp.inc_click('rfr_olga', 'rfr_olga_car') c));
select test.eq('incorporation: two clicks are one referral, on file for the commission', (select count(*) || '/' || max(clicks) || '/' || max(status) from incorporation_referrals where owner_id = test.id('owner:rfr_olga')), '1/2/clicked');
select test.throws('incorporation: a commission received needs its amount', format($$select pg_temp.inc_admin('admin_do', 'incorporation_referral_mark', '{"id":"%s","status":"commission_received"}')$$,
  (select id from incorporation_referrals where owner_id = test.id('owner:rfr_olga'))), '%Enter the commission%');
select pg_temp.inc_admin('admin_do', 'incorporation_referral_mark', jsonb_build_object('id', (select id from incorporation_referrals where owner_id = test.id('owner:rfr_olga')), 'status', 'commission_received', 'commission_cents', 5000));
select test.eq('incorporation: the report shows the referral and the money received', (select (r #>> '{totals,referred}') || '/' || (r #>> '{totals,received_cents}') from pg_temp.inc_admin('admin_read', 'incorporation_referral', '{}') r), '1/5000');
-- put back
delete from incorporation_referrals where owner_id = test.id('owner:rfr_olga');
update incorporation_affiliate a set provider_name = o.provider_name, link_template = o.link_template, commission_note = o.commission_note, enabled = o.enabled from rfr_inc o where a.singleton;

-- ================================================================ REQ-1374 (7651): owners get through the steps without a salesperson
select test.mk_owner('rfr_step', 'RFRSTEP1');
update owners set phone = '416-555-0174', first_name = 'Stella' where id = test.id('owner:rfr_step');
insert into vehicles (id, owner_id, fleet_number, year, make, model, vin, class, status, management_mode, onboarding_method, on_fleet_policy)
values (test.id('vehicle:rfr_step_car'), test.id('owner:rfr_step'), 'F-rfr_step', 2023, 'Mercedes-Benz', 'C 300', upper(substr(md5('rfr_step_car'), 1, 17)), 'premium', 'onboarding', 'managed', 'transfer', false);
insert into vehicle_onboardings (vehicle_id, status) values (test.id('vehicle:rfr_step_car'), 'intake');
create function pg_temp.rfr_at(p_days integer, p_hour integer default 11) returns timestamptz language sql as $$
  select ((app.local_date(remind_since) + p_days) + make_interval(hours => p_hour)) at time zone 'America/Toronto' from owner_pipeline where vehicle_id = test.id('vehicle:rfr_step_car') $$;
create function pg_temp.rfr_next() returns jsonb language sql as $$ select app.owner_next_step(owner_id) from vehicles where id = test.id('vehicle:rfr_step_car') $$;
delete from owner_pipeline where vehicle_id = test.id('vehicle:rfr_step_car');
select test.eq('step: the owner''s own next step is there at once, before the tracker''s first run', jsonb_array_length(pg_temp.rfr_next() -> 'cars'), 1);
select app.owner_stage_refresh(test.id('vehicle:rfr_step_car'));
select test.ok('step: an application waits on us and is not called the owner''s', pg_temp.rfr_next() #>> '{cars,0,waits_on}' = 'carmacars', pg_temp.rfr_next()::text);
-- sign first (3800): with the main agreement unsigned, the owner can do that while we set the terms
insert into owners (id, user_id, owner_type, legal_name, first_name, status, email, phone) values (test.id('owner:rfr_step2'), test.mk_user('rfr_step2', 'owner'), 'individual', 'Stella Step', 'Stella', 'active', 'rfr_step2@example.test', '416-555-0174');
update owner_pipeline set owner_id = test.id('owner:rfr_step2') where vehicle_id = test.id('vehicle:rfr_step_car');
update vehicles set owner_id = test.id('owner:rfr_step2') where id = test.id('vehicle:rfr_step_car');
select app.owner_stage_refresh(test.id('vehicle:rfr_step_car'));
select test.eq('step: now it is the owner''s turn', pg_temp.rfr_next() #>> '{cars,0,next,who}', 'owner');
select test.ok('step: the words name the step and a page, and no amount', (select w like 'Your next step for the %' and w like '%/owner/%' and w !~ '\$' from app.owner_next_words(test.id('owner:rfr_step2')) w), app.owner_next_words(test.id('owner:rfr_step2')));
select test.eq('reminders: the clock starts, nothing goes', app.owner_step_remind(test.id('vehicle:rfr_step_car')), 'started');
select test.eq('reminders: not before day 2', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(1)), 'not due');
select test.eq('reminders: not at night', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(2, 3)), 'hours');
select test.eq('reminders: day 2', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(2)), 'sent');
select test.eq('reminders: once', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(2, 12)), 'not due');
insert into leads (kind, name, email, status, source, closed_reason) values ('owner_program', 'Stella Step', 'rfr_step2@example.test', 'closed', 'web', 'The form was sent: it made its own record');
select test.ok('reminders: a lead that closed by itself when they applied stops nothing', not app.owner_steps_quiet(o)) from owners o where id = test.id('owner:rfr_step2');
update leads set closed_reason = 'Asked to be taken off the list' where email = 'rfr_step2@example.test';
select test.eq('reminders: an owner who asked us to stop gets none', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(5)), 'quiet');
delete from leads where email = 'rfr_step2@example.test';
select test.eq('reminders: day 5 and day 10, then no more', concat_ws('/', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(5)), app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(10)),
  app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(20))), 'sent/sent/done');
-- a second car at the same step: no set of its own next to or after the first car's, one when its step begins later, and never on two days in a row
insert into vehicles (id, owner_id, fleet_number, year, make, model, vin, class, status, management_mode, onboarding_method, on_fleet_policy)
select test.id('vehicle:rfr_step_car2'), owner_id, 'F-rfr_step2', year, make, model, upper(substr(md5('rfr_step_car2'), 1, 17)), class, status, management_mode, onboarding_method, false from vehicles where id = test.id('vehicle:rfr_step_car');
insert into vehicle_onboardings (vehicle_id, status) values (test.id('vehicle:rfr_step_car2'), 'intake');
select app.owner_stage_refresh(test.id('vehicle:rfr_step_car2'));
select app.owner_step_remind(test.id('vehicle:rfr_step_car2'));
update owner_pipeline b set remind_since = a.remind_since from owner_pipeline a where a.vehicle_id = test.id('vehicle:rfr_step_car') and b.vehicle_id = test.id('vehicle:rfr_step_car2');
select test.eq('reminders: another car at the same step sends nothing more', (select string_agg(app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(d)), '/' order by d) from generate_series(11, 14) d), 'not due/shared/shared/shared');
update owner_pipeline set remind_since = pg_temp.rfr_at(11) where vehicle_id = test.id('vehicle:rfr_step_car2');
select test.eq('reminders: a car whose step began after that set gets its own', concat_ws('/', app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(12)), app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(22)),
  app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(23)), app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(25))), 'not due/sent/not due/sent');
-- the first car moves on: the other one takes over 2 days after the owner's last reminder, not the next morning
update owner_pipeline set remind_since = pg_temp.rfr_at(0), reminders = 0, last_reminder_at = null where vehicle_id = test.id('vehicle:rfr_step_car2');
create temp table rfr_keep as select * from owner_pipeline where vehicle_id = test.id('vehicle:rfr_step_car');
update owner_pipeline set remind_step = 'elsewhere' where vehicle_id = test.id('vehicle:rfr_step_car');
select test.eq('reminders: the next car starts 2 days after the last one', concat_ws('/', app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(11)), app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(12)), app.owner_step_remind(test.id('vehicle:rfr_step_car2'), pg_temp.rfr_at(13))), 'not due/sent/not due');
update owner_pipeline p set remind_step = k.remind_step from rfr_keep k where p.vehicle_id = k.vehicle_id;
delete from tasks where vehicle_id = test.id('vehicle:rfr_step_car2');
delete from owner_pipeline where vehicle_id = test.id('vehicle:rfr_step_car2');
delete from vehicle_onboardings where vehicle_id = test.id('vehicle:rfr_step_car2');
delete from vehicles where id = test.id('vehicle:rfr_step_car2');
-- whose turn it is has its own clock: a step that waited long on the owner is not late the moment it comes to us
update owner_pipeline set stage = 'terms', actor = 'owner', stage_since = now() - interval '20 days', turn_since = now() - interval '20 days', stalled_stage = 'terms' where vehicle_id = test.id('vehicle:rfr_step_car');
select app.owner_stage_refresh(test.id('vehicle:rfr_step_car'));
select test.eq('late: counted from our turn, and the alert can go again', (select (t ->> 'late') || '/' || (p.stage_since < now() - interval '19 days') || '/' || (p.stalled_stage is null)
  from owner_pipeline p, app.owner_stage_track(p.vehicle_id) t where p.vehicle_id = test.id('vehicle:rfr_step_car')), 'false/true/true');
update owner_pipeline set turn_since = (app.settings()).owner_step_reminders_from - interval '1 day' where vehicle_id = test.id('vehicle:rfr_step_car');
select test.eq('reminders: a step that waited before this went live is not reminded by itself', app.owner_step_remind(test.id('vehicle:rfr_step_car'), pg_temp.rfr_at(2)), 'old');
-- answers by themselves: to the owner only, and never over a person who is already talking to them
select test.ok('answers: what is next is answered in Messages', (public.server_msg_owner(test.id('rfr_step2'), 'auto_answer', '{"next":true}') ->> 'answered')::boolean);
select test.eq('answers: by email only to the address on file', public.server_owner_email_answer('{"email":"stranger@example.test","next":true}'), '{"owner": false, "answered": false}'::jsonb);
select test.eq('answers: no answer in the list goes to a person', public.server_owner_email_answer('{"email":"rfr_step2@example.test","subject":"Hm"}'), '{"owner": true, "answered": false}'::jsonb);
select test.eq('answers: a reply to a subject we never sent goes to a person', public.server_owner_email_answer('{"email":"rfr_step2@example.test","subject":"Accident with my car","re":"Accident with my car","ref":"rfr-0","next":true}'), '{"owner": true, "answered": false}'::jsonb);
insert into messages (direction, channel, template_code, subject, body, to_address, owner_id, status, occurred_at) values ('outbound', 'email', 'owner_stage_nudge', 'Reminder: Your documents for your C 300', 'x', 'rfr_step2@example.test', test.id('owner:rfr_step2'), 'sent', now() - interval '3 days');
select test.eq('answers: a reply to our own reminder is not held back by its subject', app.owner_email_answer('{"email":"rfr_step2@example.test","re":"reminder: your documents for your C 300","ref":"rfr-0b","subject":"x","next":true}'), '{"owner": true, "answered": true}'::jsonb);
select test.eq('answers: by email the owner''s own', public.server_owner_email_answer('{"email":"RFR_step2@example.test","subject":"Hi","ref":"rfr-1","next":true}'), '{"owner": true, "answered": true}'::jsonb);
select public.server_owner_email_answer('{"email":"rfr_step2@example.test","subject":"Hi","ref":"rfr-1","next":true}');
select test.eq('answers: the same email by two inboxes is answered once', (select count(*) from messages where owner_id = test.id('owner:rfr_step2') and subject = 'An automatic answer from CarmaCars'), 3::bigint);
insert into messages (direction, channel, body, owner_id, user_id, status, occurred_at) values ('inbound', 'portal', 'My lender refused. What now?', test.id('owner:rfr_step2'), test.id('rfr_step2'), 'delivered', clock_timestamp()), ('inbound', 'portal', 'What are the fees?', test.id('owner:rfr_step2'), test.id('rfr_step2'), 'delivered', clock_timestamp() + interval '1 second');
select test.eq('answers: none while an earlier message waits for a person', public.server_msg_owner(test.id('rfr_step2'), 'auto_answer', '{"next":true}'), '{"answered": false}'::jsonb);
insert into messages (direction, channel, body, owner_id, user_id, sent_by, status) values ('outbound', 'portal', 'A person here', test.id('owner:rfr_step2'), test.id('rfr_step2'), test.id('rfr_admin'), 'delivered');
select test.eq('answers: none within 2 hours of a person''s reply', public.server_msg_owner(test.id('rfr_step2'), 'auto_answer', '{"next":true}'), '{"answered": false}'::jsonb);
select test.ok('marketing: someone who only lists a car gets no rental emails', app.owner_only_email('rfr_step2@example.test') and not app.marketing_can_email('rfr_step2@example.test'));
select test.ok('the new functions are closed to the public', not has_function_privilege('anon', 'public.server_owner_email_answer(jsonb)', 'execute') and not has_function_privilege('authenticated', 'app.owner_next_step(uuid)', 'execute'));

-- ================================================================ REQ-1385 (7690): an owner's normal application settles by itself
create function pg_temp.rfa(p_key text, p_vehicle jsonb default '{}') returns jsonb language plpgsql as $f$
begin
  insert into users (id, email, full_name) values (test.id('rfa_' || p_key), 'rfa_' || p_key || '@example.test', 'Ada ' || initcap(p_key)) on conflict do nothing;
  return public.server_submit_owner_application(jsonb_build_object('source', 'web',
    'owner', jsonb_build_object('owner_type', 'corporation', 'legal_name', 'Ada ' || p_key || ' Ltd.', 'corporation_name', 'Ada ' || p_key || ' Ltd.', 'corporation_number', '1234567', 'first_name', 'Ada',
      'signing_officer_name', 'Ada Owner', 'signing_officer_title', 'President', 'email', 'rfa_' || p_key || '@example.test', 'phone', '+1647555' || lpad((abs(hashtext(p_key)) % 10000)::text, 4, '0'),
      'address_line1', '2 Bay Street', 'city', 'Toronto', 'province', 'ON', 'postal_code', 'M5J 2R8'),
    'vehicles', jsonb_build_array(jsonb_build_object('vin', upper(substr(md5('rfa' || p_key), 1, 17)), 'year', 2022, 'make', 'Honda', 'model', 'Civic', 'colour', 'Grey', 'odometer_km', 40000,
      'title_status', 'owned_outright', 'management_mode', 'managed', 'onboarding_method', 'transfer', 'current_insurer', 'Aviva', 'title_brand_clear', true) || p_vehicle)), test.id('rfa_' || p_key));
end $f$;
update program_settings set trackers_available = false, owner_auto_approve = true, owner_auto_approve_from = now() - interval '1 hour';
create temp table rfa as select k, pg_temp.rfa(k) as j from unnest(array['plain', 'terms', 'old', 'stop', 'reply']) k;
update owners o set user_id = test.id('rfa_' || k) from rfa where o.id = (j ->> 'owner_id')::uuid;
create function pg_temp.rfa_app(p text) returns uuid language sql as $f$ select (j ->> 'application_id')::uuid from rfa where k = p $f$;
create function pg_temp.rfa_onb(p text) returns uuid language sql as $f$ select ob.id from vehicle_onboardings ob where ob.vehicle_id = (select (j #>> '{vehicles,0,vehicle_id}')::uuid from rfa where k = p) $f$;
create function pg_temp.rfa_car(p text) returns uuid language sql as $f$ select (j #>> '{vehicles,0,vehicle_id}')::uuid from rfa where k = p $f$;
insert into owner_terms (owner_id, vehicle_id, revenue_share_bps, effective_from) select (j ->> 'owner_id')::uuid, null, 3000, app.today() from rfa where k = 'terms';
update owner_applications set created_at = now() - interval '3 days' where id = pg_temp.rfa_app('old');
insert into leads (kind, name, email, status, source, closed_reason) values ('owner_program', 'Ada Stop', 'rfa_stop@example.test', 'closed', 'web', 'Asked to be taken off the list');
update owner_applications set status = 'waiting_on_owner' where id = pg_temp.rfa_app('reply');
select app.application_owner_reply(test.id('rfa_reply'), jsonb_build_object('id', pg_temp.rfa_app('reply'), 'reply', 'Here it is'));
select test.eq('own approval: an owner''s answer goes to Sales', (select queue::text from tasks where task_type = 'owner_application_reply' and related_id = pg_temp.rfa_app('reply')), 'sales');
select test.ok('own approval: the tracker asks nobody to approve it', not exists (select 1 from tasks where task_type = 'owner_stage_turn' and vehicle_id = pg_temp.rfa_car('plain') and status = 'open'),
  app.owner_app_hold(pg_temp.rfa_app('plain')));
-- 7990: an email already queued for the owner when the website approves
insert into notification_outbox (code, category, priority, audience, recipient_user_id, to_address, owner_id, entity, entity_id, dedupe_key)
select c, 'transactional', 2, 'owner', test.id('rfa_plain'), 'rfa_plain@example.test', (j ->> 'owner_id')::uuid, 'vehicle_onboarding', case n when 3 then gen_random_uuid() else pg_temp.rfa_onb(k) end, 'rfa:' || n
  from rfa, (values (1, 'owner_account_created'), (2, 'owner_application_received'), (3, 'owner_application_received')) x(n, c) where k = 'plain';
select app.owner_apps_settle();
create function pg_temp.rfa_waiting(p text) returns bigint language sql as $f$ select count(*) from app_events e join owner_applications a on a.id = pg_temp.rfa_app(p) where e.processed_at is null
  and (e.code = 'owner_master_agreement_ready' and e.entity_id = a.owner_id or e.code = 'owner_application_received' and e.entity_id = pg_temp.rfa_onb(p)) $f$;
select test.ok('own approval: "we are checking it" is not sent beside the approval, and stays for one a person decides', pg_temp.rfa_waiting('plain') = 0 and pg_temp.rfa_waiting('terms') > 0
  and (select string_agg(status, '/' order by dedupe_key) from notification_outbox where dedupe_key like 'rfa:%') = 'queued/skipped/queued', pg_temp.rfa_waiting('terms')::text);
insert into documents (kind, storage_bucket, storage_path, template_version, owner_id, uploaded_by)
select 'enrollment_agreement', 'agreements', 'owners/rfa/' || coalesce(v, 'own') || '.pdf', v, (j ->> 'owner_id')::uuid, test.id('rfa_plain') from rfa, unnest(array['v1', null]) v where k = 'plain';
select test.eq('own approval: a file the site makes to be signed asks nobody, an upload does', (select string_agg(d.storage_path, ' ') from tasks t join documents d on d.id = t.related_id where t.task_type = 'check_owner_document' and d.storage_path like 'owners/rfa/%'), 'owners/rfa/own.pdf');
select test.eq('own approval: only the one on the standard terms',
  (select string_agg(k || ':' || a.status, ' ' order by k) from rfa join owner_applications a on a.id = (j ->> 'application_id')::uuid), 'old:new plain:approved reply:new stop:new terms:new');
select test.eq('own approval: a person is asked, with the reason', (select count(*) filter (where k = 'terms' and detail like '%because terms were agreed%') || '/' || count(*) filter (where k = 'stop' and detail like '%because nothing automatic%') || '/' || count(*)
  from rfa join tasks t on t.related_id = (j ->> 'application_id')::uuid and t.task_type = 'owner_application_staff'), '1/1/2');
select test.eq('own approval: the price list, and no tracker or install fee while there are no trackers',
  (select concat_ws('/', s.insurance_fee_cents = g.insurance_fee_cents, s.revenue_share_bps = g.revenue_share_bps, s.tracker_fee_cents, s.install_fee_cents)
     from vehicle_schedules s, app.standard_terms((select (j ->> 'owner_id')::uuid from rfa where k = 'plain'), 'managed') g where s.vehicle_id = pg_temp.rfa_car('plain') and s.superseded_by is null), 't/t/0/0');
select test.ok('own approval: before the signature nothing is invoiced, asked or published',
  not exists (select 1 from owner_invoices where vehicle_id = pg_temp.rfa_car('plain')) and not exists (select 1 from tasks where task_type = 'first_last_decide' and vehicle_id = pg_temp.rfa_car('plain'))
  and app.listing_auto_publish(pg_temp.rfa_car('plain')) ->> 'published' = 'false');
update tasks set status = 'done', completed_at = now() where task_type = 'owner_application_reply' and related_id = pg_temp.rfa_app('reply');
select app.owner_apps_settle();
select test.eq('own approval: once Sales read the answer', (select status from owner_applications where id = pg_temp.rfa_app('reply')), 'approved');
update vehicle_schedules set signed_at = now() where vehicle_id = pg_temp.rfa_car('plain') and superseded_by is null;
select app.owner_apps_settle();
select app.issue_upfront_invoices((select (j ->> 'owner_id')::uuid from rfa where k = 'plain'));
select test.eq('own approval: the signature makes the first and last month invoice once, for the signed amount', (select count(*) || '/' || max(i.fees_cents - 2 * s.insurance_fee_cents) || '/' || count(*) filter (where i.status = 'draft')
  from owner_invoices i join vehicle_schedules s on s.vehicle_id = i.vehicle_id and s.superseded_by is null where i.vehicle_id = pg_temp.rfa_car('plain') and i.kind = 'upfront'), '1/0/0');
-- what the review found (Dec 25): a second application, terms of one car, a car staff entered with the form's own values
insert into rfa select k, pg_temp.rfa(k) from unnest(array['two', 'carterms', 'novin']) k;
update owners o set user_id = test.id('rfa_' || k) from rfa where o.id = (j ->> 'owner_id')::uuid and o.user_id is null;
update vehicle_onboardings set application_id = null where vehicle_id = pg_temp.rfa_car('two');
insert into owner_terms (owner_id, vehicle_id, first_last_cents, effective_from) select (j ->> 'owner_id')::uuid, pg_temp.rfa_car('carterms'), 1, app.today() from rfa where k = 'carterms';
update vehicles set vin = null, plate = 'RFNOVIN' where id = pg_temp.rfa_car('novin');
select test.eq('own approval: never with a car of another application, terms of one car, or no VIN', (select string_agg(left(app.owner_app_hold(pg_temp.rfa_app(k)), 12), ' | ' order by k) from unnest(array['two', 'carterms', 'novin']) k),
  'terms were a | the VIN or t | no car waits');
select test.mk_user('rfa_cs', 'va', 'cs');
create function pg_temp.rfa_staff(p_n text, p_plan jsonb) returns boolean language sql as $f$ select (app.staff_add_owner_car(test.id('rfa_cs'), jsonb_build_object('signing', 'email',
  'owner', jsonb_build_object('owner_type', 'corporation', 'legal_name', 'Staff ' || p_n || ' Ltd.', 'corporation_name', 'Staff ' || p_n || ' Ltd.', 'corporation_number', '7654321', 'first_name', 'Bo', 'signing_officer_name', 'Bo Owner',
    'signing_officer_title', 'President', 'email', 'rfa_staff' || p_n || '@example.test', 'phone', '+1416555' || p_n, 'address_line1', '2 Bay Street', 'city', 'Toronto', 'province', 'ON', 'postal_code', 'M5J 2R8'),
  'vehicle', jsonb_build_object('vin', upper(substr(md5('rfas' || p_n), 1, 17)), 'plate', 'RF' || p_n, 'year', 2022, 'make', 'Honda', 'model', 'Civic', 'colour', 'Grey', 'odometer_km', 40000, 'title_status', 'owned_outright',
    'management_mode', 'managed', 'onboarding_method', 'transfer', 'current_insurer', 'Aviva', 'title_brand_clear', true), 'plan', p_plan)) ->> 'approved')::boolean $f$;
create temp table rfg as select insurance_fee_cents i, tracker_fee_cents t, revenue_share_bps s, install_fee_cents n from app.standard_terms((select (j ->> 'owner_id')::uuid from rfa where k = 'plain'), 'managed');
select test.eq('own approval: a car staff entered on the form''s own values is approved, one with another fee is not',
  (select concat_ws('/', pg_temp.rfa_staff('3101', p), pg_temp.rfa_staff('3102', jsonb_set(p, '{terms,insurance_fee_cents}', to_jsonb(i - 5000)))) from rfg,
     lateral (select jsonb_build_object('terms', jsonb_build_object('insurance_fee_cents', i, 'tracker_fee_cents', t, 'revenue_share_bps', s, 'install_fee_cents', n, 'first_last_cents', 2 * i),
       'invoices', jsonb_build_array(jsonb_build_object('type', 'first_last', 'action', 'send', 'amount_cents', 2 * i))) p) x), 't/f');
select test.ok('own approval: the other one has its To do with the reason', exists (select 1 from tasks where task_type = 'owner_application_staff' and queue = 'admin' and detail like '%staff proposed other terms%'));
-- the second review (Dec 25): what a person decided stays theirs, and the owner's next car is a normal one again
select test.eq('own approval: no invoice, a draft, or an Admin who left the terms open is a person''s decision',
  (select concat_ws('/', pg_temp.rfa_staff('3103', jsonb_set(p, '{invoices}', '[]')), pg_temp.rfa_staff('3104', jsonb_set(p, '{invoices,0,action}', '"draft"'))) from rfg,
     lateral (select jsonb_build_object('terms', jsonb_build_object('insurance_fee_cents', i, 'tracker_fee_cents', t, 'revenue_share_bps', s, 'install_fee_cents', n, 'first_last_cents', 2 * i),
       'invoices', jsonb_build_array(jsonb_build_object('type', 'first_last', 'action', 'send', 'amount_cents', 2 * i))) p) x), 'f/f');
select test.mk_user('rfa_admin', 'admin');
update owner_applications set entered_by = test.id('rfa_admin') where id = pg_temp.rfa_app('two');
select test.ok('own approval: an application an Admin entered waits for the Admin', app.owner_app_hold(pg_temp.rfa_app('two')) like 'an Admin entered it%', app.owner_app_hold(pg_temp.rfa_app('two')));
select test.ok('own approval: its terms are on record as the price list, not as agreed', (select app.owner_terms_from_list(x) and note like 'The price list of the day%' from owner_terms x where vehicle_id = pg_temp.rfa_car('plain')));
insert into rfa select 'next' || n, pg_temp.rfa('plain', jsonb_build_object('vin', upper(substr(md5('rfanext' || n), 1, 17)))) from generate_series(1, 2) n;
insert into rfa select 'gone', pg_temp.rfa('gone');
insert into rfa select 'asked', pg_temp.rfa('asked');
update owners o set user_id = test.id('rfa_' || k) from rfa where o.id = (j ->> 'owner_id')::uuid and o.user_id is null;
insert into rfa select k, pg_temp.rfa(k) from unnest(array['mixed', 'cheap']) k;
update owners o set user_id = test.id('rfa_' || k) from rfa where o.id = (j ->> 'owner_id')::uuid and o.user_id is null;
update vehicle_onboardings set pending_terms = '{"revenue_share_bps": 1000}' where vehicle_id = pg_temp.rfa_car('asked');
insert into vehicles (owner_id, year, make, model, vin, plate, status, management_mode) select (j ->> 'owner_id')::uuid, 2020, 'Kia', 'Rio', upper(substr(md5('rfadecl'), 1, 17)), 'RFDECL', 'declined', 'managed' from rfa where k = 'mixed';
insert into vehicle_onboardings (vehicle_id, application_id, status) select v.id, pg_temp.rfa_app('mixed'), 'intake' from vehicles v where v.plate = 'RFDECL' on conflict (vehicle_id) do update set application_id = excluded.application_id, status = 'intake';
delete from tasks where vehicle_id = pg_temp.rfa_car('asked') and task_type = 'owner_stage_turn';
select app.owner_apps_settle();
select test.eq('own approval: two more cars of the same owner, each in its own application, on the price list too',
  (select string_agg(concat_ws('/', a.status, a.owner_id = (select (j ->> 'owner_id')::uuid from rfa where k = 'plain'), s.insurance_fee_cents = g.insurance_fee_cents, s.revenue_share_bps = g.revenue_share_bps, s.tracker_fee_cents), ' ' order by k)
     from rfa join owner_applications a on a.id = (j ->> 'application_id')::uuid join vehicle_schedules s on s.vehicle_id = (j #>> '{vehicles,0,vehicle_id}')::uuid and s.superseded_by is null,
     app.standard_terms((select (j ->> 'owner_id')::uuid from rfa where k = 'plain'), 'managed') g where k like 'next%'), 'approved/t/t/t/0 approved/t/t/t/0');
select test.ok('own approval: one that turns out to need a person is asked about once', (select count(*) = 1 and bool_and(detail like '%other terms were proposed%') from tasks where task_type = 'owner_application_staff' and related_id = pg_temp.rfa_app('asked')));
select test.ok('own approval: a declined car of the application gets no terms', (select status from owner_applications where id = pg_temp.rfa_app('mixed')) = 'approved'
  and not exists (select 1 from vehicle_schedules s join vehicles v on v.id = s.vehicle_id where v.plate = 'RFDECL'));
-- a fee a person lowers on a car the website approved is agreed with the owner: the next car waits for a person, asked again only for a new reason
select app.ot_terms_row(test.id('rfa_admin'), (select (j ->> 'owner_id')::uuid from rfa where k = 'cheap'), pg_temp.rfa_car('cheap'), '{"insurance_fee_cents": 30000, "tracker_fee_cents": 0, "revenue_share_bps": 3500, "install_fee_cents": 0}', app.today());
insert into rfa select 'cheap2', pg_temp.rfa('cheap', jsonb_build_object('vin', upper(substr(md5('rfacheap2'), 1, 17))));
select app.owner_apps_settle();
select app.owner_apps_settle();
update tasks set status = 'done', completed_at = now() where status = 'open' and (related_id = pg_temp.rfa_app('cheap2') or vehicle_id = pg_temp.rfa_car('cheap2'));
select app.owner_apps_settle();
select test.eq('own approval: a fee a person changed counts as agreed for the next car, asked once', (select a.status || '/' || app.owner_app_hold(a.id) || '/' ||
  (select count(*) from tasks t where t.detail like '%because terms were agreed with this owner%' and (t.related_id = a.id or t.vehicle_id = pg_temp.rfa_car('cheap2'))) from owner_applications a where a.id = pg_temp.rfa_app('cheap2')), 'new/terms were agreed with this owner/1');
insert into rfa select 'form', pg_temp.rfa('form');
update owners o set user_id = test.id('rfa_' || k) from rfa where o.id = (j ->> 'owner_id')::uuid and o.user_id is null;
select app.owner_apps_settle();
select app.admin_set_vehicle_terms(pg_temp.rfa_car('form'), test.id('rfa_admin'), '{"insurance_fee_cents": 20000}');
insert into rfa select 'form2', pg_temp.rfa('form', jsonb_build_object('vin', upper(substr(md5('rfaform2'), 1, 17))));
select test.eq('own approval: so does a fee changed on the Terms form', app.owner_app_hold(pg_temp.rfa_app('form2')), 'another car of this owner is on other terms');
update owner_applications set status = 'waiting_on_owner' where id = pg_temp.rfa_app('asked');
select app.application_owner_reply(test.id('rfa_asked'), jsonb_build_object('id', pg_temp.rfa_app('asked'), 'reply', 'My lender said yes'));
select test.ok('own approval: an answer is added to the open To do', (select count(*) = 1 and bool_and(detail like '%My lender said yes%') from tasks where task_type in ('owner_application_staff', 'owner_application_reply') and related_id = pg_temp.rfa_app('asked')));
update vehicle_schedules set signed_at = now() where vehicle_id = pg_temp.rfa_car('gone') and superseded_by is null;
update vehicle_onboardings set status = 'withdrawn' where vehicle_id = pg_temp.rfa_car('gone');
select app.owner_apps_settle();
select app.issue_upfront_invoices((select (j ->> 'owner_id')::uuid from rfa where k = 'gone'));
select test.ok('own approval: a car withdrawn after the signature is not invoiced', (select status from owner_applications where id = pg_temp.rfa_app('gone')) = 'approved'
  and not exists (select 1 from owner_invoices where vehicle_id = pg_temp.rfa_car('gone')));
update program_settings set owner_auto_approve = false;
select test.eq('own approval: the switch', app.owner_app_hold(pg_temp.rfa_app('old')), 'approving by itself is switched off');
select test.ok('own approval: closed to the public', not has_function_privilege('authenticated', 'app.owner_app_settle(uuid)', 'execute') and not has_function_privilege('anon', 'app.owner_app_settle(uuid)', 'execute'));
