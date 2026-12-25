-- 6547: REQ-1026. The owner (Dec 12): "why am i not showing up as an owner and same with [person 3]?" and "why cant i find
-- [person 1] as a vehicle owner". The owner audit table had no row for Abbas (4 cars in onboarding, no Enrollment Date) or
-- [person 3] (owner status still lead, car in onboarding). Cause: both statement jobs (app.job_statements_draft, 0015, and
-- app.job_statements_cutoff, 5616) only build for owners with status active, in_default or exited AND a car with an
-- Enrollment Date. A car that is rented before its enrollment is recorded, or an owner still marked lead, never got a
-- statement even when the rentals were on the calendar. The owner's rule (Dec 11, REQ-979): earnings show whatever the
-- state of the signing or onboarding.
-- Fix: an owner with a signed schedule is made active (data), the jobs also build for an owner with status lead, and for a car with no Enrollment Date, when the owner has a rental
-- in the period (a booking on the owner's car, picked up or returned in it). Nothing else about the gate changes. Then the open month (Nov 2026) is built
-- once for any owner this now reaches that has no statement for it.
set local check_function_bodies = off;

do $$
declare
  v_name text;
  v_def text;
  v_new text;
begin
  foreach v_name in array array['app.job_statements_draft(timestamptz)', 'app.job_statements_cutoff(timestamptz)'] loop
    v_def := pg_get_functiondef(v_name::regprocedure);
    v_new := regexp_replace(v_def,
      'where o\.status in \(''active'', ''in_default'', ''exited''\)\s+and exists \(select 1 from vehicles v where v\.owner_id = o\.id and v\.enrollment_date is not null\)',
      'where o.status in (''lead'', ''active'', ''in_default'', ''exited'') '
      || 'and (exists (select 1 from vehicles v where v.owner_id = o.id and v.enrollment_date is not null) '
      || 'or exists (select 1 from bookings b where b.owner_id = o.id and b.booking_type <> ''owner'' '
      || 'and b.status in (''on_rent'', ''returned'', ''closed'') and app.local_date(b.pickup_at) <= app.statement_period_end(v_month) '
      || 'and app.local_date(b.return_at) >= v_month))');
    if v_new = v_def then raise exception '6547: the owner gate was not found in %', v_name; end if;
    execute v_new;
  end loop;
end $$;

-- one time: an owner still marked lead whose car has a signed Vehicle Schedule is an owner ([person 3], [person 17], [person 70]). No email
-- is sent: the only status trigger on owners makes the referral code.
update owners o set status = 'active'
 where o.status = 'lead' and coalesce(o.is_test, false) = false
   and exists (select 1 from vehicle_schedules s join vehicles v on v.id = s.vehicle_id
                where v.owner_id = o.id and s.signed_at is not null and s.superseded_by is null);

-- one time: the month that just ended, for the owners the old gate left out
do $$
declare
  v_month date := date '2026-11-01';
  r record;
begin
  for r in select o.id from owners o
            where o.status = 'active' and coalesce(o.is_test, false) = false
              and not exists (select 1 from owner_statements s where s.owner_id = o.id and s.statement_month = v_month and s.status <> 'void')
              and not exists (select 1 from vehicles v where v.owner_id = o.id and v.enrollment_date is not null)
              and exists (select 1 from bookings b where b.owner_id = o.id and b.booking_type <> 'owner'
                           and b.status in ('on_rent', 'returned', 'closed') and app.local_date(b.pickup_at) <= app.statement_period_end(v_month)
                           and app.local_date(b.return_at) >= v_month)
            order by o.id
  loop
    begin
      perform app.build_owner_statement(r.id, v_month);
    exception when others then
      raise warning '6547: statement for % not built: %', r.id, sqlerrm;
    end;
  end loop;
end $$;

-- one time: [person 1] (Dec 12: "He literally has an account"). He has a login and an owner lead but no owner record, so Admin
-- never listed him. An owner record is made from the login that matches his email or phone, active, and the lead is linked.
-- No email is sent. His car (2020 Audi Q7) is added in Admin once its VIN is read from his permit.
create function app.req1026_make_owner(p_email text, p_phone text, p_first text, p_last text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid;
  v_owner uuid;
begin
  select u.id into v_user from users u
   where lower(u.email) = lower(p_email) or right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
   order by (lower(u.email) = lower(p_email)) desc, u.created_at limit 1;
  select o.id into v_owner from owners o where (v_user is not null and o.user_id = v_user) or lower(o.email) = lower(p_email) limit 1;
  if v_owner is null then
    insert into owners (user_id, owner_type, legal_name, first_name, last_name, email, phone, status)
    values (v_user, 'individual', p_first || ' ' || p_last, p_first, p_last, p_email, p_phone, 'active')
    returning id into v_owner;
  else
    update owners set status = 'active', user_id = coalesce(user_id, v_user) where id = v_owner and status = 'lead';
  end if;
  update leads set owner_id = v_owner where kind = 'owner_program' and lower(email) = lower(p_email) and owner_id is null;
  return v_owner;
end $$;
select app.req1026_make_owner('owner-1026@example.test', '+14165550126', 'Owner', 'Example');

revoke all on function app.req1026_make_owner(text, text, text, text), app.job_statements_draft(timestamptz), app.job_statements_cutoff(timestamptz) from public, anon, authenticated;
grant execute on function app.req1026_make_owner(text, text, text, text), app.job_statements_draft(timestamptz), app.job_statements_cutoff(timestamptz) to service_role;
