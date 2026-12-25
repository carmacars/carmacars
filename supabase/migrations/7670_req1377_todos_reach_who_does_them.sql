-- 7670 (REQ-1377, Dec 25: "Automate all of these things so I never have to do them again, and don't ask me these questions").
-- A To do reaches an Admin only when it has to be an Admin, and the reason is written down.
--   1. task_rules.admin_only says why (money out, access, a legal act, an owner's price). A rule in the Admin queue without a
--      reason is refused by the database, so a new kind of To do cannot land there by default.
--   2. Every other kind goes to the staff function that can do it, whatever queue the code that raises it names. A To do a
--      person escalates (escalate_task) still reaches an Admin.
--   3. Faults of the website go to a queue of their own, 'tech': Claude works it every day. It is not on the Admin's list.
--   4. Kinds the website already settles by itself raise nothing: a failed owner fee and a missing bank debit come off the
--      next payout, staff pay details need no check (REQ-1272), commissions approve themselves once their problem is gone, and a new hire's
--      open steps are chased with the hire.
-- No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7670.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7670: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table tasks drop constraint tasks_queue_check;
alter table tasks add constraint tasks_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin', 'tech'));
alter table task_rules drop constraint task_rules_queue_check;
alter table task_rules add constraint task_rules_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin', 'tech'));
alter table task_rules add column admin_only text;
comment on column task_rules.admin_only is 'Why this kind of To do needs an Admin. Required in the Admin queue (REQ-1377)';

-- ================================================================ who does it
create temp table route (task_type text primary key, queue text not null, title text not null, why text) on commit drop;
insert into route (task_type, queue, title, why) values
  -- staff
  ('pickup_unrecorded_admin', 'fleet', 'Pickup still not recorded after 3 hours', null),
  ('checkout_needed', 'fleet', 'Check out the booking: it never was', null),
  ('checkin_damage', 'fleet', 'Check-in visit: damage found', null),
  ('daily_check_problem', 'fleet', 'Daily check: a problem', null),
  ('tracker_override', 'fleet', 'A car went out with its tracker not reporting', null),
  ('staff_shifts_freed', 'fleet', 'Shifts back on the plan with nobody on them', null),
  ('late_return_admin', 'cs', 'Rental 2 hours overdue', null),
  ('insurer_end_reached', 'cs', 'Insurer rental reached its end date: extend or close', null),
  ('rolling_week_due', 'cs', 'Long-term rental: next week not paid yet', null),
  ('insurer_email_bounced', 'cs', 'An email to an insurer came back', null),
  ('owner_lead_follow_up', 'sales', 'Follow up an owner lead', null),
  ('balance_overdue', 'finance', 'Renter balance overdue: collect it', null),
  ('renter_receipt', 'finance', 'A receipt with an amount was uploaded', null),
  -- the website and its accounts: Claude
  ('agreement_job_failed', 'tech', 'A rental agreement version could not be made', null),
  ('signed_copy_failed', 'tech', 'A signed copy could not be made', null),
  ('signed_copy_missing', 'tech', 'A signed copy is missing', null),
  ('site_alert', 'tech', 'Site problem found by the site check', null),
  ('job_failed', 'tech', 'A scheduled job failed', null),
  ('self_heal', 'tech', 'Self-healing could not fix a fault', null),
  ('sitemap_rows_stale', 'tech', 'Sitemap rows not refreshed', null),
  ('photo_renders_stuck', 'tech', 'Studio photos not being made', null),
  ('ai_interview_stuck', 'tech', 'An AI interview is not scored', null),
  ('calls_failing', 'tech', 'Calls from the site are failing', null),
  ('req_live_regression', 'tech', 'An owner requirement does not work on the live site', null),
  ('req_stale', 'tech', 'Owner requests not started or not moving', null),
  ('partner_site_ambiguous', 'tech', 'Partner website cars match two cars', null),
  ('marketing_email_flags', 'tech', 'Marketing emails: a check failed', null),
  ('web_presence_month', 'tech', 'The monthly backlink report', null),
  ('web_presence_fix', 'tech', 'A business listing is wrong or gone', null),
  ('web_presence_check', 'tech', 'Business listings nobody has checked for 2 weeks', null),
  ('promo_calendar_settings', 'tech', 'Fill in the promo calendar', null),
  ('partner_agreement_failed', 'tech', 'A partner agreement could not be made', null),
  ('hire_auto_failed', 'tech', 'An auto-hire did not go through', null),
  -- an Admin, and why
  ('api_prepared_money', 'admin', 'Money prepared by Claude', 'money goes out'),
  ('account_deletion', 'admin', 'Delete an account on request', 'a deletion cannot be undone'),
  ('sign_in_security', 'admin', 'Check a sign-in we locked', 'access to an account'),
  ('payout_problem', 'admin', 'A payout did not go through', 'money goes out'),
  ('pay_line_check', 'admin', 'A pay line is held', 'money goes out'),
  ('capture_failed', 'admin', 'A payment could not be captured', 'money is taken again or the booking is cancelled'),
  ('owner_card_charge', 'admin', 'Charge an owner''s card', 'money is taken from an owner'),
  ('owner_debit_returned', 'admin', 'An owner debit was returned', 'money of an owner'),
  ('owner_payment_unapplied', 'admin', 'An owner payment is not applied', 'a refund or a transfer of an owner''s money'),
  ('approve_owner_statements', 'admin', 'Owner statements to approve', 'money goes out'),
  ('statements_still_draft', 'admin', 'Owner statements still in draft', 'money goes out'),
  ('commission_request', 'admin', 'A commission request', 'the price of a person''s work'),
  ('commission_one_off', 'admin', 'A one-off commission', 'the price of a person''s work'),
  ('subscription_cancel', 'admin', 'Cancel a subscription', 'an account and a purchase'),
  ('ai_spend', 'admin', 'AI spend passed its line', 'a purchase'),
  ('payroll_open_shift', 'admin', 'A shift is still open on the pay run', 'the pay of a person'),
  ('owner_recruit_request', 'admin', 'An owner recruit share to approve', 'the price of a person''s work'),
  ('first_last_decide', 'admin', 'Decide the first and last month invoice', 'the price an owner pays'),
  ('owner_invoice_skipped', 'admin', 'An owner invoice was not made', 'the price an owner pays'),
  ('owner_application_reply', 'admin', 'An owner replied on an application', 'the terms of an owner'),
  ('owner_application_staff', 'admin', 'A staff member added an owner''s car', 'the terms of an owner'),
  ('owner_corrected_details', 'admin', 'An owner corrected their details', 'the legal details on a contract'),
  ('owner_signup_no_car', 'admin', 'An owner signed up without a car', 'the terms of an owner'),
  ('partner_insurance', 'admin', 'A partner''s insurance', 'only an Admin opens a partner''s record'),
  ('referral_partner_signup', 'admin', 'A referral partner signed up', 'the terms of a partner'),
  ('staff_card_problem', 'tech', 'A field staff card could not be updated at Airwallex', null),
  ('referral_partner_past', 'admin', 'Review past referrals of a partner', 'money goes out'),
  ('manual_car_coverage', 'admin', 'Confirm insurance before a pickup', 'insurance of a car not in the fleet'),
  ('live_rental_insurance', 'admin', 'Confirm the insurance of a live rental', 'insurance of a car on the road'),
  ('registration_insurer_email', 'admin', 'Send a registration to the insurer', 'insurer emails are never sent by themselves'),
  ('web_presence_owner', 'admin', 'Web presence: steps only the owner can take', 'sign-ins and accounts'),
  ('blocked_renter_request', 'admin', 'A blocked renter sent a request', 'a renter an Admin blocked'),
  ('fleet_minimum', 'admin', 'The fleet is near its minimum', 'the fleet policy'),
  ('licence_exception', 'admin', 'The face does not clearly match the licence', 'the car may not leave with this person'),   -- a licence that cannot be used is raised to cs (7669)
  ('pickup_identity', 'admin', 'Possible wrong person at pickup', 'the car may not leave with this person'),
  ('pickup_card_coverage', 'admin', 'Coverage problem at pickup', 'the car may not be insured for this renter'),
  ('agent_handback', 'admin', 'An agent handed work back', 'it named something only a person may do'),
  ('agent_failed', 'admin', 'An agent run failed', 'it named something only a person may do'),
  ('incident', 'fleet', 'Incident', null),
  ('capture_follow_up', 'sales', 'Follow up a visitor', null);
insert into task_rules (task_type, queue, title, admin_only, auto_close, auto_close_note)
select r.task_type, r.queue, r.title, r.why, case when r.queue = 'admin' then 'person' else 'expires' end,
       case when r.queue = 'admin' then 'An Admin decides: ' || r.why end
  from route r where not exists (select 1 from task_rules t where t.task_type = r.task_type);
update task_rules t set queue = r.queue, admin_only = r.why from route r where t.task_type = r.task_type and t.queue = 'admin';
-- the kinds that had a rule and stay: the reason, by what they decide
update task_rules set admin_only = case
    when task_type ~ '^(approve_refund|payroll_|.*payout|approve_deposit_release|trip_close_release|deposit_|late_return_approval|ticket_pay|owner_buyout|renter_)' then 'money goes out or a charge is changed'
    when task_type ~ '(dispute|card_payments|money_sync|company_statement|payment_closed|owner_fees|toll)' then 'money of the company'
    when task_type ~ '^(handover_blocked|approve_tracker_disable|arrears_removal|override_approve)' then 'the car may not leave, or is stopped'
    when task_type ~ '(terms|disclosure|owner_|partner_|investor_)' then 'the terms of an owner, a partner or an investor'
    when task_type ~ '(staff|interview|lead_phone|name_change|whatsapp)' then 'a person''s contract, access or private details'
    when task_type ~ '(price|maintenance_bill)' then 'the price of a claim or a service'
    else 'decided by an Admin before REQ-1377' end
 where queue = 'admin' and admin_only is null;
alter table task_rules add constraint task_rules_admin_says_why check (queue <> 'admin' or length(btrim(coalesce(admin_only, ''))) >= 5);

-- ================================================================ the kinds the website settles by itself
create function app.todo_site_settles(p_type text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select p_type in ('owner_retry_failed', 'owner_debit_no_mandate', 'first_day_admin', 'verify_staff_payout', 'approve_commissions')
$$;

create function app.task_route_admin() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_queue text;
begin
  if new.queue <> 'admin' or coalesce(new.dedupe_key, '') like 'escalated:%' then return new; end if;   -- a person asked for an Admin
  if app.todo_site_settles(new.task_type) then return null; end if;
  select r.queue into v_queue from task_rules r where r.task_type = new.task_type;
  new.queue := coalesce(v_queue, new.queue);
  return new;
end $$;
create trigger a1_route_admin before insert on tasks for each row execute function app.task_route_admin();

-- a name change of a renter is customer service's (they may decide it since 6785); an owner's or a staff member's an Admin's
select pg_temp.patch_fn('app.name_change_request(uuid,jsonb)'::regprocedure,
  $o$p_type => 'name_change_approve', p_queue => 'admin',$o$,
  $n$p_type => 'name_change_approve', p_queue => case when exists (select 1 from renters r where r.user_id = p_by)
      and not exists (select 1 from owners o where o.user_id = p_by) and not exists (select 1 from investors i where i.user_id = p_by)
      and not exists (select 1 from user_roles x where x.user_id = p_by and x.role in ('admin', 'va', 'field')) then 'cs' else 'admin' end,$n$);

-- pay details need nobody's check (payout_bank reads them as entered)
select pg_temp.patch_fn('app.staff_onboarding_waits(uuid)'::regprocedure,
  $o$case when pa.id is null then 'their pay details' when pa.verified_at is null then 'an Admin to verify their pay details' end$o$,
  $n$case when pa.id is null then 'their pay details' end$n$);

-- the detail of an overdue car says what its reader does
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  $o$'Final notice, then an Admin decides on disabling, repossession and police.'$o$,
  $n$'Call the renter now: agree a return time or extend the rental on the booking. No answer after two calls: ask an Admin to approve disabling the car (Escalate).'$n$);

-- ================================================================ what is open now
update tasks t set status = 'done', completed_at = now(), completion_note = 'The website settles this by itself (REQ-1377)'
 where t.queue = 'admin' and t.status in ('open', 'in_progress', 'waiting') and app.todo_site_settles(t.task_type);
update tasks t set queue = r.queue from task_rules r
 where t.queue = 'admin' and t.status in ('open', 'in_progress', 'waiting') and r.task_type = t.task_type and r.queue <> 'admin'
   and t.assigned_to is null and coalesce(t.dedupe_key, '') not like 'escalated:%';
update tasks set queue = 'cs' where queue = 'admin' and status in ('open', 'in_progress', 'waiting') and task_type = 'licence_exception' and title like '%allow this licence or not%';

revoke all on function app.todo_site_settles(text), app.task_route_admin() from public, anon, authenticated;
grant execute on function app.todo_site_settles(text), app.task_route_admin() to service_role;
