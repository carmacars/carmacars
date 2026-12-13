-- 7070 (REQ-653, owner Nov 14 and 15: "Not all alerts r leading to the appropriate place. In fact most aren't leading
-- anywhere"): the alerts that still opened a home page or a bare list now open the record they are about. Found Dec 13 by
-- resolving every notice of the test data for its own reader (app.alert_path_for, the one link of the bell, the pop-up and
-- the phone alert):
--   * the page list of 2960 (app.alert_routes) was a snapshot of the pages of release 48: a page added since (the Admin
--     weekly call, staff rewards, ...) counted as no page, so its alerts fell back to the home page. The list is now every
--     Admin and staff page of web/src/app today, plus the five addresses 2960 kept;
--   * a payment with no booking (an owner's) opened the Admin home: it opens the owner;
--   * an incident with no booking opened the staff home: it opens the car;
--   * a broken calendar feed opened the home page: it opens Calendar sync;
--   * a copy of an email sent to a customer (entity outbox) opened the home page: it opens the booking, owner, renter or
--     car the email is about;
--   * an insurer invoice with no booking opens its insurer (Admin).
-- Customers: a notice written without a link (5760) now opens the booking or car it names where it names one: an offer
-- ready opens that offer, a ticket naming the renter opens its booking, a ticket on an owner's car opens the car.
-- No applied migration is edited: app.alert_target is renamed and wrapped, the two lists are replaced.

-- ================================================================ 1. every Admin and staff page (web/src/app, Dec 13)
create or replace function app.alert_routes() returns text[]
language sql immutable set search_path = public, app as $$
  select array[
    '^/admin$', '^/admin/academy$', '^/admin/academy/learn$', '^/admin/academy/learn/[^/]+/[^/]+$', '^/admin/academy/learn/practice/[^/]+$', '^/admin/academy/sections/[^/]+$', 
    '^/admin/academy/staff/[^/]+$', '^/admin/admin-call$', '^/admin/admin-call/live$', '^/admin/agents$', '^/admin/alerts$', '^/admin/applications$', '^/admin/applications/[^/]+$', 
    '^/admin/approvals$', '^/admin/audit$', '^/admin/bookings$', '^/admin/bookings/[^/]+$', '^/admin/bookings/[^/]+/accident-card$', '^/admin/bookings/[^/]+/deposit-review$', 
    '^/admin/bookings/[^/]+/handover/[^/]+$', '^/admin/bookings/[^/]+/report$', '^/admin/bookings/[^/]+/rideshare$', '^/admin/bookings/[^/]+/sign-now$', '^/admin/bookings/new$', 
    '^/admin/bookings/past-trips$', '^/admin/bug-reports$', '^/admin/bug-reports/[^/]+$', '^/admin/calendar$', '^/admin/calendar-sync$', '^/admin/call-flags$', '^/admin/chat$', 
    '^/admin/chauffeur$', '^/admin/check-ins$', '^/admin/check-ins/[^/]+$', '^/admin/commission-requests$', '^/admin/comms-unmatched$', '^/admin/company-claims$', 
    '^/admin/company-documents$', '^/admin/company-documents/[^/]+$', '^/admin/contact-blocks$', '^/admin/damages$', '^/admin/damages/[^/]+$', '^/admin/debits$', '^/admin/demo$', 
    '^/admin/demo/owner$', '^/admin/demo/renter$', '^/admin/deposit-reviews$', '^/admin/disputes/[^/]+$', '^/admin/expenses$', '^/admin/field-jobs$', '^/admin/field-jobs/plan$', 
    '^/admin/filter-use$', '^/admin/finance$', '^/admin/fleet$', '^/admin/gemini-studio$', '^/admin/government-forms/[^/]+$', '^/admin/guide$', '^/admin/guide/[^/]+$', 
    '^/admin/handovers$', '^/admin/handovers/bulk$', '^/admin/hiring$', '^/admin/hiring/[^/]+$', '^/admin/hiring/[^/]+/call$', '^/admin/in-person$', '^/admin/inbox$', 
    '^/admin/incidents$', '^/admin/incidents/[^/]+$', '^/admin/insurance-replacements$', '^/admin/insurance-replacements/[^/]+$', '^/admin/insurance-replacements/new$', 
    '^/admin/insurer-invoices$', '^/admin/insurers$', '^/admin/insurers/[^/]+$', '^/admin/investors$', '^/admin/investors/[^/]+$', '^/admin/investors/deck$', 
    '^/admin/investors/documents$', '^/admin/invoices$', '^/admin/invoices/[^/]+$', '^/admin/invoices/new$', '^/admin/jobs$', '^/admin/kpis$', '^/admin/lead-generators$', 
    '^/admin/leads$', '^/admin/listings$', '^/admin/listings/[^/]+$', '^/admin/live$', '^/admin/live-map$', '^/admin/live/history$', '^/admin/live/history/[^/]+$', 
    '^/admin/live/signals$', '^/admin/logs$', '^/admin/maintenance$', '^/admin/marketing$', '^/admin/marketing/ads$', '^/admin/marketing/calendar$', '^/admin/marketing/cars-to-buy$', 
    '^/admin/marketing/channels$', '^/admin/marketing/costs$', '^/admin/marketing/emails$', '^/admin/marketing/events$', '^/admin/marketing/growth$', '^/admin/marketing/listings$', 
    '^/admin/marketing/marketplace$', '^/admin/marketing/owner-pipeline$', '^/admin/marketing/presence$', '^/admin/marketing/promos$', '^/admin/marketing/recruit$', 
    '^/admin/marketing/recruit/[^/]+$', '^/admin/marketing/report$', '^/admin/marketing/seo$', '^/admin/marketing/social$', '^/admin/meetings$', '^/admin/meetings/[^/]+$', 
    '^/admin/messages$', '^/admin/money$', '^/admin/money/commissions$', '^/admin/money/field-pay$', '^/admin/money/kickbacks$', '^/admin/money/model$', '^/admin/no-access$', 
    '^/admin/offers/new$', '^/admin/old-photos$', '^/admin/overview$', '^/admin/owner-forms$', '^/admin/owner-money$', '^/admin/owners$', '^/admin/owners/[^/]+$', 
    '^/admin/owners/add-car$', '^/admin/owners/rewards$', '^/admin/ownership-documents$', '^/admin/partners$', '^/admin/partners/[^/]+$', '^/admin/payments$', '^/admin/payouts$', 
    '^/admin/portals$', '^/admin/progress$', '^/admin/reconciliation$', '^/admin/referral-partners$', '^/admin/referral-partners/[^/]+$', '^/admin/renters$', '^/admin/renters/[^/]+$', 
    '^/admin/reports$', '^/admin/reports/weekly$', '^/admin/requests$', '^/admin/reviews$', '^/admin/sales-leads$', '^/admin/sales-leads/[^/]+$', '^/admin/schedules$', 
    '^/admin/search$', '^/admin/self-healing$', '^/admin/settings$', '^/admin/settings/[^/]+$', '^/admin/settings/call-helper$', '^/admin/settings/coverage-affiliate$', 
    '^/admin/settings/guides$', '^/admin/settings/guides/[^/]+$', '^/admin/settings/incorporation-referral$', '^/admin/settings/meta-publishing$', '^/admin/settings/notifications$', 
    '^/admin/settings/partners$', '^/admin/settings/partners/[^/]+$', '^/admin/settings/profile$', '^/admin/settings/rewards$', '^/admin/settings/terms$', '^/admin/settings/usage$', 
    '^/admin/shift-claims$', '^/admin/similar-cars$', '^/admin/staff$', '^/admin/staff/[^/]+/sales$', '^/admin/staff/[^/]+/scorecard$', '^/admin/staff/rewards$', 
    '^/admin/statements$', '^/admin/statements/[^/]+$', '^/admin/style-guide$', '^/admin/tasks$', '^/admin/timesheet$', '^/admin/tolls$', '^/admin/tolls/[^/]+$', 
    '^/admin/tolls/import$', '^/admin/tolls/new$', '^/admin/tolls/profiles$', '^/admin/tolls/read$', '^/admin/tolls/read/[^/]+$', '^/admin/townhall$', '^/admin/townhall/live$', 
    '^/admin/unanswered$', '^/admin/vehicles$', '^/admin/vehicles/[^/]+$', '^/admin/vehicles/bulk-rates$', '^/admin/vehicles/import-photos$', '^/admin/vehicles/incident-cards$', 
    '^/admin/vehicles/new$', '^/admin/vehicles/samples$', '^/admin/vehicles/tracking$', '^/admin/visitors$', '^/staff$', '^/staff/academy$', '^/staff/academy/[^/]+/[^/]+$', 
    '^/staff/academy/practice/[^/]+$', '^/staff/addons$', '^/staff/agents$', '^/staff/alerts$', '^/staff/bookings$', '^/staff/bookings/[^/]+$', 
    '^/staff/bookings/[^/]+/accident-card$', '^/staff/bookings/[^/]+/deposit-review$', '^/staff/bookings/[^/]+/handover/[^/]+$', '^/staff/bookings/[^/]+/report$', 
    '^/staff/bookings/[^/]+/rideshare$', '^/staff/bookings/[^/]+/sign-now$', '^/staff/bookings/new$', '^/staff/bug-reports$', '^/staff/calendar$', '^/staff/calendar-sync$', 
    '^/staff/card-coverage$', '^/staff/cars$', '^/staff/cars-to-buy$', '^/staff/chat$', '^/staff/chauffeur$', '^/staff/check-ins$', '^/staff/check-ins/[^/]+$', '^/staff/checks$', 
    '^/staff/comms-unmatched$', '^/staff/company-claims$', '^/staff/demo$', '^/staff/demo/owner$', '^/staff/demo/renter$', '^/staff/deposit-reviews$', '^/staff/expenses$', 
    '^/staff/field$', '^/staff/field-hours$', '^/staff/field-spending$', '^/staff/field/camera$', '^/staff/field/check-ins$', '^/staff/field/check-ins/[^/]+$', '^/staff/field/guide$', 
    '^/staff/field/help$', '^/staff/field/help/[^/]+$', '^/staff/field/help/[^/]+/sign$', '^/staff/field/hours$', '^/staff/field/jobs/[^/]+$', '^/staff/field/jobs/[^/]+/sign-now$', 
    '^/staff/field/map$', '^/staff/field/now$', '^/staff/field/old-photos$', '^/staff/field/pay$', '^/staff/field/photos$', '^/staff/field/profile$', '^/staff/field/referrals$', 
    '^/staff/field/rentals/new$', '^/staff/field/report$', '^/staff/field/rewards$', '^/staff/field/sales$', '^/staff/field/shifts$', '^/staff/field/sign$', 
    '^/staff/field/sign/[^/]+$', '^/staff/field/training$', '^/staff/finance$', '^/staff/fleet$', '^/staff/fleet/calls$', '^/staff/fleet/map$', '^/staff/fleet/plan$', 
    '^/staff/game-leads$', '^/staff/government-forms$', '^/staff/government-forms/[^/]+$', '^/staff/growth$', '^/staff/guide$', '^/staff/guide/renter$', '^/staff/handovers$', 
    '^/staff/handovers/bulk$', '^/staff/hours$', '^/staff/in-person$', '^/staff/inbox$', '^/staff/insurance-replacements$', '^/staff/insurance-replacements/[^/]+$', 
    '^/staff/insurance-replacements/new$', '^/staff/interview/[^/]+$', '^/staff/leads$', '^/staff/listings$', '^/staff/listings/[^/]+$', '^/staff/listings/import-photos$', 
    '^/staff/live$', '^/staff/maintenance$', '^/staff/marketing$', '^/staff/marketing/calendar$', '^/staff/marketing/emails$', '^/staff/marketing/presence$', 
    '^/staff/marketing/promos$', '^/staff/marketing/seo$', '^/staff/marketplace$', '^/staff/meetings$', '^/staff/meetings/[^/]+$', '^/staff/messages$', '^/staff/money$', 
    '^/staff/my-owner-leads$', '^/staff/my-pay$', '^/staff/my-sales$', '^/staff/no-access$', '^/staff/offers/new$', '^/staff/old-photos$', '^/staff/owner-forms$', 
    '^/staff/owner-leads$', '^/staff/owner-money$', '^/staff/owner-pipeline$', '^/staff/owners$', '^/staff/owners/[^/]+$', '^/staff/owners/add-car$', '^/staff/ownership-documents$', 
    '^/staff/partners$', '^/staff/partners/[^/]+$', '^/staff/past-trips$', '^/staff/payments$', '^/staff/payroll$', '^/staff/profile$', '^/staff/quotes/new$', 
    '^/staff/reconciliation$', '^/staff/recruits$', '^/staff/referral-partners$', '^/staff/referral-partners/[^/]+$', '^/staff/renters$', '^/staff/requests$', 
    '^/staff/review-requests$', '^/staff/review/[^/]+$', '^/staff/reviews$', '^/staff/rewards$', '^/staff/sales-leads$', '^/staff/sales-leads/[^/]+$', '^/staff/sales-start$', 
    '^/staff/schedule$', '^/staff/scorecard$', '^/staff/search$', '^/staff/sign$', '^/staff/sign/[^/]+$', '^/staff/similar-cars$', '^/staff/tasks/[^/]+$', '^/staff/team$', 
    '^/staff/team/[^/]+$', '^/staff/team/commission$', '^/staff/timesheet$', '^/staff/today$', '^/staff/tolls$', '^/staff/tolls/[^/]+$', '^/staff/tolls/profiles$', 
    '^/staff/tolls/read$', '^/staff/tolls/read/[^/]+$', '^/staff/townhall$', '^/staff/townhall/live$', '^/staff/turo$', '^/staff/unanswered$', '^/staff/vehicles/[^/]+$', 
    '^/staff/vehicles/incident-cards$', '^/staff/verify/[^/]+$', '^/staff/visitors$', '^/staff/welcome$'
  ]
$$;

-- ================================================================ 2. the records that had no page of their own
alter function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) rename to alert_target_pre7070;

create function app.alert_target(p_user uuid, p_admin boolean, p_field_only boolean, p_entity text, p_id uuid, p_rule text default null, p_payload jsonb default null)
returns text language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_portal text := case when p_admin then '/admin' else '/staff' end;
  v_path text := app.alert_target_pre7070(p_user, p_admin, p_field_only, p_entity, p_id, p_rule, p_payload);
  o record;
  v_id uuid;
begin
  if v_path is not null or p_id is null or p_field_only then return v_path; end if;
  if p_entity = 'payment' then
    select coalesce(p.owner_id, (select i.owner_id from owner_invoices i where i.id = p.owner_invoice_id)) into v_id from payments p where p.id = p_id;
    if v_id is not null then return app.alert_target_pre7070(p_user, p_admin, p_field_only, 'owner', v_id, p_rule, p_payload); end if;
  elsif p_entity = 'incident' then
    select i.vehicle_id into v_id from incidents i where i.id = p_id;
    if v_id is not null then return app.alert_target_pre7070(p_user, p_admin, p_field_only, 'vehicle', v_id, p_rule, p_payload); end if;
  elsif p_entity = 'insurer_invoice' then
    select i.insurer_id into v_id from insurer_invoices i where i.id = p_id;
    if v_id is not null and p_admin then return '/admin/insurers/' || v_id; end if;
  elsif p_entity = 'calendar_feed' then
    return v_portal || '/calendar-sync';
  elsif p_entity in ('outbox', 'notification_outbox') then
    select x.booking_id, x.owner_id, x.renter_id, x.vehicle_id into o from notification_outbox x where x.id = p_id;
    if o.booking_id is not null then v_path := app.alert_target_pre7070(p_user, p_admin, p_field_only, 'booking', o.booking_id, p_rule, p_payload); end if;
    if v_path is null and o.owner_id is not null then v_path := app.alert_target_pre7070(p_user, p_admin, p_field_only, 'owner', o.owner_id, p_rule, p_payload); end if;
    if v_path is null and o.renter_id is not null and p_admin then v_path := '/admin/renters/' || o.renter_id; end if;
    if v_path is null and o.vehicle_id is not null then v_path := app.alert_target_pre7070(p_user, p_admin, p_field_only, 'vehicle', o.vehicle_id, p_rule, p_payload); end if;
  end if;
  return v_path;
end $$;
revoke all on function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb), app.alert_target_pre7070(uuid, boolean, boolean, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb), app.alert_target_pre7070(uuid, boolean, boolean, text, uuid, text, jsonb) to service_role;

-- ================================================================ 3. a customer notice written without a link
create or replace function app.alert_default_path(p_code text, p_entity text, p_entity_id uuid) returns text
language plpgsql stable set search_path = public, app, pg_temp as $$
declare
  v_num text;
  v_id uuid;
begin
  if p_entity_id is not null then
    if p_code = 'renter_offer_ready' and p_entity = 'booking' then
      select b.booking_number into v_num from bookings b where b.id = p_entity_id;
      if v_num is not null then return '/account/bookings/' || v_num || '/offer'; end if;
    elsif p_code = 'renter_named_to_authority' and p_entity in ('toll', 'toll_ticket') then
      select b.booking_number into v_num from toll_tickets t join bookings b on b.id = t.booking_id where t.id = p_entity_id;
      if v_num is not null then return '/account/bookings/' || v_num; end if;
    elsif p_code = 'owner_toll_ticket' and p_entity in ('toll', 'toll_ticket') then
      select t.vehicle_id into v_id from toll_tickets t where t.id = p_entity_id;
      if v_id is not null then return '/owner/vehicles/' || v_id; end if;
    end if;
  end if;
  return case p_code
    when 'admin_call_invite' then '/admin/admin-call'
    when 'investor_notice_received' then '/investor/updates'
    when 'investor_return_paid' then '/investor/statements'
    when 'investor_statement_ready' then '/investor/statements'
    when 'owner_master_agreement_ready' then '/owner/sign'
    when 'owner_plate_needed' then '/owner/vehicles'
    when 'owner_toll_ticket' then '/owner/vehicles'
    when 'renter_continue_request' then '/account/bookings'
    when 'renter_named_to_authority' then '/account/bookings'
    when 'renter_offer_ready' then '/account/bookings'
    when 'renter_recovery_request' then '/account/bookings'
    when 'staff_access_suspended' then '/staff/no-access'
    when 'staff_calendar_feed_failing' then '/staff/calendar-sync'
    when 'staff_chat_waiting' then '/staff/chat'
    when 'staff_commission_approved' then '/staff/my-sales'
    when 'staff_commission_paid' then '/staff/my-sales'
    when 'staff_pay_statement' then '/staff/field/pay'
    when 'staff_inactivity_warning' then '/staff/today'
    else null end;
end $$;
-- the insert trigger (5760) runs as the definer, so the lookup reads the booking or ticket whoever writes the notice
create or replace function app.notice_default_link() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.url is null or btrim(new.url) = '' then
    new.url := app.alert_default_path(new.code, new.entity, new.entity_id);
  end if;
  return new;
end $$;
revoke all on function app.notice_default_link() from public, anon, authenticated;
grant execute on function app.notice_default_link() to service_role;
