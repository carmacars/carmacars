-- 6685 (REQ-1114, Abbas Dec 12): "Make resigned staff with money owed a restricted portal so they can get paid". Two gaps
-- kept a person who left from being paid (seen on the live November 2026 run, Dec 13):
--   1. The academy pay hold (5170) held everything owed to someone whose access ended, who can never finish the academy.
--      app.academy_pay_hold now returns null for a staff member whose access ended (not active, or the account suspended).
--   2. The monthly run (6680) paid field hours only to staff_type 'field'. A VA with the Field function ([person 12]: va, field
--      and sales functions, no salary) got a line with 0 minutes although his field shifts were clocked. The run now pays
--      field hours to anyone with field shifts in the period and no salary.
--   3. Once, now: a pending line of an approved run that left out clocked field hours gets them (wage, vacation pay, total),
--      and its payout that is still waiting (draft or pending approval, not call-approved) gets the new amount; then the held
--      payouts are released (app.payroll_release_held, 6683), so a leaver with a bank account is paid by Airwallex.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '6685: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. no academy hold once access ended
select pg_temp.patch_fn('app.academy_pay_hold(uuid)'::regprocedure,
  $o$  if sp.user_id is null or sp.onboarding_exempt or app.academy_waived(p_user) then return null; end if;$o$,
  $n$  if sp.user_id is null or sp.onboarding_exempt or app.academy_waived(p_user) then return null; end if;
  -- 6685: someone who left can never finish the academy; what they are owed is paid (REQ-1114)
  if not coalesce(sp.is_active, true) or exists (select 1 from users u where u.id = p_user and u.status = 'suspended') then return null; end if;$n$);

-- 2. field hours for anyone with field shifts in the period and no salary
create function app.payroll_pays_hours(p_staff uuid, p_type text, p_start date, p_end date) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_type = 'field'
      or (exists (select 1 from field_shifts x where x.staff_id = p_staff and x.voided_at is null and x.ended_at is not null
                    and x.started_at >= (p_start + time '00:00') at time zone 'America/Toronto'
                    and x.started_at < ((p_end + 1) + time '00:00') at time zone 'America/Toronto')
          and coalesce((app.pay_salary_period(p_staff, p_start, p_end) ->> 'cents')::bigint, 0) = 0)
$$;
revoke all on function app.payroll_pays_hours(uuid, text, date, date) from public, anon, authenticated;
grant execute on function app.payroll_pays_hours(uuid, text, date, date) to service_role;

select pg_temp.patch_fn('app.fp_run_refresh(uuid)'::regprocedure,
  $o$            where not app.staff_is_test(sp.user_id) and (sp.staff_type = 'field' or $o$,
  $n$            where not app.staff_is_test(sp.user_id) and (app.payroll_pays_hours(sp.user_id, sp.staff_type, r.period_start, r.period_end) or $n$);
select pg_temp.patch_fn('app.fp_run_refresh(uuid)'::regprocedure,
  $o$    if u.staff_type = 'field' then$o$,
  $n$    if app.payroll_pays_hours(u.id, u.staff_type, r.period_start, r.period_end) then$n$);

-- 3. once: add the left-out field hours to pending lines of approved runs, and to their waiting payouts
do $$
declare
  s program_settings := app.settings();
  x record;
  f jsonb;
  v_add bigint;
  v_vac bigint;
begin
  for x in select l.*, pr.period_start, pr.period_end from field_pay_lines l join field_pay_runs pr on pr.id = l.run_id
            join staff_profiles sp on sp.user_id = l.staff_id
            where pr.status = 'approved' and l.status = 'pending' and l.currency = 'CAD' and coalesce(l.minutes_total, 0) = 0
              and coalesce(l.wage_cents, 0) = 0 and coalesce(l.salary_cents, 0) = 0 and sp.staff_type <> 'field'
              and app.payroll_pays_hours(l.staff_id, sp.staff_type, pr.period_start, pr.period_end) and not app.staff_is_test(l.staff_id)
            for update of l loop
    f := app.fp_figures(x.staff_id, x.period_start, x.period_end);
    continue when coalesce((f ->> 'minutes_total')::integer, 0) = 0;
    v_vac := round(((f ->> 'wage_cents')::bigint + (f ->> 'overtime_cents')::bigint) * s.field_vacation_pay_bps / 10000.0);
    v_add := (f ->> 'wage_cents')::bigint + (f ->> 'overtime_cents')::bigint + v_vac;
    update field_pay_lines set rate_cents = (f ->> 'rate_cents')::integer, minutes_total = (f ->> 'minutes_total')::integer,
           minutes_regular = (f ->> 'minutes_regular')::integer, minutes_overtime = (f ->> 'minutes_overtime')::integer,
           overtime_bps = (f ->> 'overtime_bps')::integer, wage_cents = (f ->> 'wage_cents')::bigint,
           overtime_cents = (f ->> 'overtime_cents')::bigint, vacation_cents = coalesce(vacation_cents, 0) + v_vac,
           gross_cents = gross_cents + v_add
     where id = x.id;
    update payouts set amount_cents = amount_cents + v_add
     where field_pay_line_id = x.id and status in ('draft', 'pending_approval') and call_approved_at is null and awx_request_id is null;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (app.system_admin(), 'pay_line_field_hours_added', 'field_pay_lines', x.id::text,
            jsonb_build_object('minutes', (f ->> 'minutes_total')::integer, 'added_cents', v_add, 'why', '6685: field hours of a VA with the Field function'));
  end loop;
  perform app.payroll_release_held();
end $$;

-- 4. REQ-1130 (Abbas Dec 13, on the 5 overseas VAs of the November run: "None of those people are owed any money, they
--    didn't work" and "Make sure that never happens again"): a monthly salary accrues only for a person who signed their
--    staff agreement, counted from the day they signed (or started, if later), and only in a period with clocked time.
-- the day a person's staff agreement was signed (an onboarding-exempt person counts from their start); null: never signed
create function app.staff_agreement_signed_on(p_user uuid) returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when sp.onboarding_exempt then coalesce(sp.started_on, date '2000-01-01')
              else (select min(app.local_date(a.signed_at)) from sign_requests a
                     where a.staff_user_id = p_user and a.doc_type = 'staff_agreement' and a.status = 'signed') end
    from staff_profiles sp where sp.user_id = p_user
$$;
revoke all on function app.staff_agreement_signed_on(uuid) from public, anon, authenticated;
grant execute on function app.staff_agreement_signed_on(uuid) to service_role;

select pg_temp.patch_fn('app.pay_salary_period(uuid, date, date)'::regprocedure,
  $o$  with sp as (select x.*, app.pay_salary_monthly(x.user_id) m from staff_profiles x where x.user_id = p_staff and x.staff_type = 'va'),
       d as (select sp.m, greatest(0, (least(p_end, coalesce(sp.ended_on, p_end)) - greatest(p_start, coalesce(sp.started_on, p_start)) + 1)) days
               from sp where sp.m is not null and (sp.is_active or sp.ended_on >= p_start)),$o$,
  $n$  with sp as (select x.*, app.pay_salary_monthly(x.user_id) m, app.staff_agreement_signed_on(x.user_id) as signed_on
                from staff_profiles x where x.user_id = p_staff and x.staff_type = 'va'),
       d as (select sp.m, greatest(0, (least(p_end, coalesce(sp.ended_on, p_end)) - greatest(p_start, coalesce(sp.started_on, p_start), sp.signed_on) + 1)) days
               from sp where sp.m is not null and (sp.is_active or sp.ended_on >= p_start)
                and sp.signed_on is not null and sp.signed_on <= p_end and app.pay_clock_minutes(p_staff, p_start, p_end) > 0),$n$);

-- 5. once, now: salary lines of approved runs that this rule gives nothing (no signed agreement or no clocked time, and nothing
--    else on the line) are removed, and a pay-by-hand To do with nothing left to pay is closed.
do $$
declare
  x record;
  t record;
  v_by uuid := app.system_admin();
begin
  for x in select l.id, l.staff_id, l.gross_cents, l.currency, pr.id as run_id from field_pay_lines l join field_pay_runs pr on pr.id = l.run_id
            where pr.status = 'approved' and l.status = 'pending' and coalesce(l.salary_cents, 0) > 0
              and coalesce(l.commission_cents, 0) = 0 and coalesce(l.reimbursement_cents, 0) = 0 and coalesce(l.adjustment_cents, 0) = 0
              and coalesce(l.wage_cents, 0) = 0
              and coalesce((app.pay_salary_period(l.staff_id, pr.period_start, pr.period_end) ->> 'cents')::bigint, 0) = 0
              and not exists (select 1 from payouts p where p.field_pay_line_id = l.id)
            for update of l loop
    delete from field_pay_lines where id = x.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (v_by, 'pay_line_removed_no_agreement', 'field_pay_lines', x.id::text,
            jsonb_build_object('staff', x.staff_id, 'gross_cents', x.gross_cents, 'currency', x.currency, 'run', x.run_id,
                               'why', '6685: no signed staff agreement or no clocked time (Abbas Dec 13: they did not work)'));
  end loop;
  for t in select k.id, k.related_id from tasks k where k.task_type = 'payroll_pay_by_hand' and k.status not in ('done', 'cancelled')
            and not exists (select 1 from field_pay_lines l where l.run_id = k.related_id and l.status = 'pending' and l.currency <> 'CAD') loop
    perform app.complete_task(t.id, v_by, '6685: nothing left to pay by hand (the salary lines without a signed agreement or clocked time were removed)', true);
  end loop;
end $$;

-- 6. Admin and company accounts never earn a commission (Dec 13: the Admin account rent@ got "Your commission is approved",
--    $28.00 on CC-10029, when 6683 approved the open commissions of past months). New ones are not written; the unpaid ones
--    are removed (logged).
create function app.staff_commission_admin_skip() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.user_is_admin(new.staff_id) then return null; end if;
  return new;
end $$;
revoke all on function app.staff_commission_admin_skip() from public, anon, authenticated;
grant execute on function app.staff_commission_admin_skip() to service_role;
drop trigger if exists staff_commissions_a_admin_skip on staff_commissions;
create trigger staff_commissions_a_admin_skip before insert on staff_commissions for each row execute function app.staff_commission_admin_skip();

do $$
declare c record;
begin
  for c in select * from staff_commissions where app.user_is_admin(staff_id) and status <> 'paid' loop
    delete from staff_commissions where id = c.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before)
    values (app.system_admin(), 'commission_removed_admin_account', 'staff_commissions', c.id::text, to_jsonb(c));
  end loop;
end $$;

-- the approval email says how it is paid now (monthly, by bank transfer)
-- CATALOGUE 6685 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_commission_approved', 'staff_va_sales', array['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_field']::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Commission approved: {{commission_total}}', '{{commission_count}} commission(s) approved. You will hear from us again when it is paid.', 'Immediate', 'An Admin approves one or more of a staff member''s commissions (Admin > Money > Staff commissions). One email to that staff member, at their own address, for each approval. A Sales commission is approved after its month ends. Nothing is paid yet: it is paid with the monthly payroll on the 10th (REQ-1008). Never sent to an Admin or company account (6685).', null, null, '[{"name":"commission_count","type":"string"},{"name":"commission_total","type":"string"},{"name":"commissions","type":"list","fields":["booking","month","what","amount"]},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"sales_url","type":"url"}]'::jsonb, 'templates/staff_commission_approved.html', 'templates/staff_commission_approved.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6685 END
