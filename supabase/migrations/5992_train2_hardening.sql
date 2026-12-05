-- 5992 (release owner, train 2): what the security and alert tests found once the branches met.
-- 1. Every SECURITY DEFINER function in public and app ends its search_path with pg_temp (tests 99_r48sec, 99_hotfix_card_off):
--    the functions the train's branches added or wrapped without it get it here. Only pg_temp is added (last); nothing else changes.
do $$
declare r record; v_path text;
begin
  for r in select p.oid::regprocedure as sig, c as cfg
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             cross join lateral (select c from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' limit 1) s
            where n.nspname in ('public', 'app') and p.prosecdef and s.c !~ ', pg_temp$' loop
    v_path := regexp_replace(substr(r.cfg, length('search_path=') + 1), '(^|, ?)pg_temp(?=,|$)', '', 'g');
    execute format('alter function %s set search_path = %s, pg_temp', r.sig, v_path);
  end loop;
  -- a SECURITY DEFINER function with no search_path at all
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and p.prosecdef
              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') loop
    execute format('alter function %s set search_path = public, app, pg_temp', r.sig);
  end loop;
end $$;

-- 2. Trigger functions are not callable by PUBLIC (test 99_r35sec_security)
revoke all on function app.tg_contact_chat(), app.tg_contact_messages(), app.tg_contact_phone_outbox() from public, anon, authenticated;

-- 3. The place alternative names are read by the website's server (web/src/features/places/data.ts calls them as the service
--    role), not by a visitor's browser: the API serves an anonymous visitor only the allow-list (99_r35sec_security).
revoke all on function public.place_alt_names(text), public.place_alt_name_index() from public, anon, authenticated;
grant execute on function public.place_alt_names(text), public.place_alt_name_index() to service_role;

-- 4. Indexes for the foreign keys of the train's new tables (test 99_r35sec_security)
create index if not exists insurer_faxes_invoice_id_idx on insurer_faxes (invoice_id);
create index if not exists insurer_faxes_created_by_idx on insurer_faxes (created_by);
create index if not exists blindspot_box_override_log_by_user_idx on blindspot_box_override_log (by_user);
create index if not exists contact_blocks_sender_id_idx on contact_blocks (sender_id);

-- 5. Every in-app alert opens a page (REQ-653, test 99_req653): the default page of the codes the train added
create or replace function app.alert_default_path(p_code text, p_entity text, p_entity_id uuid) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select case
    when p_code = 'renter_booking_reminder' then '/account/bookings' || coalesce((select '/' || b.booking_number from bookings b where b.id = p_entity_id and p_entity = 'booking'), '')
    when p_code = 'staff_agreement_reminder' then '/staff/sign'
    when p_code = 'staff_calendar_invite' then '/staff/calendar'
    when p_code = 'admin_call_invite' then '/admin/admin-call'
    when p_code = 'admin_call_cancelled' then '/admin/admin-call'
    when p_code = 'investor_notice_received' then '/investor/updates'
    when p_code = 'investor_return_paid' then '/investor/statements'
    when p_code = 'investor_statement_ready' then '/investor/statements'
    when p_code = 'owner_master_agreement_ready' then '/owner/sign'
    when p_code = 'owner_plate_needed' then '/owner/vehicles'
    when p_code = 'owner_toll_ticket' then '/owner/vehicles'
    when p_code like 'owner_stage_%' then '/owner/vehicles'
    when p_code = 'renter_continue_request' then '/account/bookings'
    when p_code = 'renter_named_to_authority' then '/account/bookings'
    when p_code = 'renter_offer_ready' then '/account/bookings'
    when p_code = 'renter_recovery_request' then '/account/bookings'
    when p_code = 'staff_access_suspended' then '/staff/no-access'
    when p_code = 'staff_calendar_feed_failing' then '/staff/calendar-sync'
    when p_code = 'staff_chat_waiting' then '/staff/chat'
    when p_code = 'staff_commission_approved' then '/staff/my-sales'
    when p_code = 'staff_commission_paid' then '/staff/my-sales'
    when p_code = 'staff_pay_statement' then '/staff/field/pay'
    when p_code = 'staff_inactivity_warning' then '/staff/today'
    when p_code = 'staff_access_restored' then '/staff/today'
    when p_code = 'staff_booking_request_new' then '/staff/requests'
    when p_code = 'staff_lead_new' then '/staff/leads'
    when p_code = 'staff_resignation_confirmed' then '/staff/profile'
    when p_code = 'staff_resignation_received' then '/admin/staff'
    when p_code = 'staff_resignation_withdrawn' then '/admin/staff'
    when p_code = 'staff_townhall_invite' then '/staff/townhall'
    when p_code = 'notify_summary' then '/staff/today'
    when p_code = 'account_sign_in_link' then '/account/bookings'
    when p_code = 'owner_payment_received' then '/owner/invoices'
    -- a new alert type of a portal opens that portal's start page until it gets its own page (REQ-653)
    when p_code = 'text_fell_back' or p_code like 'renter\_%' or p_code like 'account\_%' then '/account/bookings'
    when p_code like 'owner\_%' then '/owner'
    when p_code like 'investor\_%' then '/investor'
    when p_code like 'admin\_%' then '/admin'
    when p_code like 'staff\_%' then '/staff/today'
    else null end
$$;

-- (5) The server role runs every function in the app schema (tests 06, 08, 09). Three
-- functions added by train 2 branches missed the grant; close the gap for any that remain.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app' and p.prokind = 'f'
       and not has_function_privilege('service_role', p.oid, 'execute')
  loop
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
