-- 99: migration 5691 (REQ-699): the owner invite link (/r/<code>?to=owner) makes the application the referrer's lead at once.
-- Fixtures "r699"; addresses are example.test.
select test.suite('99 req699 owner invite link referral (5691)');
-- a field person with a referral code who also works Sales (the Sales function is held)
select test.mk_user('r699_ana', 'field', null, null, 'R699ANA');
update staff_profiles set functions = array['field', 'sales'] where user_id = test.id('r699_ana');
select test.mk_owner('r699_rex', 'R699REX');
select test.mk_owner('r699_nia');   -- applies through Rex's link
select test.mk_owner('r699_sam');   -- applies through Ana's link
select test.mk_owner('r699_zed');   -- applies through no link
insert into owner_applications (id, owner_id, source) values (test.id('app:nia'), test.id('owner:r699_nia'), 'web'), (test.id('app:sam'), test.id('owner:r699_sam'), 'web'), (test.id('app:zed'), test.id('owner:r699_zed'), 'web');

select test.eq('an owner code: ok, to the owner', public.server_owner_referral_link(test.id('app:nia'), 'r699rex') ->> 'to', 'owner');
select test.ok('the application has a lead that is Rex''s referral', exists (select 1 from owner_applications a join leads l on l.id = a.lead_id
  where a.id = test.id('app:nia') and l.kind = 'owner_program' and l.source = 'referral' and l.referred_by_owner_id = test.id('owner:r699_rex')));
select test.eq('calling it again makes no second lead', (select count(*) from leads where payload ->> 'application' = test.id('app:nia')::text), 1::bigint);

select test.eq('a salesperson code: ok, to the staff member', public.server_owner_referral_link(test.id('app:sam'), 'R699ANA') ->> 'to', 'staff');
select test.ok('the lead is Ana''s and the application is credited to her', exists (select 1 from owner_applications a join leads l on l.id = a.lead_id
  where a.id = test.id('app:sam') and l.assigned_to = test.id('r699_ana') and a.sourced_by = test.id('r699_ana')));

select test.eq('a code nobody holds changes nothing', public.server_owner_referral_link(test.id('app:zed'), 'NOSUCH1') ->> 'ok', 'false');
select test.eq('a bad code is refused', public.server_owner_referral_link(test.id('app:zed'), 'x') ->> 'reason', 'code');
select test.ok('no lead for the application with no link', (select lead_id is null from owner_applications where id = test.id('app:zed')));
select test.eq('an owner is never their own referrer', public.server_owner_referral_link(test.id('app:nia'), 'R699NIA') ->> 'ok', 'false');
