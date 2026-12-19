-- 99: migration 0791: only an insurance replacement can be hidden from the car's owner. Fixtures start with "ovi".
select test.suite('99 owner visibility insurance only (0791)');

create temp table ovi_prev as select owner_revenue_visibility as v, owner_hide_insurance_only as io from app.settings();
update program_settings set owner_revenue_visibility = 'statement', owner_hide_insurance_only = true where id = (select id from app.settings());

select test.mk_user('ovi_admin', 'admin');
select test.mk_owner('ovi_own');
select test.mk_renter('ovi_r');
select test.mk_vehicle('OVI1', 'ovi_own');
insert into insurers (id, name) values (test.id('insurer:ovi'), 'Ovi Example Insurance');

select test.mk_booking('OVI-1', 'OVI1', 'ovi_r', '2031-05-02 10:00', '2031-05-05 10:00', 'confirmed', 30000);
select test.eq('a new booking billed to the renter is shown, whatever the Program setting',
  (select owner_visibility from bookings where id = test.id('booking:OVI-1')), 'shown');
select test.throws('staff cannot hide a booking billed to the renter',
  $$select app.door(test.id('ovi_admin'), 'aal2', 'ops_do', 'booking_owner_visibility_set', jsonb_build_object('booking', 'OVI-1', 'visibility', 'until_statement', 'reason', 'x'))$$,
  'Only an insurance replacement can be hidden');

select test.mk_booking('OVI-2', 'OVI1', 'ovi_r', '2031-06-02 10:00', '2031-06-05 10:00', 'confirmed', 30000);
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:ovi'), owner_visibility = 'shown' where id = test.id('booking:OVI-2');
select test.lives('an insurance replacement can still be hidden until the statement',
  $$select app.door(test.id('ovi_admin'), 'aal2', 'ops_do', 'booking_owner_visibility_set', jsonb_build_object('booking', 'OVI-2', 'visibility', 'until_statement', 'reason', 'Claim'))$$);
select test.eq('it is hidden', (select owner_visibility from bookings where id = test.id('booking:OVI-2')), 'until_statement');

update program_settings set owner_hide_insurance_only = false where id = (select id from app.settings());
select test.mk_booking('OVI-3', 'OVI1', 'ovi_r', '2031-07-02 10:00', '2031-07-05 10:00', 'confirmed', 30000);
select test.eq('rule off: the Program setting decides again', (select owner_visibility from bookings where id = test.id('booking:OVI-3')), 'until_statement');

-- REQ-465 (Dec 19): the release crawl. Every owner read (each public owner_ function that takes only the owner's user and
-- defaults, so a new owner page is crawled without editing this test) and the owner's statement never carry a booking hidden
-- from them: a "never" insurance placeholder is absent, and an insurance replacement hidden until the statement shows no amount.
select test.mk_booking('OVI-4', 'OVI1', 'ovi_r', '2031-08-02 10:00', '2031-08-05 10:00', 'confirmed', 0);
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:ovi'), owner_visibility = 'shown' where id = test.id('booking:OVI-4');
select test.lives('an insurance placeholder at no charge is hidden from the owner completely',
  $$select app.door(test.id('ovi_admin'), 'aal2', 'ops_do', 'booking_owner_visibility_set', jsonb_build_object('booking', 'OVI-4', 'visibility', 'never', 'reason', 'CAA placeholder'))$$);
update bookings set rental_charge_cents = 43217 where id = test.id('booking:OVI-2');
create temp table ovi_crawl as
  select p.oid::regprocedure::text as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'owner\_%' and p.provolatile in ('s', 'i')
     and p.pronargs - p.pronargdefaults = 1 and p.proargtypes[0] = 'uuid'::regtype;
create temp table ovi_seen (fn text, body text);
do $$
declare f record; v text;
begin
  for f in select fn from ovi_crawl loop
    begin
      execute format('select (%s)::text', regexp_replace(f.fn, '\(.*$', '') || '(' || quote_literal(test.id('ovi_own')) || ')') into v;
    exception when others then v := 'error: ' || sqlerrm;
    end;
    insert into ovi_seen values (f.fn, coalesce(v, ''));
  end loop;
end $$;
select test.ok('the crawl reaches the owner pages (bookings, home, documents)',
  (select count(*) from ovi_seen where fn like 'owner_portal_bookings(%' or fn like 'owner_portal_home(%' or fn like 'owner_portal_documents(%') = 3);
select test.eq('no owner page names the hidden placeholder or its id',
  (select string_agg(fn, ', ') from ovi_seen where body like '%OVI-4%' or body like '%' || test.id('booking:OVI-4')::text || '%'), null);
select test.eq('no owner page shows the amount of the replacement hidden until the statement',
  (select string_agg(fn, ', ') from ovi_seen where body like '%43217%' or body like '%432.17%'), null);

update program_settings set owner_revenue_visibility = (select v from ovi_prev), owner_hide_insurance_only = (select io from ovi_prev) where id = (select id from app.settings());

-- 0791: the hire's commission text reads whole percentages
select test.eq('commission text: 10%, 15% and 20%', app.hire_standard_pay('sales_in_person') ->> 'text' like '%tiers: 10%, 15% and 20% of%', true);
select test.eq('a fraction keeps its digits', app.pct_text(12.5), '12.5');

-- REQ-863 (6372): an Admin changes an owner's sign-in email: the same sign-in user keeps the owner and its data; others may not
create temp table ovi_mail as select o.id as owner_id, o.user_id from owners o where o.user_id = test.id('ovi_own') or o.id = test.id('ovi_own') limit 1;
select test.throws('only an Admin changes a sign-in email', $$select app.account_email_change(test.id('ovi_own'), jsonb_build_object('owner', (select owner_id from ovi_mail)::text, 'email', 'ovi.new@example.com', 'reason', 'Owner asked'))$$, 'An Admin changes a sign-in email');
create temp table ovi_mail_r as select app.account_email_change(test.id('ovi_admin'), jsonb_build_object('owner', (select owner_id from ovi_mail)::text, 'email', 'ovi.new@example.com', 'reason', 'Owner asked')) r;
select test.eq('the owner keeps the same sign-in user, now with the new email',
  ((select r ->> 'user_id' from ovi_mail_r) = (select user_id::text from ovi_mail))::text || '/' || coalesce((select lower(email) from users where id = (select user_id from ovi_mail)), 'none')
    || '/' || coalesce((select lower(email) from owners where id = (select owner_id from ovi_mail)), 'none') || '/' || ((select user_id from owners where id = (select owner_id from ovi_mail)) = (select user_id from ovi_mail))::text,
  'true/ovi.new@example.com/ovi.new@example.com/true');
