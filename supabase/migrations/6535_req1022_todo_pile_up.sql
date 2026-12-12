-- 6535 (REQ-1022, owner Dec 11: "Staff tasks open 913, 466 overdue ... you have to sort through everything and resolve that").
-- Cause of the pile-up (live list of Dec 12, 912 open): app.job_todo_sweep (5102) only closed To do's of a few types.
-- Most of the pile had no rule at all, so it grew for six weeks:
--   * live_rental_* checks, verify_renter, signature reviews, review_extension and similar for bookings that were
--     returned, closed, cancelled or expired long ago (CC-10004, CC-10008, CC-10019, CC-10022, CC-10023 ... from October);
--   * "Add the photos and readings", "Schedule the detail", "Owner document uploaded", a renter's reply nobody answered,
--     a sample car enquiry, a phone to check: every one is moot after two weeks, none had an expiry.
-- This adds both rules to the hourly sweep, and one run of it closes the existing pile (each To do gets its reason in
-- completion_note, the sweep writes one audit line). Money To do's (deposit release and review, payouts, refunds,
-- prepared money, owner debit, statements) are never closed here: a person does those. Re-run safe.

alter function app.dh_resolved_tasks() rename to dh_resolved_tasks_pre6535;
create function app.dh_resolved_tasks() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.dh_resolved_tasks_pre6535()
  union all
  -- checks and follow-ups that only matter while the rental is live or the request is open
  select t.id, 'The rental is over (the booking is ' || replace(b.status::text, '_', ' ') || ')'
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting')
     and t.task_type in ('live_rental_agreement', 'live_rental_car_status', 'live_rental_condition', 'live_rental_coverage',
                         'live_rental_deposit', 'live_rental_identity', 'live_rental_insurance', 'verify_renter',
                         'signature_name_review', 'signature_id_review', 'agreement_signature_waiting', 'review_extension',
                         'collect_upfront', 'deposit_hold_expiring', 'deposit_hold_lapsed', 'late_return_decision',
                         'self_handover_review', 'renter_message')
     and b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')
$$;

-- follow-ups and records that lose their point after a while (the 7 and 1 day rules of 5102 stay)
create or replace function app.todo_expires_after(p_type text) returns interval
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p_type in ('capture_follow_up', 'visitor_follow_up', 'chat_contact', 'phone_missed_call', 'expired_offer_lead', 'owner_unfinished_application', 'chat_request',
                    'schedule_detail')
      then interval '7 days'
    when p_type in ('handover_details', 'check_owner_document', 'renter_message', 'sample_car_enquiry', 'account_phone_review',
                    'game_lead_follow_up', 'lead_phone_ask')
      then interval '14 days'
    when p_type in ('field_slot_unclaimed', 'field_shift_unclaimed', 'job_unacknowledged', 'site_alert', 'job_failed') then interval '1 day'
    when p_type in ('field_under_minimum', 'field_shift_no_one', 'field_jobs_no_shift', 'field_clock_open') then interval '3 days'
  end
$$;
