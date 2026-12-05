-- 99: migrations 5675 and 5852 (REQ-483, part 2): the Admin plans next week's field shifts by hand. A draft slot and the people put on it
-- are invisible to staff until Publish; Publish sends ONE notice per person; the old switches make nothing; an Admin or
-- Fleet (the schedule rights) plans, nobody else.
-- Fixtures "s483p".
select test.suite('99 req483 plan week (5675, 5852)');
select test.mk_user('s483p_admin', 'admin');
select test.mk_user('s483p_a', 'field', null, 'driver');
select test.mk_user('s483p_b', 'field', null, 'driver');
select test.mk_user('s483p_c', 'field', null, 'driver');
select test.mk_user('s483p_fleet', 'va', 'fleet');
select test.mk_user('s483p_cs', 'va', 'cs');
update staff_profiles set started_on = app.today() - 200 where user_id in (test.id('s483p_a'), test.id('s483p_b'), test.id('s483p_c'));
update program_settings set field_shifts_manual = true, field_slots_auto = true, academy_gate = false, staff_agreement_gate = false, field_jobs_auto_assign = 'least_busy';
update app_events set processed_at = now() where processed_at is null;
create temp table s483p_w as select app.shift_plan_week(now()) as w;
grant select on s483p_w to public;
-- slots other files left in next week would take the jobs of this file's days: clear that week first
update field_jobs set shift_slot_id = null where shift_slot_id in (select id from field_shift_slots where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto');
delete from shift_claims where slot_id in (select id from field_shift_slots where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto');
delete from field_shift_offers where plan_id in (select id from field_shift_plans where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto') or target_plan in (select id from field_shift_plans where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto');
delete from field_shift_plans where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto';
delete from field_shift_slots where starts_at >= ((select w from s483p_w))::timestamp at time zone 'America/Toronto' and starts_at < ((select w from s483p_w) + 7)::timestamp at time zone 'America/Toronto';
create function test.s483p_at(p_day integer, p_hour integer) returns timestamptz language sql stable as $$
  select (((select w from s483p_w) + p_day)::text || ' ' || lpad(p_hour::text, 2, '0') || ':00')::timestamp at time zone 'America/Toronto' $$;
create function test.s483p_do(p_who text, p_name text, p_args jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_who), 'aal2', 'admin_do', p_name, p_args) $$;
create function test.s483p_mine(p_who text) returns bigint language sql stable as $$
  select jsonb_array_length(app.field_my_shifts(test.id(p_who)) -> 'mine') $$;

select test.eq('next week starts on a Monday', extract(isodow from (select w from s483p_w))::int, 1);
select test.ok('next week is after today', (select w from s483p_w) > app.local_date(now()));

-- slots other files left would route this file's job: take them out of the way first
update field_shift_slots set cancelled_at = now(), cancelled_by = test.id('s483p_admin') where cancelled_at is null;
update field_shift_plans set cancelled_at = now(), cancelled_by = test.id('s483p_admin') where cancelled_at is null;
-- a pickup that week needs field staff
select test.mk_owner('s483p_owner');
select test.mk_vehicle('S483PCAR', 's483p_owner', 'managed', 45000, 2500, 3500, date '2026-08-01');
insert into field_jobs (id, kind, vehicle_id, scheduled_at, status) values (test.id('s483p_job'), 'handover', test.id('vehicle:S483PCAR'), test.s483p_at(2, 11), 'scheduled');

-- Admin only
select test.throws('a field person cannot read the plan', format($$select app.door(%L, 'aal2', 'admin_read', 'shift_plan', '{}'::jsonb)$$, test.id('s483p_a')), 'Admin');
select test.throws('a field person cannot add a shift', format($$select app.door(%L, 'aal2', 'admin_do', 'shift_plan_add', %L::jsonb)$$, test.id('s483p_a'),
  jsonb_build_object('starts_at', test.s483p_at(2, 9), 'ends_at', test.s483p_at(2, 17), 'capacity', 1)), 'Admin');

select test.throws('customer service cannot read the plan', format($$select app.door(%L, 'aal2', 'ops_read', 'shift_plan', '{}'::jsonb)$$, test.id('s483p_cs')), 'Fleet');
select test.ok('Fleet reads the same plan through the staff door', (app.door(test.id('s483p_fleet'), 'aal2', 'ops_read', 'shift_plan', '{}'::jsonb) ->> 'week_start') = (select w from s483p_w)::text);

-- the plan lists the pickup, with no shift yet
create temp table s483p_read0 as select app.door(test.id('s483p_admin'), 'aal2', 'admin_read', 'shift_plan', '{}'::jsonb) as r;
grant select on s483p_read0 to public;
select test.eq('the read lists the pickup with no shift on it', (select count(*) from s483p_read0, jsonb_array_elements(r -> 'jobs') j where j ->> 'id' = test.id('s483p_job')::text and j ->> 'slot_id' is null), 1::bigint);
select test.eq('the read lists the job among those with no shift', (select count(*) from s483p_read0, jsonb_array_elements_text(r -> 'no_shift') j where j = test.id('s483p_job')::text), 1::bigint);

-- the old switches on: nothing is made by itself
create temp table s483p_before as select (select count(*) from field_shift_slots) slots, (select count(*) from field_shift_plans) plans;
grant select on s483p_before to public;
select app.job_field_shift_plan(now());
select test.eq('with field_slots_auto on, no slot is made by itself', (select count(*) from field_shift_slots) - (select slots from s483p_before), 0::bigint);

-- Admin adds two shifts (drafts) and puts A and B on the first, A also on the second
select test.s483p_do('s483p_admin', 'shift_plan_add', jsonb_build_object('starts_at', test.s483p_at(2, 9), 'ends_at', test.s483p_at(2, 17), 'capacity', 2, 'week_start', (select w from s483p_w)));
select app.door(test.id('s483p_fleet'), 'aal2', 'ops_do', 'shift_plan_add', jsonb_build_object('starts_at', test.s483p_at(3, 9), 'ends_at', test.s483p_at(3, 17), 'capacity', 1));
select test.eq('both slots are drafts', (select count(*) from field_shift_slots where published_at is null and starts_at >= test.s483p_at(0, 0) and starts_at < test.s483p_at(7, 0)), 2::bigint);
select test.throws('a day outside the week is refused', format($$select test.s483p_do('s483p_admin', 'shift_plan_add', %L::jsonb)$$,
  jsonb_build_object('starts_at', test.s483p_at(9, 9), 'ends_at', test.s483p_at(9, 17), 'week_start', (select w from s483p_w))), 'not in the week');
create temp table s483p_slot as select (select id from field_shift_slots where starts_at = test.s483p_at(2, 9)) d1, (select id from field_shift_slots where starts_at = test.s483p_at(3, 9)) d2;
grant select on s483p_slot to public;
select test.s483p_do('s483p_admin', 'shift_plan_assign', jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_a')));
select test.s483p_do('s483p_admin', 'shift_plan_assign', jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_b')));
select test.s483p_do('s483p_admin', 'shift_plan_assign', jsonb_build_object('slot_id', (select d2 from s483p_slot), 'staff_id', test.id('s483p_a')));
select test.throws('a full shift is refused', format($$select test.s483p_do('s483p_admin', 'shift_plan_assign', %L::jsonb)$$, jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_c'))), 'full');
select test.throws('the same person twice is refused', format($$select test.s483p_do('s483p_admin', 'shift_plan_assign', %L::jsonb)$$, jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_a'))), 'already on');
select test.throws('a person with a pending resignation is refused', format($$select test.s483p_do('s483p_admin', 'shift_plan_assign', %L::jsonb)$$, jsonb_build_object('slot_id', (select d2 from s483p_slot), 'staff_id', test.id('s483p_admin'))), 'field staff');

-- before Publish: staff see nothing
select test.eq('A sees no shift before Publish', test.s483p_mine('s483p_a'), 0::bigint);
select test.eq('B sees no shift before Publish', test.s483p_mine('s483p_b'), 0::bigint);
select test.eq('no shift plan row exists for a draft', (select count(*) from field_shift_plans where slot_id in ((select d1 from s483p_slot), (select d2 from s483p_slot))), 0::bigint);
select test.eq('staff see no open shift to claim', jsonb_array_length(app.field_my_shifts(test.id('s483p_c')) -> 'open'), 0);
select test.ok('the job is not moved onto a draft slot', (select shift_slot_id is null or shift_slot_id not in ((select d1 from s483p_slot), (select d2 from s483p_slot)) from field_jobs where id = test.id('s483p_job')));
select test.eq('the calendar of A shows nothing', (select count(*) from app.staff_calendar_events(now()) e where e::text like '%' || (select d1 from s483p_slot)::text || '%'), 0::bigint);
select test.eq('no notice before Publish', (select count(*) from app_events where payload ->> 'rule' = 'shift_plan_published'), 0::bigint);
select test.ok('the Admin read shows the drafts with their people', (select exists (select 1 from jsonb_array_elements(r -> 'slots') s where s ->> 'id' = (select d1 from s483p_slot)::text and not (s ->> 'published')::boolean and (s -> 'people' -> 0 ->> 'draft')::boolean) and (r #>> '{state,published}') = 'false'
  from (select app.door(test.id('s483p_admin'), 'aal2', 'admin_read', 'shift_plan', jsonb_build_object('week_start', (select w from s483p_w))) r) x));

-- the Admin call deck step, not done yet
select app.admin_call_build(app.admin_call_next(now()), test.id('s483p_admin'));
select test.ok('the deck has the step "Plan next week''s shifts" linking to the planner', exists (
  select 1 from jsonb_array_elements(app.admin_call_slides(now())) x where x ->> 'key' = 'plan_week' and x ->> 'title' = 'Plan next week''s shifts' and x ->> 'href' = '/admin/field-jobs/plan'));
select test.ok('the old claims slide is gone', not exists (select 1 from jsonb_array_elements(app.admin_call_slides(now())) x where x ->> 'key' = 'shifts'));
select test.eq('the step is not done before Publish', (select (s ->> 'done') from jsonb_array_elements(app.door(test.id('s483p_admin'), 'aal2', 'admin_read', 'admin_call', '{}'::jsonb) #> '{deck,slides}') s where s ->> 'key' = 'plan_week'), 'false');

-- Publish
create temp table s483p_pub as select app.door(test.id('s483p_admin'), 'aal2', 'admin_do', 'shift_plan_publish', jsonb_build_object('week_start', (select w from s483p_w))) r;
grant select on s483p_pub to public;
select test.eq('Publish published both slots and booked three places', (select (r ->> 'published_slots') || '/' || (r ->> 'booked') || '/' || (r ->> 'notified') from s483p_pub), '2/3/2');
select test.eq('A sees both shifts after Publish', test.s483p_mine('s483p_a'), 2::bigint);
select test.eq('B sees one shift after Publish', test.s483p_mine('s483p_b'), 1::bigint);
select test.eq('C was not put on a shift', test.s483p_mine('s483p_c'), 0::bigint);
select test.eq('ONE notice for A, listing both shifts', (select count(*) from app_events where payload ->> 'rule' = 'shift_plan_published' and payload::text like '%' || test.id('s483p_a')::text || '%'), 1::bigint);
select test.eq('ONE notice for B', (select count(*) from app_events where payload ->> 'rule' = 'shift_plan_published' and payload::text like '%' || test.id('s483p_b')::text || '%'), 1::bigint);
select test.eq('the draft rows are gone', (select count(*) from field_shift_plan_drafts), 0::bigint);
select test.eq('the job now sits on the published shift of its day', (select shift_slot_id::text from field_jobs where id = test.id('s483p_job')), (select d1::text from s483p_slot));
select test.eq('the step is done once next week is published', (select (s ->> 'done') from jsonb_array_elements(app.door(test.id('s483p_admin'), 'aal2', 'admin_read', 'admin_call', '{}'::jsonb) #> '{deck,slides}') s where s ->> 'key' = 'plan_week'), 'true');

-- Publish twice: nobody is told again; a new shift for C notifies C only
select test.s483p_do('s483p_admin', 'shift_plan_publish', jsonb_build_object('week_start', (select w from s483p_w)));
select test.eq('a second Publish with no change sends nothing new', (select count(*) from app_events where payload ->> 'rule' = 'shift_plan_published'), 2::bigint);
select test.s483p_do('s483p_admin', 'shift_plan_add', jsonb_build_object('starts_at', test.s483p_at(4, 9), 'ends_at', test.s483p_at(4, 17), 'capacity', 1));
select test.s483p_do('s483p_admin', 'shift_plan_assign', jsonb_build_object('slot_id', (select id from field_shift_slots where starts_at = test.s483p_at(4, 9)), 'staff_id', test.id('s483p_c')));
select test.eq('a new draft on a published week is still hidden', test.s483p_mine('s483p_c'), 0::bigint);
select test.s483p_do('s483p_admin', 'shift_plan_publish', jsonb_build_object('week_start', (select w from s483p_w)));
select test.eq('C sees the new shift after the second Publish', test.s483p_mine('s483p_c'), 1::bigint);
select test.eq('only C got a new notice', (select count(*) from app_events where payload ->> 'rule' = 'shift_plan_published'), 3::bigint);

-- unassign: a published shift is cancelled
select test.s483p_do('s483p_admin', 'shift_plan_unassign', jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_b')));
select test.eq('B is off the shift', test.s483p_mine('s483p_b'), 0::bigint);
select test.throws('a person who is not on the shift cannot be taken off', format($$select test.s483p_do('s483p_admin', 'shift_plan_unassign', %L::jsonb)$$, jsonb_build_object('slot_id', (select d1 from s483p_slot), 'staff_id', test.id('s483p_b'))), 'not on this shift');

-- the old switches: with the automatic switches on and the manual switch on, a person still cannot take a shift
select test.throws('a person cannot take a published slot for themselves', format($$select app.field_shift_book(%L, %L, %L)$$, test.id('s483p_b'), (select d1 from s483p_slot), test.id('s483p_b')), 'planned by an Admin');
update program_settings set field_slots_auto = false;

-- review fixes: the publisher on the plan is booked (no self-booking guard at Publish); a person the booking refuses stays
-- staged with the reason; the calendar feeds show a draft slot only to the planners
-- the lead runs Fleet (the schedule rights) and is field staff too
select test.mk_user('s483p_lead', 'va', 'fleet');
insert into user_roles (user_id, role) values (test.id('s483p_lead'), 'field');
update staff_profiles set functions = array(select distinct unnest(functions || array['field'])), field_function = 'driver' where user_id = test.id('s483p_lead');
create function test.s483p_ops(p_name text, p_args jsonb) returns jsonb language sql as $$ select app.door(test.id('s483p_lead'), 'aal2', 'ops_do', p_name, p_args) $$;
select test.mk_user('s483p_d', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200 where user_id in (test.id('s483p_lead'), test.id('s483p_d'));
select test.s483p_ops('shift_plan_add', jsonb_build_object('starts_at', test.s483p_at(5, 9), 'ends_at', test.s483p_at(5, 17), 'capacity', 2, 'week_start', (select w from s483p_w)));
create temp table s483p_s5 as select (select id from field_shift_slots where starts_at = test.s483p_at(5, 9) and cancelled_at is null) id;
grant select on s483p_s5 to public;
select test.s483p_ops('shift_plan_assign', jsonb_build_object('slot_id', (select id from s483p_s5), 'staff_id', test.id('s483p_lead')));
select test.s483p_ops('shift_plan_assign', jsonb_build_object('slot_id', (select id from s483p_s5), 'staff_id', test.id('s483p_d')));
insert into shift_feeds (user_id, scope, token) values (test.id('s483p_admin'), 'all', encode(sha256('s483p_admin_all'), 'hex')), (test.id('s483p_d'), 'mine', encode(sha256('s483p_d_mine'), 'hex'));
select test.ok('the Admin''s feed of every shift shows the draft slot (an Admin plans shifts)',
  app.shift_feed_ics(encode(sha256('s483p_admin_all'), 'hex')) like '%UID:shift-' || (select id from s483p_s5) || '@%');
select test.eq('the staged person''s own feed shows no shift before Publish',
  (select count(*) from regexp_matches(app.shift_feed_ics(encode(sha256('s483p_d_mine'), 'hex')), 'UID:shift-', 'g')), 0::bigint);
select test.eq('the draft slot is not visible to field staff through the table',
  (select count(*) from field_shift_slots s where s.id = (select id from s483p_s5) and s.published_at is not null), 0::bigint);
update staff_profiles set is_active = false where user_id = test.id('s483p_d');
create temp table s483p_pub2 as select test.s483p_ops('shift_plan_publish', jsonb_build_object('week_start', (select w from s483p_w))) r;
grant select on s483p_pub2 to public;
select test.eq('the publisher on the plan is booked; the person who is no longer field staff is skipped with the reason',
  (select (r ->> 'booked') || '/' || jsonb_array_length(r -> 'skipped') || '/' || (r #>> '{skipped,0,staff_id}') from s483p_pub2), '1/1/' || test.id('s483p_d'));
select test.ok('the skipped reason is the booking''s own words', (select r #>> '{skipped,0,why}' from s483p_pub2) like '%active field staff%');
select test.eq('the publisher sees their own shift', (select count(*) from field_shift_plans where staff_id = test.id('s483p_lead') and slot_id = (select id from s483p_s5) and cancelled_at is null), 1::bigint);
select test.ok('the planner shows the skipped person still staged, with the reason',
  exists (select 1 from jsonb_array_elements(app.door(test.id('s483p_admin'), 'aal2', 'admin_read', 'shift_plan', jsonb_build_object('week_start', (select w from s483p_w))) -> 'slots') s,
                jsonb_array_elements(s -> 'people') x
           where s ->> 'id' = (select id from s483p_s5)::text and x ->> 'staff_id' = test.id('s483p_d')::text and (x ->> 'draft')::boolean and x ->> 'skipped_why' like '%active field staff%'));
select test.eq('the week is not fully published while someone is staged', (select app.shift_plan_state((select w from s483p_w)) ->> 'published'), 'false');
update staff_profiles set is_active = true where user_id = test.id('s483p_d');
select test.s483p_ops('shift_plan_publish', jsonb_build_object('week_start', (select w from s483p_w)));
select test.eq('fixed and published again: the person is booked and their feed shows the shift',
  (select count(*) from regexp_matches(app.shift_feed_ics(encode(sha256('s483p_d_mine'), 'hex')), 'UID:shift-', 'g')), 1::bigint);
select test.s483p_do('s483p_admin', 'shift_plan_add', jsonb_build_object('starts_at', test.s483p_at(15, 9), 'ends_at', test.s483p_at(15, 17), 'capacity', 1));
update field_shift_slots set cancelled_at = now(), cancelled_by = test.id('s483p_admin') where starts_at = test.s483p_at(15, 9);
select test.eq('a week with only cancelled shifts counts no slot and nothing waiting',
  (select x ->> 'slots' || '/' || (x ->> 'drafts') || '/' || (x ->> 'published') from (select app.shift_plan_state((select w from s483p_w) + 14) x) y), '0/0/false');
