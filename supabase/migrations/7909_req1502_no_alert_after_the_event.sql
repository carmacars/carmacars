-- REQ-1502: no alert, email, text or push goes out about something already over. Every message of the site says when it is over
-- (over_when, on the notification catalogue and on the staff alert rules); one function answers for all of them, and it is asked
-- twice: when the message is made, and again when it is sent (quiet hours, merging and retries can hold it for hours).
-- A test fails for a message that does not say (supabase/tests/99_r35w_booking_ops.sql).
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7909: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- when each message is over
alter table notification_catalogue add column if not exists over_when text;
alter table staff_alert_rules add column if not exists over_when text;
comment on column notification_catalogue.over_when is 'When this message is no longer worth sending (app.alert_over): never, by_rule, job, pickup, pickup_time, return, return_time, offer, ... or hours:N. Every row says (REQ-1502)';
comment on column staff_alert_rules.over_when is 'The same as notification_catalogue.over_when, for one staff alert rule (REQ-1502)';

update notification_catalogue c set over_when = m.w from (values
  ('by_rule', array['staff_alert_normal', 'staff_alert_urgent']),
  -- a field job: done, taken off, or its pickup or return already recorded
  ('job', array['staff_field_job_assigned', 'staff_field_job_changed']),
  -- before the car goes out
  ('pickup_time', array['renter_pickup_soon', 'renter_pickup_details', 'renter_booking_reminder']),
  ('pickup', array['renter_identity_needed', 'renter_coverage_needed', 'staff_pickup_unrecorded', 'staff_pickup_unrecorded_admin']),
  -- before the car is back
  ('return_time', array['renter_return_soon', 'renter_return_reminder', 'renter_return_details']),
  ('return', array['renter_return_due', 'renter_late_return_first', 'renter_late_return_final', 'renter_trip_checkin', 'renter_driving_notice',
                   'staff_late_return_alert', 'staff_not_back', 'staff_not_back_admin', 'owner_late_return']),
  ('visit', array['renter_checkin_reminder', 'renter_checkin_followup', 'staff_checkin_today']),
  -- requests, offers and changes: answered
  ('request', array['staff_booking_request_new', 'staff_request_waiting', 'staff_request_open_to_sales']),
  ('offer', array['renter_offer_ready', 'renter_offer_reminder', 'renter_recovery_offer']),
  ('offer_back', array['renter_offer_expired']),
  ('unpaid', array['renter_balance_overdue', 'renter_recovery_pay']),
  ('deposit', array['renter_deposit_declined', 'staff_deposit_link_not_sent']),
  ('status:requested', array['staff_change_request_received', 'staff_extension_requested', 'staff_disable_approval_needed']),
  ('status:proposed', array['renter_change_proposed', 'renter_change_proposal_reminder']),
  ('status:approved', array['renter_extension_approved']),
  ('status:open', array['renter_request_needs_info']),
  ('signed', array['renter_agreement_ready', 'renter_driver_link']),
  ('review', array['staff_identity_review']),
  ('task', array['staff_approval_needed']),
  ('answered', array['staff_chat_waiting']),
  ('site', array['staff_site_alert']),
  ('meeting', array['owner_lead_meeting_reminder', 'owner_lead_meeting_booked', 'owner_lead_meeting_link']),
  ('interview', array['applicant_reminder', 'applicant_confirm', 'applicant_booked']),
  -- a list or a summary of one day
  ('day', array['staff_field_jobs_today', 'staff_field_jobs_tomorrow', 'staff_digest_morning_admin', 'staff_digest_morning_va_cs', 'staff_digest_morning_va_finance',
                'staff_digest_morning_va_fleet', 'staff_digest_morning_va_sales', 'staff_digest_eod_admin', 'staff_digest_eod_va_cs', 'staff_digest_eod_va_finance',
                'staff_digest_eod_va_fleet', 'staff_digest_eod_va_sales', 'staff_deposit_release_due', 'staff_deposit_review_due', 'marketing_greeting']),
  ('hours:3', array['staff_hot_visitor', 'staff_digest_hourly']),
  ('hours:24', array['renter_promo_expiry_1d', 'renter_game_code_reminder']),
  ('hours:48', array['renter_promo_expiry_3d', 'renter_game_code_reminder_3d', 'renter_rewards_expiring_7d', 'renter_rewards_free_day_ending'])
) m(w, codes) where c.code = any (m.codes);
-- what is left reports something that happened, or asks for something that stays due: it is never over
update notification_catalogue set over_when = 'never' where over_when is null;

update staff_alert_rules r set over_when = m.w from (values
  ('job', array['job_assigned', 'job_started', 'job_late', 'field_job_not_covered']),
  ('pickup', array['agreement_unsigned_pickup', 'insurance_missing', 'insurer_claim_missing', 'renter_waiting_at_pickup']),
  ('return_time', array['booking_return_soon']),
  ('return', array['booking_return_due', 'booking_not_back', 'tracker_afterhours']),
  ('request', array['booking_requested']),
  ('offer', array['offer_expiring']),
  ('offer_back', array['staff_offer_reopen_ask']),
  ('unpaid', array['finance_payment_due']),
  ('deposit', array['deposit_pending_overdue']),
  ('review', array['licence_review']),
  ('status:requested', array['override_requested']),
  ('status:pending', array['shift_claim_pending']),
  ('shift', array['field_shift_offer', 'field_shift_swap', 'field_shift_no_one', 'field_shift_unclaimed', 'field_slot_unclaimed']),
  ('task', array['work_assigned']),
  ('answered', array['staff_unanswered', 'lead_unanswered', 'missed_call_person']),
  ('site', array['ses_sandbox', 'texts_not_sending']),
  ('meeting', array['meeting_soon']),
  ('escalated', array['escalation', 'escalation_duty']),
  ('day', array['cash_summary', 'evening_wrap',
                'morning_brief_admin', 'morning_brief_staff', 'staff_late', 'staff_clock_reminder', 'req_stale']),
  ('hours:1', array['admin_call_soon', 'townhall_soon', 'insurer_on_call', 'insurer_on_call_admin', 'win_visitors_live']),
  ('hours:3', array['interview_reminder', 'townhall_reminder', 'staff_idle', 'staff_va_idle', 'staff_break_long', 'field_clock_open', 'visitor_signal', 'staff_hot_visitor'])
) m(w, rules) where r.rule = any (m.rules);
update staff_alert_rules set over_when = 'never' where over_when is null;

alter table notification_catalogue add constraint notification_catalogue_over_when_check
  check (over_when ~ '^(never|by_rule|job|pickup|pickup_time|return|return_time|visit|request|offer|offer_back|unpaid|deposit|signed|review|task|answered|site|meeting|interview|day|shift|escalated|hours:[0-9]+|status:[a-z_]+)$');
alter table staff_alert_rules add constraint staff_alert_rules_over_when_check
  check (over_when ~ '^(never|job|pickup|pickup_time|return|return_time|visit|request|offer|offer_back|unpaid|deposit|signed|review|task|answered|site|meeting|interview|day|shift|escalated|hours:[0-9]+|status:[a-z_]+)$');

-- ---------------------------------------------------------------- is it over?
create or replace function app.alert_over_when(p_code text, p_payload jsonb) returns text
 language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when c.over_when = 'by_rule' then coalesce((select r.over_when from staff_alert_rules r where r.rule = p_payload ->> 'rule'), 'never') else coalesce(c.over_when, 'never') end
    from notification_catalogue c where c.code = p_code $$;

-- Why this message is over, or null: then it goes. A check that fails lets it go too: a message too many is better than one lost.
-- p_now may be a later day a test plays: an age is measured with the earlier of the two clocks.
create or replace function app.alert_over(e app_events, p_now timestamptz default now()) returns text
 language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  w text := app.alert_over_when(e.code, e.payload);
  v_now timestamptz := least(p_now, now());
  v_who uuid;
  v_id uuid;
  v text;
  v_time timestamptz;
  v_epoch bigint;
  b bookings;
  j field_jobs;
  x app_events;
begin
  if w is null or w = 'never' then return null; end if;

  -- an answer that came within minutes still leaves the news worth telling; what it held for longer is checked again when it is sent
  if (w in ('visit', 'request', 'offer', 'offer_back', 'unpaid', 'deposit', 'signed', 'review', 'task', 'answered', 'site') or w like 'status:%')
     and e.created_at > v_now - interval '10 minutes' and e.code not in ('staff_request_waiting', 'staff_request_open_to_sales') then return null; end if;

  if w = 'day' then
    return case when app.local_date(e.created_at) < app.local_date(v_now) then 'it was for an earlier day' end;
  elsif w like 'hours:%' then
    return case when e.created_at < v_now - make_interval(hours => split_part(w, ':', 2)::integer) then 'its time has passed' end;

  elsif w = 'job' then
    v_id := coalesce(nullif(e.payload ->> 'job_id', '')::uuid, nullif(e.payload ->> 'field_job_id', '')::uuid, case when e.entity = 'field_job' then e.entity_id end);
    select * into j from field_jobs where id = v_id;
    if j.id is null then return null; end if;
    if j.status = 'done' then return 'the job is done'; end if;
    if app.leg_recorded(j.kind, j.booking_id) then return 'the pickup or return is already recorded'; end if;
    if j.status = 'cancelled' then
      if coalesce((e.payload ->> 'job_cancelled')::boolean, false) then
        return case when j.scheduled_at < v_now - interval '2 hours' then 'the job''s time has passed' end;
      end if;
      return 'the job was cancelled';
    end if;
    v_who := coalesce(nullif(e.payload ->> 'recipient_user_id', ''), nullif(e.payload ->> 'assigned_to', ''))::uuid;
    if e.code = 'staff_field_job_assigned' or e.payload ->> 'rule' in ('job_assigned', 'field_job_not_covered', 'job_late') then
      if v_who is not null and j.assigned_to is distinct from v_who then return 'the job went to someone else'; end if;
      if j.status = 'in_progress' then return 'the job has started'; end if;
      if j.status = 'acknowledged' and e.payload ->> 'rule' = 'field_job_not_covered' then return 'the job was acknowledged'; end if;
    end if;
    return null;

  elsif w = 'task' then
    select t.status into v from tasks t where t.id = case when e.entity = 'task' then e.entity_id end;
    return case when v in ('done', 'cancelled') then 'the To do is closed' end;
  elsif w = 'site' then
    return case when e.entity = 'site_alert' and exists (select 1 from site_alerts s where s.id = e.entity_id and s.resolved_at is not null) then 'the problem is solved' end;
  elsif w = 'signed' then
    return case when exists (select 1 from rental_agreement_signers g where g.id = case when e.entity = 'rental_agreement_signer' then e.entity_id else nullif(e.payload ->> 'signer_id', '')::uuid end and g.signed_at is not null) then 'already signed'
                when exists (select 1 from rental_agreements a where a.id = case when e.entity = 'rental_agreement_signer' then (select g.agreement_id from rental_agreement_signers g where g.id = e.entity_id) else e.entity_id end and a.status in ('voided', 'superseded')) then 'the agreement was replaced' end;
  elsif w = 'meeting' then
    return case when exists (select 1 from meetings m where m.id = e.entity_id and (m.status = 'cancelled' or m.starts_at < v_now)) then 'the meeting is over or cancelled' end;
  elsif w = 'interview' then
    return (select case when a.status in ('withdrawn', 'rejected', 'declined', 'hired') then 'the application is closed'
                        when i.starts_at < v_now then 'the interview time has passed' end
              from job_applications a left join interview_slots i on i.id = a.slot_id where a.id = e.entity_id);
  elsif w = 'shift' then
    if e.entity = 'field_shift_offer' then
      return (select case when o.starts_at < v_now then 'the shift has started' when o.status <> 'open' then 'the shift was taken or withdrawn' end from field_shift_offers o where o.id = e.entity_id);
    elsif e.entity = 'field_shift_slot' then
      return (select case when s.ends_at < v_now or s.cancelled_at is not null then 'the shift is over or cancelled' end from field_shift_slots s where s.id = e.entity_id);
    end if;
    return null;
  elsif w = 'answered' then
    if e.entity = 'chat_conversation' then
      return (select case when c.status <> 'waiting' then 'the chat was answered' end from chat_conversations c where c.id = e.entity_id);
    elsif e.entity = 'phone_thread' and app.missed_call_person_since(e.entity_id, e.created_at) then
      return 'a person answered them';
    end if;
    return null;
  elsif w = 'escalated' then
    -- "nobody opened this": over when what it was about is over
    select a.* into x from notifications n join app_events a on a.id = n.event_id where n.id = e.entity_id;
    if x.id is null or x.payload ->> 'rule' in ('escalation', 'escalation_duty') then return null; end if;
    return app.alert_over(x, p_now);
  elsif w like 'status:%' then
    v := case e.entity
           when 'booking_change_request' then (select s.status from booking_change_requests s where s.id = e.entity_id)
           when 'booking_extension' then (select s.status from booking_extensions s where s.id = e.entity_id)
           when 'booking_info_request' then (select s.status from booking_info_requests s where s.id = e.entity_id)
           when 'booking_override' then (select s.status from booking_overrides s where s.id = e.entity_id)
           when 'tracker_command' then (select s.status from tracker_commands s where s.id = e.entity_id)
           when 'shift_claim' then (select s.status from shift_claims s where s.id = e.entity_id) end;
    return case when v <> split_part(w, ':', 2) then 'already answered: ' || replace(v, '_', ' ') end;
  end if;

  -- what is left is about a booking
  select * into b from bookings where id = app.event_booking(e);
  if b.id is null then return null; end if;
  -- the notice carries the time it was made for (":1767225600"): another time now, another notice
  if w in ('pickup_time', 'return_time', 'return') then
    v_epoch := substring(e.dedupe_key from ':r?(\d{10})(?:$|:|\|)')::bigint;   -- a whole part of the key, never digits inside an id
  end if;
  if w in ('pickup', 'pickup_time', 'return', 'return_time', 'visit', 'deposit', 'review') and b.status in ('cancelled', 'no_show', 'declined', 'expired') then
    return 'the booking is ' || replace(b.status::text, '_', ' ');
  end if;
  case w
    when 'pickup', 'pickup_time' then
      if app.leg_recorded('handover', b.id) then return 'the car already went out'; end if;
      if w = 'pickup_time' and b.pickup_at < v_now then return 'the pickup time has passed'; end if;
      if w = 'pickup_time' and v_epoch <> extract(epoch from b.pickup_at)::bigint then return 'the pickup time changed'; end if;
    when 'return', 'return_time' then
      if app.leg_recorded('return_check_in', b.id) then return 'the car is already back'; end if;
      if w = 'return_time' and b.return_at < v_now then return 'the return time has passed'; end if;
      if v_epoch <> extract(epoch from b.return_at)::bigint and v_epoch is distinct from extract(epoch from app.agreed_return(b.id))::bigint then return 'the return time changed'; end if;
    when 'visit' then
      if app.leg_recorded('return_check_in', b.id) then return 'the car is already back'; end if;
      if not exists (select 1 from checkin_visits c where c.booking_id = b.id and c.status in ('due', 'booked')) then return 'the visit is done or cancelled'; end if;
    when 'request' then
      if b.status <> 'requested' then return 'the request was answered'; end if;
    when 'offer' then
      if b.status <> 'offered' then return 'the offer is no longer open'; end if;
      if b.offer_expires_at < v_now then return 'the offer has expired'; end if;
    when 'offer_back' then
      if b.status not in ('expired', 'cancelled', 'requested', 'declined') then return 'the booking is open again'; end if;
    when 'unpaid' then
      if e.entity = 'booking_statement' then   -- what is owed after the trip: its own statement says, not the booking's first payment
        return (select case when t.paid_at is not null or t.charges_cents + t.hst_cents - t.deposit_applied_cents - t.charged_to_card_cents <= 0 then 'already paid' end from booking_statements t where t.id = e.entity_id);
      end if;
      if b.status in ('cancelled', 'no_show', 'declined') then return 'the booking is ' || replace(b.status::text, '_', ' '); end if;
      if e.payload ->> 'rule' = 'finance_payment_due' then return case when app.booking_owed_cents(b.id) = 0 then 'already paid' end; end if;
      if b.status not in ('requested', 'offered', 'pending_payment') and coalesce(app.booking_part_open(b.id, 'rental'), 0) + coalesce(app.booking_part_open(b.id, 'fees'), 0) <= 0 then return 'already paid'; end if;
    when 'deposit' then
      if b.deposit_waived_at is not null or exists (select 1 from deposits d where d.booking_id = b.id and d.status in ('held', 'captured')) then return 'the deposit is settled'; end if;
    when 'review' then
      if not exists (select 1 from verification_uploads u where u.booking_id = b.id and u.status in ('submitted', 'at_pickup'))
         and not exists (select 1 from coverage_proofs c where c.booking_id = b.id and c.status = 'submitted') then return 'nothing is left to review'; end if;
    else null;
  end case;
  return null;
exception when others then
  raise warning 'alert_over % %: %', e.code, e.id, sqlerrm;
  return null;
end $$;

-- the event behind a message (some are written straight into the outbox: one is made from the row)
create or replace function app.message_event(p_event bigint, p_code text, p_entity text, p_entity_id uuid, p_booking uuid, p_payload jsonb, p_at timestamptz) returns app_events
 language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare e app_events;
begin
  if p_event is not null then select * into e from app_events where id = p_event; end if;
  if e.id is null then
    e.code := p_code; e.entity := p_entity; e.entity_id := p_entity_id; e.created_at := p_at;
    e.payload := coalesce(p_payload, '{}'::jsonb) || case when p_booking is not null then jsonb_build_object('booking_id', p_booking) else '{}'::jsonb end;
  end if;
  return e;
end $$;

-- ---------------------------------------------------------------- asked when the message is made
create or replace function app.process_events(p_limit integer default null, p_now timestamptz default now()) returns integer
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v integer;
  n integer;
begin
  update app_events a set processed_at = p_now, process_note = left('over: ' || q.why, 200)
    from (select e.id, app.alert_over(e, p_now) why from app_events e where e.processed_at is null order by e.id limit coalesce(p_limit, (app.settings()).notify_event_batch) for update skip locked) q
   where a.id = q.id and q.why is not null;
  get diagnostics n = row_count;
  perform set_config('app.ntf_memo_run', gen_random_uuid()::text, true);
  v := app.process_events_pre0827(p_limit, p_now);
  perform set_config('app.ntf_memo_run', '', true);
  return v + n;
end $$;

-- ---------------------------------------------------------------- asked again when it is sent
select pg_temp.patch_fn('app.outbox_claim(integer,timestamptz)'::regprocedure,
  $o$  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$o$,
  $n$  update notification_outbox o set status = 'skipped', status_reason = left('over: ' || q.why, 120), locked_at = null, updated_at = now()   -- 7909
    from (select x.id, app.alert_over(app.message_event(x.event_id, x.code, x.entity, x.entity_id, x.booking_id, x.payload, x.created_at), p_now) why
            from notification_outbox x join notification_catalogue c on c.code = x.code and c.over_when <> 'never'
           where x.status in ('queued', 'delayed') and x.send_after <= p_now and x.created_at < now() - interval '1 minute'
           order by x.send_after limit 2000) q
   where o.id = q.id and q.why is not null and o.status in ('queued', 'delayed');
  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$n$);

select pg_temp.patch_fn('app.server_push_due(integer,text[])'::regprocedure,
  $o$  perform app.push_quiet_summary(now());$o$,
  $n$  update push_outbox o set status = 'skipped', last_error = left('over: ' || q.why, 200), locked_at = null   -- 7909
    from (select x.id, app.alert_over(app.message_event(n.event_id, n.code, n.entity, n.entity_id, null, null, n.created_at), now()) why
            from push_outbox x join notifications n on n.id = x.notification_id join notification_catalogue c on c.code = n.code and c.over_when <> 'never'
           where x.status = 'queued' and x.send_after <= now() and x.created_at < now() - interval '1 minute'
           order by x.send_after limit 2000) q
   where o.id = q.id and q.why is not null and o.status = 'queued';
  perform app.push_quiet_summary(now());$n$);

-- a driver added during the rental still signs: the link is over when it is signed or replaced, not at the pickup time
select pg_temp.patch_fn('app.outbox_stale_reason_pre5161(notification_outbox,timestamptz)'::regprocedure,
  $o$'renter_identity_needed', 'renter_coverage_needed', 'renter_driver_link')$o$, $n$'renter_identity_needed', 'renter_coverage_needed')$n$);

-- a text made from an email or an in-app notice is over with it; one written for its person says what it is about
select pg_temp.patch_fn('app.text_drop_reason(phone_outbox,timestamptz)'::regprocedure,
  $o$  return app.text_drop_reason_pre7573(o, p_now);$o$,
  $n$  declare v text;   -- 7909
  begin
    if o.notification_id is not null then
      select app.alert_over(app.message_event(x.event_id, x.code, x.entity, x.entity_id, x.booking_id, x.payload, x.created_at), p_now) into v from notification_outbox x where x.id = o.notification_id;
      if v is null then
        select app.alert_over(app.message_event(x.event_id, x.code, x.entity, x.entity_id, null, null, x.created_at), p_now) into v from notifications x where x.id = o.notification_id;
      end if;
    elsif o.sms_kind = 'not_back' and app.leg_recorded('return_check_in', o.booking_id) then v := 'the car is already back';
    elsif o.sms_kind = 'pickup_unrecorded' and app.leg_recorded('handover', o.booking_id) then v := 'the car already went out';
    end if;
    if v is not null then return left('not sent, over: ' || v, 200); end if;
  end;
  return app.text_drop_reason_pre7573(o, p_now);$n$);

-- a line that waited for a digest
select pg_temp.patch_fn('app.notify_digests(text,uuid,timestamptz)'::regprocedure,
  $o$  return app.notify_digests_pre0089(p_slot, p_run, p_now);$o$,
  $n$  update staff_digest_items d set digested_at = p_now, digest_code = 'over'   -- 7909
    from (select x.id, app.alert_over(app.message_event(x.event_id, x.code, x.entity, x.entity_id, x.booking_id, null, x.created_at), p_now) why
            from staff_digest_items x join notification_catalogue c on c.code = x.code and c.over_when not in ('never', 'day')
           where x.digested_at is null) q
   where d.id = q.id and q.why is not null;
  return app.notify_digests_pre0089(p_slot, p_run, p_now);$n$);

-- ---------------------------------------------------------------- the watch: it never comes back unseen
-- what should not exist: a job near its time with nobody on it, a job open after its event was recorded, and a message sent after it
create or replace function app.job_alert_faults(p_now timestamptz default now()) returns table (kind text, id uuid, line text, path text)
 language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select 'uncovered', j.id, format('%s, %s, %s: nobody is on it', b.booking_number, replace(j.kind, '_', ' '), app.fmt_at(j.scheduled_at)), '/admin/bookings/' || b.booking_number
    from field_jobs j join bookings b on b.id = j.booking_id
   where j.status in ('scheduled', 'acknowledged') and j.assigned_to is null and not j.catch_up and j.scheduled_at between p_now - interval '12 hours' and p_now + interval '24 hours'
     and b.status in ('confirmed', 'on_rent') and not coalesce(b.is_placeholder, false)
  union all
  select 'open_after', j.id, format('%s, %s: still open after it was recorded', b.booking_number, replace(j.kind, '_', ' ')), '/admin/bookings/' || b.booking_number
    from field_jobs j join bookings b on b.id = j.booking_id
   where j.status not in ('done', 'cancelled') and not j.catch_up and app.leg_recorded(j.kind, j.booking_id)
     and b.updated_at < p_now - interval '15 minutes'
  union all
  select 'told_after', s.id, format('%s: "%s" went out after it was over', b.booking_number, left(s.what, 80)), '/admin/bookings/' || b.booking_number
    from (select o.id, o.subject_line what, o.sent_at, o.booking_id,
                 case when o.w in ('pickup', 'pickup_time') or o.job_kind in ('handover', 'delivery') then array['on_rent', 'returned', 'closed']
                      when o.w in ('return', 'return_time') or o.job_kind in ('return_check_in', 'pickup_from_renter') then array['returned', 'closed'] else array[]::text[] end legs
            from (select m.id, m.code, coalesce(c.trigger_text, m.code) subject_line, m.sent_at, app.alert_over_when(m.code, e.payload) w, app.event_booking(e) booking_id,
                         (select f.kind from field_jobs f where f.id = e.entity_id and e.entity = 'field_job') job_kind
                    from (select x.id, x.code, x.event_id, x.sent_at from notification_outbox x where x.sent_at > p_now - interval '1 day' and x.event_id is not null
                          union all
                          select p.id, n.code, n.event_id, p.sent_at from push_outbox p join notifications n on n.id = p.notification_id where p.sent_at > p_now - interval '1 day' and n.event_id is not null) m
                    join app_events e on e.id = m.event_id join notification_catalogue c on c.code = m.code and c.over_when <> 'never') o
           where o.w in ('job', 'pickup', 'pickup_time', 'return', 'return_time')) s
    join bookings b on b.id = s.booking_id
   where exists (select 1 from status_history h where h.entity = 'booking' and h.entity_id = b.id and h.changed_at < s.sent_at - interval '10 minutes' and h.changed_at > s.sent_at - interval '30 days'
                   and h.to_status = any (s.legs)) and b.status::text = any (s.legs) $$;

alter function app.data_health(timestamptz) rename to data_health_pre7909;
create function app.data_health(p_now timestamptz default now()) returns jsonb
 language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r jsonb := app.data_health_pre7909(p_now);
  c jsonb;
begin
  c := app.dh_check('job_alerts', 'Jobs and their alerts', 'A job near its time with nobody on it, a job still open after its pickup or return was recorded, or an alert sent after the event',
    (select coalesce(jsonb_agg(app.dh_item(f.id, f.line, f.path) order by f.kind, f.line), '[]'::jsonb) from app.job_alert_faults(p_now) f), '/admin/field-jobs');
  return jsonb_set(jsonb_set(r, '{checks}', (r -> 'checks') || jsonb_build_array(c)), '{issues}', to_jsonb((r ->> 'issues')::integer + (c ->> 'count')::integer));
end $$;
create or replace function app.data_health_keys(p_fn text) returns text[] language sql immutable as $$
  select case p_fn when 'finance' then app.data_health_keys_pre2810(p_fn) || array['deposit_without_money']
                   when 'fleet' then app.data_health_keys_pre2810(p_fn) || array['job_alerts'] else app.data_health_keys_pre2810(p_fn) end $$;
comment on function app.data_health(timestamptz) is 'Data health (7909: jobs without a person, jobs open after their event, alerts sent after the event)';

do $$
declare f text;
begin
  foreach f in array array['alert_over_when(text,jsonb)', 'alert_over(app_events,timestamptz)', 'message_event(bigint,text,text,uuid,uuid,jsonb,timestamptz)',
                           'job_alert_faults(timestamptz)', 'data_health(timestamptz)'] loop
    execute format('revoke all on function app.%s from public, anon, authenticated', f);
    execute format('grant execute on function app.%s to service_role', f);
  end loop;
end $$;
