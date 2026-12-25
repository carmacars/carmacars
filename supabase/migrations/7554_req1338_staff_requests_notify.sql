-- 7554 (REQ-1338, Dec 24 2026): every request a staff member sends notifies the right person, and the answer goes back to who asked.
-- The list, with who hears and where it is decided: docs/staff-requests.md. Before this, nine kinds only opened a To do (nobody was told) and
-- most decisions never reached the person who asked.
--   staff_request          a To do a staff member opens for the Admins, or a problem field staff report to Fleet, Finance or customer service:
--                          the members of that queue get an alert; a queue with no active member goes to the Admins. It is made where the To do
--                          is opened (app.staff_request_alert), so a new kind of request that opens a To do is covered without more work.
--   staff_request_decided  the To do is closed by somebody else: the person who asked gets the outcome and the reason.
-- Kinds that already had their own notice keep it and get no second one (app.staff_request_alert lists them).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7554: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('staff_request', 'A staff member asks for something', 'Staff', '{admin}', 'normal', 'alerts', true, false,
   '7554 (REQ-1338): a request for the Admins, or a problem field staff report to Fleet, Finance or customer service (they get it; the Admins if nobody has that function).', 170, 'staff_system'),
  ('staff_request_decided', 'Your request was decided', 'Staff', '{assigned}', 'normal', 'alerts', true, false,
   '7554 (REQ-1338): the person who asked gets the outcome and the reason.', 171, 'staff_system')
on conflict (rule) do nothing;

-- ================================================================ who hears: the members of the queue, else the Admins; never the person who asked
select pg_temp.patch_fn('app.staff_alert_users(text, jsonb)', $o$  return query select x.user_id, x.audience from app.staff_alert_users_pre7040$o$,
$n$  if p_rule = 'staff_request' then
    return query
      with t as (
        select u.id, 'staff_va_' || (p ->> 'queue') aud from users u
         where p ->> 'queue' in ('finance', 'fleet', 'cs', 'sales') and u.status = 'active' and not app.user_is_admin(u.id) and app.user_va_has(u.id, p ->> 'queue')
           and u.id::text is distinct from p ->> 'by' and not app.staff_is_test(u.id))
      select t.id, t.aud from t
      union all
      select x.user_id, x.audience from app.staff_alert_users_pre7040(p_rule, p) x where not exists (select 1 from t);
    return;
  end if;
  return query select x.user_id, x.audience from app.staff_alert_users_pre7040$n$);

-- ================================================================ where the alert opens: where the Admin decides, or where the person who asked reads the answer
create function app.staff_request_path(t tasks, p_asker uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when p_asker is null then case
      when t.task_type = 'commission_request' then '/admin/commission-requests#waiting'
      when t.task_type = 'owner_recruit_request' then '/admin/money/commissions?tab=owners'
      when t.task_type = 'staff_card_problem' then '/admin/field-jobs#c-field-staff-cards'
      when t.task_type = 'subscription_cancel' then '/admin/expenses#c-subscriptions'
      when t.task_type = 'owner_application_staff' then '/admin/applications/' || t.related_id
      when t.related_table = 'leads' then '/admin/sales-leads/' || t.related_id
      when b.booking_number is not null then '/admin/bookings/' || b.booking_number
      when t.vehicle_id is not null then '/admin/vehicles/' || t.vehicle_id
      else '/admin/tasks' end
    when sp.staff_type = 'field' then case when t.task_type = 'name_change_approve' then '/staff/field/profile'
      when t.related_table = 'field_spends' then '/staff/field/shifts?tab=money#spending' else '/staff/field' end
    when t.task_type = 'name_change_approve' then '/staff/profile'
    when t.task_type = 'commission_request' then '/staff/team/commission'
    when t.task_type = 'owner_recruit_request' then '/staff/owners#commission'
    when t.related_table = 'leads' then '/staff/sales-leads/' || t.related_id
    when b.booking_number is not null then '/staff/bookings/' || b.booking_number
    when t.vehicle_id is not null then '/staff/vehicles/' || t.vehicle_id
    else '/staff/alerts' end
  from (select 1) one left join bookings b on b.id = t.booking_id left join staff_profiles sp on sp.user_id = p_asker
$$;

-- ================================================================ a request arrives
create function app.staff_request_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status not in ('open', 'in_progress', 'waiting') or not app.is_staff(new.created_by) or app.user_is_admin(new.created_by) then return null; end if;
  if new.queue = 'admin' then
    -- these have their own notice; an escalation is staff_approval_needed (0020); any other urgent To do is emailed to the Admins at once (0583)
    if new.related_table = 'tasks' or new.task_type in ('name_change_approve', 'deposit_waive_request', 'override_approve', 'approve_refund', 'approve_deposit_release', 'approve_tracker_disable',
         'etransfer_check', 'verify_staff_payout', 'incident')
       or new.priority = 'urgent' then return null; end if;
  elsif new.task_type not in ('field_report', 'field_job_problem', 'lost_property', 'recovery_done', 'record_registration') or not app.user_is_field(new.created_by) then
    return null;
  end if;
  begin
    perform app.staff_alert('staff_request', 'tasks', new.id, new.id::text, left(new.title, 140),
      left(concat_ws(': ', 'From ' || (select coalesce(u.full_name, u.email) from users u where u.id = new.created_by), nullif(btrim(new.detail), '')), 240),
      jsonb_build_object('queue', new.queue, 'by', new.created_by, 'path_admin', app.staff_request_path(new), 'path_staff', '/staff/tasks/' || new.id));
  exception when others then raise warning 'staff request alert not made for %: %', new.id, sqlerrm;
  end;
  return null;
end $$;

-- ================================================================ a request is answered: the outcome and the reason, from the request's own row where it has one
create function app.staff_request_answered() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  -- a tracker request names who asked on its command, not on the To do (Fleet reads its own queue only, 04_rls)
  v_by uuid := coalesce(new.created_by, (select x.requested_by from tracker_commands x where new.task_type = 'approve_tracker_disable' and x.id = new.related_id));
  v_status text;
  v_note text := nullif(btrim(coalesce(new.completion_note, '')), '');
begin
  if v_by is null or new.completed_by = v_by or not app.is_staff(v_by) then return null; end if;
  -- told already by their own notice, or a report that asks for no answer
  if new.task_type = 'deposit_waive_request' or (new.task_type = 'lead_phone_ask' and v_note like 'The phone was shown%') then return null; end if;
  if new.related_table is distinct from 'tasks' and new.task_type in ('maintenance_bill', 'daily_check_problem', 'checkin_damage', 'price_damage', 'manual_car_coverage', 'live_rental_insurance',
      'onboarding_disclosure', 'dispute_pack_submit', 'ticket_pay', 'toll_no_booking', 'owner_signup_no_car', 'tracker_override', 'handover_blocked', 'deposit_declined', 'staff_card_problem', 'etransfer_check', 'verify_staff_payout', 'incident') then
    return null;
  end if;
  case new.task_type
    when 'name_change_approve' then select x.status, x.decision_note into v_status, v_note from name_change_requests x where x.id = new.related_id;
    when 'commission_request' then select x.status, x.decision_note into v_status, v_note from commission_requests x where x.id = new.related_id;
    when 'owner_recruit_request' then select x.status, x.admin_note into v_status, v_note from owner_recruit_requests x where x.id = new.related_id;
    when 'override_approve' then select x.status, x.decision_note into v_status, v_note from booking_overrides x where x.id = new.related_id;
    when 'approve_refund' then select x.status, coalesce(substring(x.note from 'Declined: (.*)$'), 'Refund ' || x.status) into v_status, v_note from refunds x where x.id = new.related_id and x.approved_by is distinct from v_by;
    when 'approve_tracker_disable' then select x.status, coalesce(x.error, v_note) into v_status, v_note from tracker_commands x where x.id = new.related_id;
    else null;
  end case;
  -- closed by a job, not by a person: only a decision on the request's own row is an answer
  if new.completed_by is null and coalesce(v_status, '') not in ('approved', 'rejected', 'declined') then return null; end if;
  begin
    perform app.staff_alert('staff_request_decided', 'tasks', new.id, new.id::text,
      left(case when v_status in ('approved', 'used') then 'Approved: ' when v_status in ('declined', 'rejected') then 'Declined: ' when new.status = 'cancelled' then 'Closed: ' else 'Done: ' end || new.title, 140),
      left(coalesce(nullif(btrim(v_note), ''), 'Answered') || coalesce('. By ' || (select u.full_name from users u where u.id = new.completed_by) || '.', ''), 240),
      jsonb_build_object('assigned_to', v_by, 'path_staff', app.staff_request_path(new, v_by)));
  exception when others then raise warning 'staff request answer not sent for %: %', new.id, sqlerrm;
  end;
  return null;
end $$;

-- ================================================================ the requests that did not say who asked, so nobody could be told the answer
select pg_temp.patch_fn('app.sales_owner_commission_request(uuid, jsonb)', $o$p_dedupe => 'owner_recruit_request:' || r.id)$o$, $n$p_dedupe => 'owner_recruit_request:' || r.id, p_created_by => p_by)$n$);
select pg_temp.patch_fn('app.staff_add_owner_car_pre0070(uuid, jsonb)', $o$p_dedupe => 'owner_application_staff:' || a.id)$o$, $n$p_dedupe => 'owner_application_staff:' || a.id, p_created_by => p_by)$n$);
select pg_temp.patch_fn('public.server_staff_card_result(uuid, jsonb)', $o$p_dedupe => 'staff_card_problem:' || c.id, p_queue => 'admin')$o$, $n$p_dedupe => 'staff_card_problem:' || c.id, p_queue => 'admin', p_created_by => c.requested_by)$n$);

-- ================================================================ the requests with no To do
-- "I sourced this client" on a booking credited to somebody else
select pg_temp.patch_fn('app.offer_sales_choice_pre2360(uuid, uuid, text)', $o$      jsonb_build_object('claim', p_by));$o$, $n$      jsonb_build_object('claim', p_by));
    perform app.staff_alert('staff_request', 'booking', b.id, 'claim:' || p_by, format('Sales claim to decide: %s', b.booking_number),
      format('%s says they sourced this client.', (select coalesce(u.full_name, u.email) from users u where u.id = p_by)),
      jsonb_build_object('queue', 'admin', 'by', p_by, 'path_admin', '/admin/bookings/' || b.booking_number));$n$);
select pg_temp.patch_fn('app.sales_claim_decide_pre2330(uuid, jsonb)', $o$  perform app.commission_sync(b.id);$o$, $n$  perform app.staff_alert('staff_request_decided', 'booking', b.id, 'claim:' || b.sales_claim_by || ':' || b.sales_claim_at,
    format('%s: your sales claim on %s', case when v_accept then 'Approved' else 'Declined' end, b.booking_number), v_reason,
    jsonb_build_object('assigned_to', b.sales_claim_by, 'path_staff', '/staff/bookings/' || b.booking_number));
  perform app.commission_sync(b.id);$n$);
-- new pay details wait for an Admin to check them (their one To do lists everyone, 2897: it tells nobody)
select pg_temp.patch_fn('app.staff_payout_submit(uuid, jsonb)', $o$  update tasks set status = 'done', completed_at = now(), completed_by = p_user, completion_note = 'Pay details entered'$o$,
$n$  perform app.staff_alert('staff_request', 'user', p_user, 'pay:' || v_id, left('Pay details to verify: ' || v_name, 140),
    'Confirm them with the person, then press Verify on Staff.', jsonb_build_object('queue', 'admin', 'by', p_user, 'path_admin', '/admin/settings/staff#pay-check'));
  update tasks set status = 'done', completed_at = now(), completed_by = p_user, completion_note = 'Pay details entered'$n$);
select pg_temp.patch_fn('app.staff_payout_verify(uuid, jsonb)', $o$  return jsonb_build_object('id', x.id$o$, $n$  perform app.staff_alert('staff_request_decided', 'user', x.user_id, 'pay:' || x.id, 'Your pay details are verified', 'Your pay goes to the account you entered.',
    jsonb_build_object('assigned_to', x.user_id, 'path_staff', case when app.user_is_field(x.user_id) then '/staff/field/profile' else '/staff/profile' end));
  return jsonb_build_object('id', x.id$n$);
-- a shift swap: the person who asked hears the answer (their own withdrawal needs none)
select pg_temp.patch_fn('app.fx_swap_answer(uuid, jsonb)', $o$    return jsonb_build_object('id', o.id, 'status', 'declined');$o$, $n$    if o.from_staff <> p_user then
      perform app.staff_alert('staff_request_decided', 'field_shift_offer', o.id, 'swap', 'Declined: your shift swap', format('You keep your %s.', app.fx_shift_words(a.starts_at, a.ends_at)),
        jsonb_build_object('assigned_to', o.from_staff, 'path_staff', '/staff/field/shifts'));
    end if;
    return jsonb_build_object('id', o.id, 'status', 'declined');$n$);
select pg_temp.patch_fn('app.fx_swap_answer(uuid, jsonb)', $o$  return jsonb_build_object('id', o.id, 'status', 'swapped');$o$, $n$  perform app.staff_alert('staff_request_decided', 'field_shift_offer', o.id, 'swap', 'Approved: your shift swap', format('Your shift is now %s.', app.fx_shift_words(b.starts_at, b.ends_at)),
    jsonb_build_object('assigned_to', o.from_staff, 'path_staff', '/staff/field/shifts'));
  return jsonb_build_object('id', o.id, 'status', 'swapped');$n$);
-- onboarding: Fleet and the Admins are asked (staff_onboarding_approve); the person waiting hears the answer
select pg_temp.patch_fn('app.staff_onboarding_approve(uuid, jsonb)', $o$  return jsonb_build_object('user', v_user, 'onboarded'$o$, $n$  perform app.staff_alert('staff_request_decided', 'user', v_user, 'onboarding ok:' || (extract(epoch from now()))::bigint, 'Approved: your onboarding', 'You can start work in your portal.',
    jsonb_build_object('assigned_to', v_user, 'path_staff', case when app.user_is_field(v_user) then '/staff/field' else '/staff' end));
  return jsonb_build_object('user', v_user, 'onboarded'$n$);
select pg_temp.patch_fn('app.staff_onboarding_reject(uuid, jsonb)', $o$  return jsonb_build_object('user', v_user, 'rejected'$o$, $n$  perform app.staff_alert('staff_request_decided', 'user', v_user, 'onboarding:' || (extract(epoch from now()))::bigint, 'Declined: your onboarding', left(v_reason, 240),
    jsonb_build_object('assigned_to', v_user, 'path_staff', '/staff/welcome'));
  return jsonb_build_object('user', v_user, 'rejected'$n$);
-- the Admin's notice of a refund said "Approval needed: Approval"
select pg_temp.patch_fn('app.va_do_pre0071(uuid, text, jsonb)', $o$'what', 'refund',$o$, $n$'what', 'refund', 'approval_type', 'refund', 'approval_subject', 'Booking ' || b.booking_number,$n$);
-- an expense card the person asked for is issued by itself: they hear that it is there
select pg_temp.patch_fn('public.server_staff_card_result(uuid, jsonb)', $o$  if p ? 'error' and$o$, $n$  if c.requested_by = c.user_id and c.state <> 'issued' and p ->> 'state' = 'issued' then
    perform app.staff_alert('staff_request_decided', 'staff_card', c.id, 'issued', 'Your expense card is ready', 'Open your portal to see it.',
      jsonb_build_object('assigned_to', c.user_id, 'path_staff', case when app.user_is_field(c.user_id) then '/staff/field' else '/staff' end));
  end if;
  if p ? 'error' and$n$);

-- an account deletion asked by a staff member or a car owner opened the home page: the To do it made is where it is done (a renter's opens the renter)
select pg_temp.patch_fn('app.sa_account_deletion()', $o$jsonb_build_object('path_admin', '/admin')$o$,
  $n$jsonb_build_object('path_admin', coalesce((select '/admin/renters/' || r.id from renters r where r.user_id = new.user_id limit 1), '/admin/tasks?queue=admin'))$n$);
-- a name change opens where Approve and Decline are, on the first screen, not the Admin's front page
select pg_temp.patch_fn('app.name_change_alert()', $o$jsonb_build_object('path_admin', '/admin',$o$, $n$jsonb_build_object('path_admin', (select coalesce(
        (select '/admin/settings/staff' from staff_profiles s where s.user_id = n.user_id), (select '/admin/owners/' || o.id from owners o where o.user_id = n.user_id limit 1),
        (select '/admin/investors/' || i.id from investors i where i.user_id = n.user_id limit 1), '/admin') from (select x.user_id from name_change_requests x where x.id = new.related_id) n),$n$);

-- "asks for staff access back" opened a scorecard: it opens Staff, where Unlock is
select pg_temp.patch_fn('public.server_staff_restore_request(uuid)', $o$'path_admin', '/admin/staff'$o$, $n$'path_admin', '/admin/settings/staff'$n$);

-- pay details could be verified only on a hire's application page: somebody added without an application had no Verify button anywhere
create function app.staff_payout_waiting(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', coalesce(u.full_name, u.email), 'shown', app.staff_payout_masked(x), 'at', x.created_at) order by x.created_at), '[]'::jsonb)
            from staff_payout_accounts x join users u on u.id = x.user_id where x.is_current and x.verified_at is null and u.status in ('invited', 'active'));
end $$;
do $do$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception '7554: app.door does not start with begin'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || $b$  if p_call = 'admin_read' and p_name = 'staff_payout_waiting' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_payout_waiting(p_user);
  end if;
$b$);
end $do$;

revoke all on function app.staff_payout_waiting(uuid), app.staff_request_path(tasks, uuid), app.staff_request_alert(), app.staff_request_answered() from public, anon, authenticated;
grant execute on function app.staff_payout_waiting(uuid), app.staff_request_path(tasks, uuid), app.staff_request_alert(), app.staff_request_answered() to service_role;

-- the locks on tasks come last
create trigger tasks_staff_request after insert on tasks for each row when (new.created_by is not null) execute function app.staff_request_alert();
create trigger tasks_staff_request_answered after update of status on tasks for each row
  when ((new.created_by is not null or new.task_type = 'approve_tracker_disable') and old.status in ('open', 'in_progress', 'waiting') and new.status in ('done', 'cancelled')) execute function app.staff_request_answered();
