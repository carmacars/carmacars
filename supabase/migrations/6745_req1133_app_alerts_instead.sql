-- REQ-1133 (Abbas Dec 13 2026, via the alerts thread): "all mapped push notifications are setup? And push notifs
-- replace text / email if they select that in the app".
-- 1. One switch per person, "App alerts instead of texts and emails" (notify_profiles.app_instead). With it on, a notice
--    whose type has its phone alert on, whose catalogue entry has a push topic, and that the person's phone app takes
--    (a store app subscription with that topic) is not emailed or texted: the alert carries it. Locked types (codes,
--    legal, receipts, charges) keep their email and text, as they ignore every preference. No app on a phone: nothing
--    changes, so nobody loses a message.
-- 2. Every customer and staff notice that a person acts on gets a push topic (0300: a notice without one never goes to
--    a phone). Codes and sign-in links, summaries and digests, marketing, insurer and applicant mail stay without.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6745: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the switch
alter table notify_profiles add column if not exists app_instead boolean not null default false;
comment on column notify_profiles.app_instead is 'REQ-1133 (6745): App alerts instead of texts and emails. On: an optional notice the phone app alerts (type push on, a catalogue push topic, a store app that takes the topic) is not emailed or texted.';

-- does the person's phone app carry this notice, so its email and text can stay unsent?
create function app.notify_app_covers(p_user uuid, p_code text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_user is not null
     and coalesce((select f.app_instead from notify_profiles f where f.subject_kind = 'user' and f.subject_id = p_user), false)
     and coalesce((app.settings()).push_enabled, true)
     and exists (select 1 from notification_catalogue c join push_subscriptions ps on ps.user_id = p_user and ps.kind = 'fcm'
                  where c.code = p_code and c.push_topic is not null and c.category <> 'marketing'
                    and c.push_topic = any (coalesce(ps.topics, app.push_topics(p_user))))
$$;
revoke all on function app.notify_app_covers(uuid, text) from public, anon, authenticated;
grant execute on function app.notify_app_covers(uuid, text) to service_role;

-- the email (and the text it plans): stays unsent where the app alert carries it
select pg_temp.patch_fn('app.notify_pref_outbox()'::regprocedure,
  $o$  if f.locked then return new; end if;
  -- the text$o$,
  $n$  if f.locked then return new; end if;
  -- REQ-1133: App alerts instead of texts and emails
  if f.push and f.cadence = 'instant' and app.notify_app_covers(v_user, new.code) then
    new.sms_planned := false;
    if new.status in ('queued', 'delayed') then
      new.status := 'suppressed';
      new.status_reason := 'not sent: the app alert carries it (App alerts instead of texts and emails)';
    end if;
    return new;
  end if;
  -- the text$n$);

-- a text queued on its own (not through the email): the same
select pg_temp.patch_fn('app.notify_pref_text()'::regprocedure,
  $o$  if f.locked then return new; end if;
  if not f.sms or f.cadence <> 'instant' then$o$,
  $n$  if f.locked then return new; end if;
  if f.push and f.cadence = 'instant' and app.notify_app_covers(v_user, v_code) then
    new.status := 'skipped';
    new.status_reason := 'not sent: the app alert carries it (App alerts instead of texts and emails)';
    return new;
  end if;
  if not f.sms or f.cadence <> 'instant' then$n$);

-- the Notifications page: the switch, and whether a phone app is signed in
select pg_temp.patch_fn('app.notify_prefs_state(text, uuid, text)'::regprocedure,
  $o$'cadence', coalesce(f.cadence, 'instant'), 'all_off', coalesce(f.all_off, false)),$o$,
  $n$'cadence', coalesce(f.cadence, 'instant'), 'all_off', coalesce(f.all_off, false), 'app_instead', coalesce(f.app_instead, false)),$n$);
select pg_temp.patch_fn('app.notify_prefs_state(text, uuid, text)'::regprocedure,
  $o$'push', jsonb_build_object('on', coalesce(s.push_enabled, true) and p_kind = 'user', 'devices', v_devices),$o$,
  $n$'push', jsonb_build_object('on', coalesce(s.push_enabled, true) and p_kind = 'user', 'devices', v_devices,
                    'app', (select count(*) from push_subscriptions ps where p_kind = 'user' and ps.user_id = p_id and ps.kind = 'fcm')),$n$);

-- saving it; switching an email or a text back on for one kind ends "instead" (that kind would stay silent otherwise)
select pg_temp.patch_fn('app.notify_prefs_save(text, uuid, jsonb, uuid)'::regprocedure,
  $o$if v_on then update notify_profiles set all_off = false, updated_by = p_by where subject_kind = p_kind and subject_id = p_id and all_off; end if;$o$,
  $n$if v_on then update notify_profiles set all_off = false, updated_by = p_by where subject_kind = p_kind and subject_id = p_id and all_off; end if;
    if v_on and v_ch in ('email', 'text') then update notify_profiles set app_instead = false, updated_by = p_by where subject_kind = p_kind and subject_id = p_id and app_instead; end if;$n$);
select pg_temp.patch_fn('app.notify_prefs_save(text, uuid, jsonb, uuid)'::regprocedure,
  $o$if p ?| array['quiet_on', 'quiet_from', 'quiet_until', 'cadence', 'all_off'] then$o$,
  $n$if p ? 'app_instead' and p_kind <> 'user' then raise exception 'App alerts need the CarmaCars app' using errcode = '22023'; end if;
  if p ?| array['quiet_on', 'quiet_from', 'quiet_until', 'cadence', 'all_off', 'app_instead'] then$n$);
select pg_temp.patch_fn('app.notify_prefs_save(text, uuid, jsonb, uuid)'::regprocedure,
  $o$insert into notify_profiles (subject_kind, subject_id, quiet_on, quiet_from, quiet_until, cadence, all_off, updated_by)$o$,
  $n$insert into notify_profiles (subject_kind, subject_id, quiet_on, quiet_from, quiet_until, cadence, all_off, app_instead, updated_by)$n$);
select pg_temp.patch_fn('app.notify_prefs_save(text, uuid, jsonb, uuid)'::regprocedure,
  $o$coalesce((p ->> 'all_off')::boolean, false), p_by)$o$,
  $n$coalesce((p ->> 'all_off')::boolean, false), coalesce((p ->> 'app_instead')::boolean, false), p_by)$n$);
select pg_temp.patch_fn('app.notify_prefs_save(text, uuid, jsonb, uuid)'::regprocedure,
  $o$all_off = case when p ? 'all_off' then (p ->> 'all_off')::boolean else notify_profiles.all_off end,$o$,
  $n$all_off = case when p ? 'all_off' then (p ->> 'all_off')::boolean else notify_profiles.all_off end,
           app_instead = case when p ? 'app_instead' then (p ->> 'app_instead')::boolean else notify_profiles.app_instead end,$n$);

-- ================================================================ 2. a push topic for every notice a person acts on
update notification_catalogue c set push_topic = t.topic
  from (values
    -- documents to sign, read or check
    ('owner_agreement_to_sign', 'documents'), ('owner_permit_filed', 'documents'), ('owner_plate_needed', 'documents'),
    ('owner_data_check', 'documents'), ('renter_data_check', 'documents'), ('staff_data_check', 'documents'),
    ('admin_company_document_signed', 'documents'), ('admin_company_document_to_sign', 'documents'),
    ('staff_agreement_reminder', 'documents'), ('staff_owner_form_uploaded', 'documents'),
    ('staff_monthly_statements_pdfs', 'documents'), ('staff_monthly_statements_ready', 'documents'),
    ('staff_statements_ready_for_approval', 'documents'), ('staff_car_photos_ready', 'documents'),
    ('staff_listing_ready_for_review', 'documents'), ('staff_listing_similarity', 'documents'),
    ('staff_exit_notice_received', 'documents'), ('staff_expiry_watch', 'documents'),
    -- money
    ('owner_car_cost_added', 'payments'), ('owner_payout_bank_needed', 'payments'), ('partner_invoice', 'payments'),
    ('partner_payout_bank_needed', 'payments'), ('partner_payout_sent', 'payments'), ('renter_return_claim_denied', 'payments'),
    ('staff_pay_statement', 'payments'), ('staff_payout_bank_needed', 'payments'), ('staff_commission_approved', 'payments'),
    ('staff_owner_debit_exception', 'payments'), ('staff_owner_debit_run', 'payments'), ('staff_payouts_due', 'payments'),
    ('staff_insurer_invoice_due', 'payments'), ('staff_owner_invoice_failed', 'payments'), ('staff_refund_failed', 'payments'),
    ('staff_refund_issued', 'payments'), ('staff_toll_ticket_logged', 'payments'), ('staff_toll_ticket_unmatched', 'payments'),
    ('staff_deposit_link_not_sent', 'payments'),
    -- requests
    ('owner_buyout_requested', 'requests'), ('owner_buyout_decided', 'requests'), ('staff_buyout_requested', 'requests'),
    ('renter_continue_request', 'requests'), ('staff_request_open_to_sales', 'requests'), ('partner_signup_received', 'requests'),
    ('partner_signup_approved', 'requests'), ('partner_signup_declined', 'requests'),
    -- bookings and handovers
    ('owner_trip_completed', 'bookings'), ('renter_winter_tire_changed', 'bookings'), ('staff_insurer_rental_added', 'bookings'),
    ('owner_late_return', 'handovers'), ('staff_return_findings', 'handovers'),
    -- messages
    ('staff_chat_waiting', 'messages'), ('staff_review_received', 'messages'),
    -- the rest a person acts on: meetings, calls, access, rewards, the site
    ('owner_lead_meeting_booked', 'alerts'), ('owner_lead_meeting_cancelled', 'alerts'), ('owner_lead_meeting_link', 'alerts'),
    ('owner_lead_meeting_reminder', 'alerts'), ('admin_call_invite', 'alerts'), ('admin_call_cancelled', 'alerts'),
    ('staff_calendar_invite', 'alerts'), ('staff_calendar_cancelled', 'alerts'), ('staff_townhall_invite', 'alerts'),
    ('staff_townhall_cancelled', 'alerts'), ('staff_team_group', 'alerts'), ('staff_access_restored', 'alerts'),
    ('staff_access_suspended', 'alerts'), ('staff_inactivity_warning', 'alerts'), ('staff_resignation_confirmed', 'alerts'),
    ('account_security_notice', 'alerts'), ('renter_accounts_merged', 'alerts'), ('tracker_waitlist_joined', 'alerts'),
    ('renter_rewards_welcome', 'alerts'), ('renter_rewards_points', 'alerts'), ('renter_rewards_tier_up', 'alerts'),
    ('renter_rewards_free_day', 'alerts'), ('renter_rewards_free_day_ending', 'alerts'), ('renter_rewards_expiring', 'alerts'),
    ('renter_rewards_expiring_7d', 'alerts'), ('staff_data_health', 'alerts'), ('staff_email_cap_reached', 'alerts'),
    ('staff_email_cap_warning', 'alerts'), ('staff_email_failed', 'alerts'), ('staff_fleet_count_warning', 'alerts'),
    ('staff_site_recovered', 'alerts'), ('staff_usage_alert', 'alerts'), ('staff_calendar_feed_failing', 'alerts'),
    -- partners, payouts, invoices and replies
    ('admin_money_sync_due', 'alerts'), ('customer_invoice', 'payments'), ('owner_payout_choice_needed', 'payments'),
    ('owner_payout_waiting_invoices', 'payments'), ('partner_agreement_to_sign', 'documents'), ('partner_car_added', 'alerts'),
    ('partner_car_reviewed', 'alerts'), ('partner_insurance_expiring', 'documents'), ('partner_policy_sent', 'documents'),
    ('partner_price_decided', 'requests'), ('partner_price_request', 'requests'), ('renter_rideshare_docs_ready', 'documents'),
    ('sales_lead_reply', 'messages')
  ) as t(code, topic)
 where c.code = t.code and c.push_topic is null;
