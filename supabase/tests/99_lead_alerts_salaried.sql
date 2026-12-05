-- 99: 5774 new-lead alerts: salaried staff at once, Sales after. Fixtures start with "lsa".
select test.suite('99 lead alerts salaried first (5774)');
update app_events set processed_at = now() where processed_at is null;
select test.mk_user('lsa_admin', 'admin');
select test.mk_user('lsa_cs', 'va', 'cs');
select test.mk_user('lsa_fleet', 'va', 'fleet');
select test.mk_user('lsa_fin', 'va', 'finance');
select test.mk_user('lsa_sales', 'va', 'sales');
insert into leads (id, kind, name, email, source, message, status, created_at)
values (test.id('lead:lsa_o'), 'owner_program', 'Lsa Owner', 'lsa.o@example.test', 'web', 'a car', 'new', now()),
       (test.id('lead:lsa_r'), 'contact', 'Lsa Renter', 'lsa.r@example.test', 'web', 'a car', 'new', now());
create function test.lsa(p_code text, p_lead text, p_wave text) returns text language sql stable as $$
  select coalesce(string_agg(replace(u.email, '@example.test', ''), ',' order by u.email), 'none')
    from app.lead_alert_users(p_code, jsonb_build_object('lead_id', test.id('lead:' || p_lead)) || case when p_wave is null then '{}'::jsonb else jsonb_build_object('wave', p_wave) end) x
    join users u on u.id = x.user_id where u.email like 'lsa\_%@example.test' $$;

select test.eq('a renter lead: Admin, customer service, Fleet and Finance at once; Sales not',
  test.lsa('staff_lead_new', 'lsa_r', null), 'lsa_admin,lsa_cs,lsa_fin,lsa_fleet');
select test.eq('an owner lead: the same people at once (not only Sales)',
  test.lsa('staff_owner_lead_new', 'lsa_o', null), 'lsa_admin,lsa_cs,lsa_fin,lsa_fleet');
select test.eq('the Sales wave: Sales only, after',
  test.lsa('staff_lead_new', 'lsa_r', 'sales'), 'lsa_sales');
select test.eq('the owner lead Sales wave: Sales only',
  test.lsa('staff_owner_lead_new', 'lsa_o', 'sales'), 'lsa_sales');
