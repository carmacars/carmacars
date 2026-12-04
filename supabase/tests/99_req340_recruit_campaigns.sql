-- 99: owner recruitment campaigns (5843, REQ-340). One email to many recruitment leads: each goes only where the
-- consent log (0167) allows it; the rest are held with the reason. Off in Program settings until the lawyer confirms.
-- Admins only. Fixtures start with "r340_"; no real names; example.com addresses only.
select test.suite('99 Recruit campaigns (5843)');

select test.mk_user('r340_admin', 'admin');
select test.mk_user('r340_sales', 'va', 'sales');
create table test.r340 (k text primary key, id uuid);
with x as (insert into leads (kind, name, email, contact_kind, status) values ('owner_recruit', 'R340 Asked', 'r340.asked@example.com', 'dealer', 'qualified') returning id) insert into test.r340 select 'yes', id from x;
with x as (insert into leads (kind, name, email, contact_kind, status) values ('owner_recruit', 'R340 Seller', 'r340.seller@example.com', 'private_seller', 'qualified') returning id) insert into test.r340 select 'no', id from x;
with x as (insert into leads (kind, name, email, contact_kind, status, do_not_contact_at) values ('owner_recruit', 'R340 Never', 'r340.never@example.com', 'dealer', 'qualified', now()) returning id) insert into test.r340 select 'dnc', id from x;
select app.recruit_consent_add(test.id('r340_admin'), jsonb_build_object('lead', (select id from test.r340 where k = 'yes'), 'channel', 'any', 'basis', 'implied_inquiry',
  'method', 'form', 'source', 'Asked about the owner program on the site', 'obtained_on', app.today() - 5));
create function test.r340_body() returns jsonb language sql as $$
  select jsonb_build_object('channel', 'email', 'lead_status', 'qualified', 'subject', 'R340 the owner program', 'body', 'Hello, here is how the CarmaCars owner program works.') $$;

create table test.r340_was as select id, recruit_outreach_enabled v from program_settings;
update program_settings set recruit_outreach_enabled = false;
select test.throws('off in Program settings: nothing sent', $$select app.door(test.id('r340_admin'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body())$$, '%off in Program settings%');
update program_settings set recruit_outreach_enabled = true;

select test.ok('the preview counts the lead with consent as allowed and holds the private seller',
  (select (x ->> 'allowed')::int >= 1 and (x -> 'held') ? 'No consent yet: phone them and record their yes first'
     from (select app.door(test.id('r340_admin'), 'aal2', 'admin_read', 'recruit_campaign_preview', test.r340_body()) x) y));
select test.throws('Sales cannot preview a campaign', $$select app.door(test.id('r340_sales'), 'aal2', 'admin_read', 'recruit_campaign_preview', test.r340_body())$$, '%');
select test.throws('Sales cannot send a campaign', $$select app.door(test.id('r340_sales'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body())$$, '%');

create table test.r340_c as select app.door(test.id('r340_admin'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body()) c;
select test.eq('the lead with consent gets one message, tied to the campaign',
  (select count(*)::int from recruit_messages m where m.lead_id = (select id from test.r340 where k = 'yes') and m.campaign_id = (select (c ->> 'id')::uuid from test.r340_c)), 1);
select test.eq('the message records the consent it relied on', (select basis from recruit_messages where lead_id = (select id from test.r340 where k = 'yes')), 'implied_inquiry');
select test.eq('nothing goes to the private seller without consent', (select count(*)::int from recruit_messages where lead_id = (select id from test.r340 where k = 'no')), 0);
select test.eq('nothing goes to a lead marked do not contact', (select count(*)::int from recruit_messages where lead_id = (select id from test.r340 where k = 'dnc')), 0);
select test.ok('the campaign records how many were held and why',
  (select (c ->> 'held')::int >= 1 and (c -> 'held_reasons') ? 'No consent yet: phone them and record their yes first' from test.r340_c));
select test.ok('the email is queued as marketing with an unsubscribe link',
  (select o.category = 'marketing' and o.unsubscribe_token is not null from recruit_messages m join notification_outbox o on o.id = m.outbox_id where m.lead_id = (select id from test.r340 where k = 'yes')));
select test.ok('the campaign list shows it', (select bool_or(x ->> 'subject' = 'R340 the owner program') from jsonb_array_elements(app.door(test.id('r340_admin'), 'aal2', 'admin_read', 'recruit_campaigns')) x));
-- a double send is refused
select test.throws('the same campaign id twice: refused', format($$select app.door(test.id('r340_admin'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body() || jsonb_build_object('id', %L))$$,
  (select c ->> 'id' from test.r340_c)), '%already sent%');
select test.throws('the same words by the same channel within 10 minutes: refused', $$select app.door(test.id('r340_admin'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body())$$, '%less than 10 minutes%');
select test.eq('the lead with consent still has one message', (select count(*)::int from recruit_messages where lead_id = (select id from test.r340 where k = 'yes')), 1);
select test.lives('other words go', $$select app.door(test.id('r340_admin'), 'aal2', 'admin_do', 'recruit_campaign_send', test.r340_body() || '{"body": "Hello again from the CarmaCars owner program."}')$$);
select test.ok('RLS is on the campaigns table', (select relrowsecurity from pg_class where oid = 'public.recruit_campaigns'::regclass));
-- the setting as it was before this file
update program_settings p set recruit_outreach_enabled = w.v from test.r340_was w where w.id = p.id;
