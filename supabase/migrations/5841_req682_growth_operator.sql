-- 5841 (REQ-682, the owner, Nov 30): the Growth operator, a staff function next to customer service, fleet, finance and
-- Sales: "in charge of all marketing and ads and SEO and leads ... salespeople and lead generation and town hall and admin
-- weekly calls. And reviewing analytics of each car." Record: docs/changes/2026-12-04-tw6jrh-w5.md.
--
-- 1. The function: staff_profiles.functions, tasks (a Growth queue), staff schedules, renter notes and hiring roles take
--    'growth'; the invitation and Admin's function picker accept it; holding it gives the staff role (va) like any office
--    function. The literal lists of the functions that check or sync them are patched in place (pg_temp.patch_fn).
-- 2. Access: Growth reads the Marketing tab (ads, SEO, emails, social, content calendar: app.mp_is_team), the SEO events,
--    the owner leads and pipeline (app.owner_leads_full) and the owner stage board, the town hall (every staff member) and
--    its own Growth page. It lists tasks of its own queue, leads, cars, quick replies and the staff directory, and does no
--    booking, money, fleet or finance action. va_list and va_do refused nothing for a function missing from their lists
--    (a NULL list let any action through): a function not listed is now refused.
-- 3. growth_home (va_read, admin_read): the last 30 days of leads by source and kind, the salespeople and their numbers,
--    each listed car's views, requests, bookings, days and revenue, and the next town hall and Admin weekly call.
-- 4. The academy: the Growth path (academy_paths 'growth') with its own section and quiz, on the path of everyone who holds
--    Growth; a person given Growth later is enrolled at once (7 days before it holds them, as a manager is).
-- 5. Staff alert growth_role_given: the person is told when an Admin gives them Growth (their page and the academy path).
-- No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- replaces every occurrence of each old text in the function's definition; fails when one is missing
create function pg_temp.patch_fn(p_sig regprocedure, p_pairs text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); i int;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if position(p_pairs[i] in d) = 0 then raise exception '5841: the text to change was not found in %: %', p_sig, left(p_pairs[i], 120); end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $$;

-- ================================================================ 1. the function
alter table staff_profiles drop constraint staff_profiles_functions_check;
alter table staff_profiles add constraint staff_profiles_functions_check
  check (cardinality(functions) >= 1 and functions <@ array['cs', 'fleet', 'finance', 'sales', 'growth', 'field']);
comment on column staff_profiles.functions is
  'The staff functions this person holds (0197; growth since 5841): any of cs, fleet, finance, sales, growth, field, in the order given. The source of what they may read and do.';
alter table tasks drop constraint tasks_queue_check;
alter table tasks add constraint tasks_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin'));
alter table task_rules drop constraint task_rules_queue_check;
alter table task_rules add constraint task_rules_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin'));
alter table staff_schedules drop constraint staff_schedules_function_check;
alter table staff_schedules add constraint staff_schedules_function_check check (function in ('cs', 'fleet', 'finance', 'sales', 'growth'));
alter table renter_notes drop constraint renter_notes_author_role_check;
alter table renter_notes add constraint renter_notes_author_role_check check (author_role in ('admin', 'cs', 'sales', 'fleet', 'finance', 'growth'));
alter table hiring_roles drop constraint hiring_roles_va_function_check;
alter table hiring_roles add constraint hiring_roles_va_function_check check (va_function is null or va_function in ('finance', 'fleet', 'cs', 'sales', 'growth'));

select pg_temp.patch_fn('app.admin_invite_account_pre5670(uuid, jsonb)'::regprocedure, array[
  $o$v_fn not in ('finance', 'fleet', 'cs', 'sales')$o$, $n$v_fn not in ('finance', 'fleet', 'cs', 'sales', 'growth')$n$,
  $o$array['cs', 'fleet', 'finance', 'sales', 'field']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth', 'field']$n$,
  $o$array['cs', 'fleet', 'finance', 'sales']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth']$n$]);
select pg_temp.patch_fn('app.staff_set_functions(uuid, jsonb)'::regprocedure, array[
  $o$array['cs', 'fleet', 'finance', 'sales', 'field']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth', 'field']$n$]);
select pg_temp.patch_fn('app.staff_profiles_functions_sync()'::regprocedure, array[
  $o$in ('cs', 'fleet', 'finance', 'sales')$o$, $n$in ('cs', 'fleet', 'finance', 'sales', 'growth')$n$]);
select pg_temp.patch_fn('app.staff_profiles_roles_sync()'::regprocedure, array[
  $o$array['cs', 'fleet', 'finance', 'sales']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth']$n$]);
select pg_temp.patch_fn('app.va_has(text[])'::regprocedure, array[
  $o$array['cs', 'fleet', 'finance', 'sales']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth']$n$]);
select pg_temp.patch_fn('app.user_va_has(uuid, text[])'::regprocedure, array[
  $o$array['cs', 'fleet', 'finance', 'sales']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth']$n$]);
select pg_temp.patch_fn('app.role_kpis(uuid, date)'::regprocedure, array[
  $o$array['cs', 'fleet', 'finance', 'sales']$o$, $n$array['cs', 'fleet', 'finance', 'sales', 'growth']$n$]);
select pg_temp.patch_fn('app.staff_duty_board(timestamp with time zone)'::regprocedure, array[
  $o$f in ('cs', 'fleet', 'finance', 'sales')$o$, $n$f in ('cs', 'fleet', 'finance', 'sales', 'growth')$n$]);
select pg_temp.patch_fn('app.staff_schedule_save(uuid, jsonb)'::regprocedure, array[
  $o$v_fn not in ('cs', 'fleet', 'finance', 'sales')$o$, $n$v_fn not in ('cs', 'fleet', 'finance', 'sales', 'growth')$n$]);
select pg_temp.patch_fn('app.staff_shifts_on(uuid, date)'::regprocedure, array[
  $o$f in ('cs', 'fleet', 'finance', 'sales')$o$, $n$f in ('cs', 'fleet', 'finance', 'sales', 'growth')$n$]);
select pg_temp.patch_fn('app.task_create(uuid, jsonb)'::regprocedure, array[
  $o$v_queue not in ('finance', 'fleet', 'cs', 'sales', 'admin')$o$, $n$v_queue not in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin')$n$,
  $o$finance, fleet, cs, sales or admin$o$, $n$finance, fleet, cs, sales, growth or admin$n$]);
select pg_temp.patch_fn('app.townhall_people(date)'::regprocedure, array[
  $o$when 'sales' then 'Sales' else 'Field' end$o$, $n$when 'sales' then 'Sales' when 'growth' then 'Growth' else 'Field' end$n$]);

-- ================================================================ 2. access
-- a function missing from the lists is refused (a NULL list let it through)
select pg_temp.patch_fn('app.va_list(uuid, text, jsonb)'::regprocedure, array[
  $o$    when 'sales' then array[$o$, $n$    when 'growth' then array['tasks', 'leads', 'vehicles', 'quick_replies', 'staff_directory']
    when 'sales' then array[$n$,
  $o$if not (p_rel = any (v_allowed)) then$o$, $n$if v_allowed is null or not (p_rel = any (v_allowed)) then$n$]);
select pg_temp.patch_fn('app.va_do_pre0071(uuid, text, jsonb)'::regprocedure, array[
  $o$if not (p_action = any (v_allowed)) then$o$, $n$if v_allowed is null or not (p_action = any (v_allowed)) then$n$]);
-- the Marketing tab (ads, SEO, emails, social, the content calendar), the SEO events, the owner leads and stage board
select pg_temp.patch_fn('app.mp_is_team(uuid)'::regprocedure, array[
  $o$app.user_va_has(p_by, 'sales')$o$, $n$app.user_va_has(p_by, 'sales', 'growth')$n$]);
select pg_temp.patch_fn('app.door_pre2100(uuid, text, text, text, jsonb)'::regprocedure, array[
  $o$app.user_va_has(p_user, variadic array['sales'])$o$, $n$app.user_va_has(p_user, variadic array['sales', 'growth'])$n$]);
select pg_temp.patch_fn('app.owner_leads_full(uuid)'::regprocedure, array[
  $o$app.user_va_has(p_user, 'cs')$o$, $n$app.user_va_has(p_user, 'cs', 'growth')$n$]);
select pg_temp.patch_fn('app.owner_stage_board(uuid, jsonb)'::regprocedure, array[
  $o$app.user_va_has(p_by, 'cs', 'fleet')$o$, $n$app.user_va_has(p_by, 'cs', 'fleet', 'growth')$n$]);

-- ================================================================ 3. the Growth page
create function app.growth_home(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from timestamptz := now() - interval '30 days';
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'growth')) then
    raise exception 'The Growth page is for the Growth operator and Admins' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'since', v_from,
    'leads', jsonb_build_object(
      'new_30', (select count(*) from leads l where l.created_at >= v_from and l.merged_into is null),
      'open', (select count(*) from leads l where l.handled_at is null and l.merged_into is null and l.do_not_contact_at is null and l.status not in ('converted', 'closed', 'spam')),
      'won_30', (select count(*) from leads l where l.created_at >= v_from and l.won_booking_id is not null),
      'by_source', (select coalesce(jsonb_agg(jsonb_build_object('source', x.s, 'n', x.n) order by x.n desc, x.s), '[]'::jsonb)
                      from (select coalesce(nullif(btrim(l.utm_source), ''), nullif(btrim(l.source), ''), 'direct') s, count(*) n
                              from leads l where l.created_at >= v_from and l.merged_into is null group by 1 order by 2 desc limit 8) x),
      'by_kind', (select coalesce(jsonb_agg(jsonb_build_object('kind', x.k, 'n', x.n) order by x.n desc, x.k), '[]'::jsonb)
                    from (select l.kind k, count(*) n from leads l where l.created_at >= v_from and l.merged_into is null group by 1) x)),
    'sales_team', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', sp.user_id, 'name', u.full_name, 'mode', sp.sales_work_mode,
        'open_leads', (select count(*) from leads l where l.assigned_to = sp.user_id and l.handled_at is null and l.merged_into is null),
        'offers_30', (select count(*) from booking_events e where e.actor_user_id = sp.user_id and e.kind = 'offer_sent' and e.created_at >= v_from),
        'bookings_30', (select count(*) from bookings b where b.sales_staff_id = sp.user_id and b.booked_at >= v_from and app.booking_status_booked(b.status)))
        order by u.full_name), '[]'::jsonb)
        from staff_profiles sp join users u on u.id = sp.user_id
       where sp.is_active and u.status = 'active' and 'sales' = any (sp.functions) and not coalesce(u.is_test, false)),
    'cars', (select coalesce(jsonb_agg(c order by (c ->> 'views_30')::int desc, c ->> 'name'), '[]'::jsonb) from (
        select jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'fleet_number', v.fleet_number, 'status', v.status,
          'views_30', (select count(*) from visitor_events e where e.vehicle_id = v.id and e.kind = 'car_view' and e.at >= v_from),
          'requests_30', (select count(*) from bookings b where b.vehicle_id = v.id and b.created_at >= v_from and b.booking_type <> 'owner'),
          'bookings_30', (select count(*) from bookings b where b.vehicle_id = v.id and b.booked_at >= v_from and app.booking_status_booked(b.status) and b.booking_type <> 'owner'),
          'days_30', (select coalesce(sum(greatest(0, extract(epoch from (least(b.return_at, now()) - greatest(b.pickup_at, v_from))) / 86400)), 0)::numeric(6,1)
                        from bookings b where b.vehicle_id = v.id and b.status in ('on_rent', 'returned', 'closed') and b.pickup_at < now() and b.return_at > v_from and b.booking_type <> 'owner'),
          'revenue_30_cents', (select coalesce(sum(s.rental_charge_cents), 0) from booking_splits s join bookings b on b.id = s.booking_id
                                 where s.vehicle_id = v.id and s.status <> 'reversed' and b.pickup_at >= v_from and b.pickup_at < now())) c
          from vehicles v
         where v.retired_at is null and not coalesce(v.is_sample, false) and v.status in ('available', 'on_rent', 'cleaning')) x),
    'townhall', (select jsonb_build_object('meeting_at', m.meeting_at) from townhall_meetings m
                  where m.meeting_at > now() and m.closed_at is null and not coalesce(m.not_held, false) order by m.meeting_at limit 1),
    'admin_call', (select jsonb_build_object('call_at', d.call_at, 'deck_built', d.built_at is not null) from admin_call_decks d
                    where d.call_at > now() order by d.call_at limit 1));
end $$;
comment on function app.growth_home(uuid, jsonb) is 'The Growth page (5841, REQ-682): leads of the last 30 days by source and kind, the salespeople and their numbers, each car''s views, requests, bookings, days and revenue, and the next town hall and Admin weekly call. Growth and Admins only.';

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5841;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('va_read', 'admin_read') and p_name = 'growth_home' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.growth_home(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5841(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5841(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 4. the academy
alter table academy_paths drop constraint academy_paths_code_check;
alter table academy_paths add constraint academy_paths_code_check
  check (code in ('cs', 'fleet', 'finance', 'sales_in_person', 'sales_remote', 'field', 'admin', 'renter_side', 'manager', 'growth'));
insert into academy_paths (code, title, blurb, sort, core_count) values
  ('growth', 'Growth operator', 'Marketing, ads, SEO and leads; the salespeople; the town hall and the Admin weekly call; and each car''s numbers.', 10, 0)
on conflict (code) do update set title = excluded.title, blurb = excluded.blurb;
insert into academy_sections (slug, title, blurb, guide_refs) values ('growth-operator', 'Growth: leads, salespeople, marketing and each car''s numbers',
  'Your Growth page each morning, where leads come from, helping the salespeople, the Marketing tab, the town hall and the Admin weekly call, and what each car''s numbers mean.', array['va/growth']::text[])
on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, guide_refs = excluded.guide_refs, updated_at = now();
insert into academy_path_sections (path_code, section_id, sort) select 'growth', id, 1 from academy_sections where slug = 'growth-operator' on conflict do nothing;
insert into academy_lessons (section_id, sort, title, scenes) values
 ((select id from academy_sections where slug = 'growth-operator'), 1, 'Your Growth page',
  '[{"caption":"Start each day on Growth","say":"Your Growth page shows the last 30 days: new and open leads, where they came from, each salesperson''s numbers and each car''s views, requests, bookings and revenue.","visual":{"kind":"list","heading":"On your Growth page","items":["Leads: new, open and won","Where leads came from","Each salesperson''s numbers","Each car: views, requests, bookings"]}},{"caption":"Find the gaps","say":"A source that sends many leads but no bookings needs a better follow-up. A car with views but no requests needs better photos or a better price: tell an Admin.","visual":{"kind":"steps","heading":"Read the numbers","items":["Many leads, no bookings: check the follow-up","Views, no requests: photos or price","No views: post the car on Marketing"]}}]'::jsonb),
 ((select id from academy_sections where slug = 'growth-operator'), 2, 'Salespeople and leads',
  '[{"caption":"Help the salespeople","say":"Each salesperson''s open leads, offers sent and bookings show on your Growth page. Coach the one who is stuck; give the open leads to the one with room. Commissions and pay stay with Finance and the Admins.","visual":{"kind":"dodont","heading":"Managing the salespeople","alt":"Do and do not pairs for managing salespeople","pairs":[{"do":"Coach the one who is stuck","dont":"Promise a commission"},{"do":"Ask an Admin to move leads","dont":"Change a booking or a price"}]}},{"caption":"Consent first","say":"Owner recruitment messages go only to people whose consent is in the log, and an unsubscribe is honoured at once. Phone a private seller first and record their yes.","visual":{"kind":"rule","heading":"The anti-spam law","text":"No email or text without consent in the log. An unsubscribe stops everything at once.","tone":"warn"}}]'::jsonb),
 ((select id from academy_sections where slug = 'growth-operator'), 3, 'Town hall and the Admin weekly call',
  '[{"caption":"The weekly meetings","say":"The next town hall and the next Admin weekly call show on your Growth page. Before each, check the numbers on your page and bring one win and one problem with a fix.","visual":{"kind":"steps","heading":"Before the meeting","items":["Read your Growth page","One win, one problem","A fix for the problem"]}}]'::jsonb)
on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes, updated_at = now();
insert into academy_questions (section_id, sort, prompt, options, answer, explain) values
 ((select id from academy_sections where slug = 'growth-operator'), 1, 'A car has many views but no requests. What do you do?',
  '["Nothing","Tell an Admin: its photos or price need work","Delete the car","Lower the price yourself"]'::jsonb, 1, 'Views without requests point to the photos or the price; an Admin changes them.'),
 ((select id from academy_sections where slug = 'growth-operator'), 2, 'May you email an owner lead who has no consent in the log?',
  '["Yes, once","No: phone a private seller first and record their yes","Yes, if it is short","Only on weekends"]'::jsonb, 1, 'No message goes without consent in the log.'),
 ((select id from academy_sections where slug = 'growth-operator'), 3, 'A salesperson has ten open leads and no bookings this month. What do you do first?',
  '["Remove their access","Coach them: look at their follow-ups together","Pay them less","Ignore it"]'::jsonb, 1, 'Coach first; an Admin moves leads when needed.'),
 ((select id from academy_sections where slug = 'growth-operator'), 4, 'Who changes a salesperson''s commission or pay?',
  '["The Growth operator","Finance and the Admins","The salesperson","Nobody"]'::jsonb, 1, 'Money stays with Finance and the Admins.'),
 ((select id from academy_sections where slug = 'growth-operator'), 5, 'What do you bring to the Admin weekly call?',
  '["Nothing","One win and one problem with a fix, from your Growth page","Every lead by name","A new price list"]'::jsonb, 1, 'One win, one problem and a fix.')
on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain, updated_at = now();

-- the See it lesson (generated: node supabase/seed/4200_gen_academy.mjs --line growth-operator; the generator's --check finds it here)
insert into academy_lessons (section_id, sort, title, scenes) select s.id, coalesce((select max(l.sort) from academy_lessons l where l.section_id = s.id), 0) + 1, 'See it', '[{"caption":"See it: a Growth week","say":"Open Growth: read each car''s views and bookings, follow up the leads, check the salespeople, then bring the numbers to the Admin call.","visual":{"kind":"flow","heading":"A Growth week","alt":"A Growth week: Each car: views and bookings, then Leads followed up, then Salespeople checked, then The town hall and Admin call.","steps":[{"icon":"gauge","label":"Each car: views and bookings"},{"icon":"userPlus","label":"Leads followed up"},{"icon":"phone","label":"Salespeople checked"},{"icon":"calendar","label":"The town hall and Admin call"}]}}]'::jsonb
  from academy_sections s where s.slug = 'growth-operator' and not exists (select 1 from academy_lessons l where l.section_id = s.id and l.title = 'See it');

alter function app.academy_paths_of(uuid) rename to academy_paths_of_pre5841;
create function app.academy_paths_of(p_user uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active and 'growth' = any (sp.functions))
              then (select array_agg(distinct x order by x) from unnest(coalesce(app.academy_paths_of_pre5841(p_user), '{}') || array['growth']) x)
              else app.academy_paths_of_pre5841(p_user) end
$$;
select pg_temp.copy_grants('app.academy_paths_of(uuid)'::regprocedure, 'app.academy_paths_of_pre5841(uuid)'::regprocedure);

-- ================================================================ 5. given Growth: enrolled, and told
insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort) values
  ('growth_role_given', 'You are the Growth operator', 'Staff', '{assigned}', 'normal', 'alerts', true, true, 'An Admin gave you the Growth function: your Growth page and the Growth academy path.', 134)
on conflict (rule) do nothing;

create function app.staff_growth_given() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if 'growth' = any (new.functions) and (tg_op = 'INSERT' or not 'growth' = any (old.functions)) then
    insert into academy_enrollments (user_id, path_code, gate, lock_from, source, enrolled_by)
    values (new.user_id, 'growth', true, now() + interval '7 days', 'admin', app.uid())
    on conflict (user_id, path_code) do nothing;
    perform app.staff_alert('growth_role_given', 'user', new.user_id, 'growth:' || new.user_id::text, 'You are the Growth operator',
      'Your Growth page shows leads, the salespeople, each car''s numbers and the next town hall and Admin weekly call. Start the Growth path in the academy.',
      jsonb_build_object('assigned_to', new.user_id, 'path_staff', '/staff/growth'));
  end if;
  return null;
end $$;
create trigger staff_profiles_growth_given after insert or update of functions on staff_profiles
  for each row execute function app.staff_growth_given();

revoke all on function app.growth_home(uuid, jsonb), app.staff_growth_given() from public, anon, authenticated;
grant execute on function app.growth_home(uuid, jsonb), app.staff_growth_given() to service_role;

-- ================================================================ 6. the guide chapter (the academy section's guide_refs)
select app.guide_release_section('va', 'growth', 'chapter', 'my-team', null, 'Growth (Growth operator)', 'Leads, the salespeople, marketing and each car''s numbers.',
  'The Growth operator looks after marketing, ads, SEO and the leads, helps the salespeople, prepares the town hall and the Admin weekly call, and reviews each car''s numbers. An Admin gives you the Growth function on your staff record; you then have **Growth** in the menu and the Growth path in the academy.

## Your Growth page

1. Open **Growth**. The tiles show the new, open and won leads of the last 30 days and the next town hall and Admin weekly call.
2. **Where leads came from** and **Leads by kind** show which channels bring leads.
3. **Salespeople** shows each salesperson''s open leads, offers sent and bookings.
4. **Each car** shows its views, requests, bookings, days rented and rental revenue.

> Good to know: A car with views but no requests needs better photos or a better price: tell an Admin. A car with no views needs to be posted on **Marketing**.

## Your other pages

1. **Marketing**: ads, SEO, the marketing emails, social posts and the content calendar.
2. **Owners** > **Owner pipeline**: the owners on their way to listing a car.
3. **Me** > **Townhall**: the weekly town hall.

> Good to know: Growth does no booking, payment or pricing work. Commissions and pay stay with Finance and the Admins. Owner recruitment messages go only with consent in the log.',
  '<p class="gd-p">The Growth operator looks after marketing, ads, SEO and the leads, helps the salespeople, prepares the town hall and the Admin weekly call, and reviews each car&#39;s numbers. An Admin gives you the Growth function on your staff record; you then have <b class="gd-ui">Growth</b> in the menu and the Growth path in the academy.</p><section class="gd-task" id="growth-your-growth-page" data-gd-task><h2 class="gd-h2">Your Growth page</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Growth</b>. The tiles show the new, open and won leads of the last 30 days and the next town hall and Admin weekly call.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Where leads came from</b> and <b class="gd-ui">Leads by kind</b> show which channels bring leads.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Salespeople</b> shows each salesperson&#39;s open leads, offers sent and bookings.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Each car</b> shows its views, requests, bookings, days rented and rental revenue.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A car with views but no requests needs better photos or a better price: tell an Admin. A car with no views needs to be posted on <b class="gd-ui">Marketing</b>.</div></aside></section><section class="gd-task" id="growth-your-other-pages" data-gd-task><h2 class="gd-h2">Your other pages</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Marketing</b>: ads, SEO, the marketing emails, social posts and the content calendar.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Owners</b> &gt; <b class="gd-ui">Owner pipeline</b>: the owners on their way to listing a car.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Me</b> &gt; <b class="gd-ui">Townhall</b>: the weekly town hall.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Growth does no booking, payment or pricing work. Commissions and pay stay with Finance and the Admins. Owner recruitment messages go only with consent in the log.</div></aside></section>');
