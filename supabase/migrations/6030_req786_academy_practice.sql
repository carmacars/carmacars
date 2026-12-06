-- 6030 (REQ-786, Dec 6): hands-on practice runs in the academy. The owner: "they should go through the process of doing a dummy
-- offer or a dummy booking so that they know what it looks like. And obviously it shouldn't result in any real information being
-- submitted to our database" and "Different staff members will have to have different dummy or practice walkthroughs ... not
-- everybody learns by quizzes. Some people learn by actually just doing."
--   1. academy_practice_runs: the runs and the paths that need them (the same codes and paths as
--      web/src/features/academy/practice/runs.ts; practice.test.ts checks the two lists match). The run itself (its screens,
--      sample data and checks) lives in the web code and never calls the database.
--   2. academy_practice_done: the one row a person's run writes when they finish it (how, mistakes, seconds). Nothing else.
--   3. app.academy_done (what opens the portal: the gate, the onboarding steps, the leads gate, Welcome) also needs every run of
--      the person's paths. Staff who had passed the academy before 6030 are marked practice_exempt here and are not held.
--      Admins hold no practice path (the Admin path has none), so Admins and the role agents (Admin accounts; agent --academy
--      takes the section quizzes only, app.agent_academy) are never held by it.
--   4. The door: ops_read academy_practice; ops_do academy_practice_done {run, mode, mistakes, seconds}. The academy home, Welcome
--      and the Admin gate state carry the runs. A finished run refreshes onboarding (as a passed quiz does) and tells Admin
--      (staff alert academy_progress, the quiz-passed alert's rule).
-- No applied migration is edited: academy_done, academy_home, academy_gate_state and staff_welcome are wrapped (renamed _pre6030).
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

-- ================================================================ 1. the runs
create table academy_practice_runs (
  code  text primary key check (code ~ '^[a-z_]{2,20}$'),
  title text not null,
  paths text[] not null check (cardinality(paths) > 0),
  sort  int not null
);
comment on table academy_practice_runs is 'REQ-786 (6030): the academy''s practice runs and the paths that need them. The screens are in web/src/features/academy/practice/runs.ts (same codes).';
insert into academy_practice_runs (code, title, paths, sort) values
  ('offer',   'Send an offer',               array['cs', 'sales_in_person', 'sales_remote'], 1),
  ('request', 'Answer a booking request',    array['cs', 'sales_in_person', 'sales_remote'], 2),
  ('rental',  'Add a rental',                array['cs', 'sales_in_person', 'sales_remote', 'field'], 3),
  ('lead',    'Follow up a lead',            array['cs', 'sales_in_person', 'sales_remote', 'growth'], 4),
  ('pickup',  'Pickup handover (Check in)',  array['field', 'fleet'], 5),
  ('return',  'Return handover (Check out)', array['field', 'fleet'], 6),
  ('expense', 'Log a field expense',         array['field'], 7),
  ('payment', 'Record an e-Transfer',        array['finance'], 8),
  ('deposit', 'Review a deposit',            array['finance', 'fleet'], 9),
  ('approve', 'Approve field expenses',      array['finance'], 10),
  ('service', 'Car maintenance',             array['fleet'], 11),
  -- REQ-794 (Dec 6): the job, both sides (renter phone and staff portal): a booking per coverage type, then the work after it
  ('book_card',     'A booking with credit card coverage', array['cs', 'sales_in_person', 'sales_remote'], 12),
  ('book_opcf',     'A booking with OPCF 27',              array['cs', 'sales_in_person', 'sales_remote'], 13),
  ('book_plan',     'A booking with the Protection Plan',  array['cs', 'sales_in_person', 'sales_remote'], 14),
  ('edit_offer',    'Change an offer the renter asked about', array['cs', 'sales_in_person', 'sales_remote'], 15),
  ('extension',     'An extension',                        array['cs'], 16),
  ('late_return',   'A late return',                       array['cs', 'finance', 'field', 'fleet'], 17),
  ('lead_call',     'Claim a lead and call through the site', array['cs', 'sales_in_person', 'sales_remote', 'growth'], 18),
  ('chat_reply',    'Answer a live chat',                  array['cs'], 19),
  ('tolls_tickets', 'Tolls and tickets',                   array['finance'], 20),
  ('return_fees',   'Extra km, fuel, cleaning and smoking', array['finance'], 21);

-- ================================================================ 2. what a run writes
create table academy_practice_done (
  user_id   uuid not null references users (id) on delete cascade,
  run_code  text not null references academy_practice_runs (code) on delete cascade,
  done_at   timestamptz not null default now(),
  mode      text not null check (mode in ('show', 'own')),
  mistakes  int not null check (mistakes between 0 and 999),
  seconds   int not null check (seconds between 0 and 86400),
  times     int not null default 1 check (times >= 1),
  primary key (user_id, run_code)
);
create index academy_practice_done_run_idx on academy_practice_done (run_code);
comment on table academy_practice_done is 'REQ-786 (6030): a practice run finished (the last time: how, mistakes, seconds; times = how often). The only row a run writes.';
alter table academy_practice_runs enable row level security;
alter table academy_practice_done enable row level security;
revoke all on academy_practice_runs, academy_practice_done from anon, authenticated;
create policy admin_all on academy_practice_runs for select to authenticated using (app.is_admin());
create policy admin_all on academy_practice_done for select to authenticated using (app.is_admin());
create trigger audit_academy_practice_runs after insert or update or delete on academy_practice_runs for each row execute function app.audit_row();
create trigger audit_academy_practice_done after insert or update or delete on academy_practice_done for each row execute function app.audit_row();

alter table staff_profiles add column if not exists practice_exempt boolean not null default false;
comment on column staff_profiles.practice_exempt is 'REQ-786 (6030): passed the academy or approved by an Admin before the practice runs existed, so the runs do not hold their portal (they can still do them).';
-- already working when the runs came: passed the academy, or an Admin approved their onboarding (they may still owe sections)
update staff_profiles sp set practice_exempt = true where app.academy_done(sp.user_id) or sp.onboarding_approved_at is not null;

-- ================================================================ 3. the person's runs and the gate
-- the paths whose runs a person must do: the same paths academy_done reads (a Field person's optional Sales path is not one)
create function app.practice_paths(p_user uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(x), '{}') from unnest(app.academy_paths_of(p_user)) x
   where not (x in ('sales_in_person', 'sales_remote') and exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.sales_opt_in_at is not null))
$$;

create function app.academy_practice_left(p_user uuid) returns int
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce((select sp.practice_exempt from staff_profiles sp where sp.user_id = p_user), false) then 0 else (
    select count(*)::int from academy_practice_runs r
     where r.paths && app.practice_paths(p_user)
       and not exists (select 1 from academy_practice_done d where d.user_id = p_user and d.run_code = r.code)) end
$$;

-- the runs a person sees: their paths' runs (an Admin: every run); required = they hold the portal until done
create function app.academy_practice(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with p as (select app.practice_paths(p_user) as paths, coalesce(app.user_is_admin(p_user), false) as admin,
                    coalesce((select sp.practice_exempt from staff_profiles sp where sp.user_id = p_user), false) as exempt)
  select jsonb_build_object('left', app.academy_practice_left(p_user), 'exempt', (select exempt from p), 'all', (select admin from p),
    'runs', coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'title', r.title, 'paths', to_jsonb(r.paths),
              'required', r.paths && (select paths from p) and not (select exempt from p),
              'done', d.user_id is not null, 'done_at', d.done_at, 'mode', d.mode, 'mistakes', d.mistakes, 'seconds', d.seconds, 'times', d.times) order by r.sort), '[]'::jsonb))
    from academy_practice_runs r left join academy_practice_done d on d.user_id = p_user and d.run_code = r.code
   where (select admin from p) or r.paths && (select paths from p)
$$;

alter function app.academy_done(uuid) rename to academy_done_pre6030;
create function app.academy_done(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.academy_done_pre6030(p_user) and app.academy_practice_left(p_user) = 0
$$;
comment on function app.academy_done(uuid) is 'What opens the portal and work: the sections (5170: the basics, or the whole academy for Field, customer service, Fleet and Finance) and, since 6030 (REQ-786), every practice run of the person''s paths.';
select pg_temp.copy_grants('app.academy_done(uuid)', 'app.academy_done_pre6030(uuid)');
select pg_temp.copy_grants('app.academy_practice(uuid)', 'app.academy_done_pre6030(uuid)');
select pg_temp.copy_grants('app.academy_practice_left(uuid)', 'app.academy_done_pre6030(uuid)');
select pg_temp.copy_grants('app.practice_paths(uuid)', 'app.academy_done_pre6030(uuid)');

-- ================================================================ 4. a run finished
create function app.academy_practice_finish(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r academy_practice_runs;
  u users;
  v_mode text := coalesce(p ->> 'mode', '');
  v_mis int := least(greatest(coalesce(nullif(p ->> 'mistakes', '')::int, 0), 0), 999);
  v_sec int := least(greatest(coalesce(nullif(p ->> 'seconds', '')::int, 0), 0), 86400);
  v_was boolean := app.academy_done(p_user);
begin
  select * into r from academy_practice_runs where code = p ->> 'run';
  if r.code is null then raise exception 'No such practice run' using errcode = 'P0002'; end if;
  if v_mode not in ('show', 'own') then raise exception 'mode must be show or own' using errcode = '22023'; end if;
  -- the run is played on the page, so the database cannot see it; a run finished faster than anyone can read it is refused
  if v_sec < 15 then raise exception 'Play the practice run first: it was finished too fast' using errcode = '22023'; end if;
  if not coalesce(app.user_is_admin(p_user), false) and not (r.paths && app.practice_paths(p_user)) then
    raise exception 'This practice run is not one of yours' using errcode = '42501';
  end if;
  insert into academy_practice_done (user_id, run_code, mode, mistakes, seconds) values (p_user, r.code, v_mode, v_mis, v_sec)
  on conflict (user_id, run_code) do update set done_at = now(), mode = excluded.mode, mistakes = excluded.mistakes, seconds = excluded.seconds,
    times = academy_practice_done.times + 1;
  select * into u from users where id = p_user;
  -- Admin hears of the first time a run is done (a repeat is practice, not news)
  if u.id is not null and not app.staff_is_test(u.id) and not coalesce(app.user_is_admin(p_user), false)
     and (select times from academy_practice_done where user_id = p_user and run_code = r.code) = 1 then
    begin
      perform app.staff_alert('academy_progress', 'user', u.id, 'practice:' || r.code, 'Practice done: ' || coalesce(u.full_name, 'a staff member'),
        format('%s, %s mistake%s, %s.', r.title, v_mis, case when v_mis = 1 then '' else 's' end, case when v_mode = 'own' then 'on their own' else 'shown each step' end),
        jsonb_build_object('path_admin', '/admin/academy/staff/' || u.id, 'staff_user_id', u.id));
    exception when others then raise warning 'practice alert not made: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('ok', true, 'left', app.academy_practice_left(p_user), 'academy_done', app.academy_done(p_user), 'opened', not v_was and app.academy_done(p_user));
end $$;
revoke all on function app.academy_practice_finish(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.academy_practice_finish(uuid, jsonb) to service_role;

-- a finished run moves onboarding on (the same refresh a quiz attempt runs) and forgets the leads gate's memo
create trigger academy_practice_onboarding after insert or update or delete on academy_practice_done
  for each row execute function app.staff_onboarding_trg();
create trigger z_leads_ok_forget after insert or update or delete on academy_practice_done
  for each statement execute function app.leads_ok_forget();

-- ================================================================ 5. the reads that carry the runs
alter function app.academy_home(uuid) rename to academy_home_pre6030;
create function app.academy_home(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.academy_home_pre6030(p_user) || jsonb_build_object('practice', app.academy_practice(p_user))
$$;
select pg_temp.copy_grants('app.academy_home(uuid)', 'app.academy_home_pre6030(uuid)');

alter function app.academy_gate_state(uuid) rename to academy_gate_state_pre6030;
create function app.academy_gate_state(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.academy_gate_state_pre6030(p_user) || jsonb_build_object('practice', app.academy_practice(p_user) - 'all')
$$;
select pg_temp.copy_grants('app.academy_gate_state(uuid)', 'app.academy_gate_state_pre6030(uuid)');

-- Welcome's academy step: the runs done and to do
alter function app.staff_welcome(uuid) rename to staff_welcome_pre6030;
create function app.staff_welcome(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.staff_welcome_pre6030(p_user);
  pr jsonb;
begin
  if jsonb_typeof(v -> 'steps') <> 'array' then return v; end if;
  pr := app.academy_practice(p_user);
  return v || jsonb_build_object('steps', coalesce((select jsonb_agg(case when s ->> 'key' = 'academy'
      then s || jsonb_build_object('practice_left', (pr ->> 'left')::int,
                                   'practice_total', (select count(*) from jsonb_array_elements(pr -> 'runs') x where (x ->> 'required')::boolean))
      else s end order by n) from jsonb_array_elements(v -> 'steps') with ordinality t(s, n)), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.staff_welcome(uuid)', 'app.staff_welcome_pre6030(uuid)');

-- ================================================================ 6. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6030;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'ops_read' and p_name = 'academy_practice') or (p_call = 'ops_do' and p_name = 'academy_practice_done') then
    perform app.door_begin(p_user, p_aal);
    -- an Admin, or an active staff member (an ended or inactive account neither reads nor writes)
    if not (coalesce(app.user_is_admin(p_user), false) or app.staff_is_member(p_user)) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    return case p_name when 'academy_practice' then app.academy_practice(p_user) else app.academy_practice_finish(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre6030(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6030(uuid, text, text, text, jsonb)'::regprocedure);
