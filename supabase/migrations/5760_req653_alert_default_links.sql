-- 5760 (REQ-653): every alert opens the page of the record it is about. Eighteen alert types were raised with no link at
-- all (found Dec 4 from the notices the whole test suite raised): the bell then opened the portal home. A notice written
-- without a link now gets the page of its type, filled in before the insert; a link the caller wrote is never changed.
create or replace function app.alert_default_path(p_code text, p_entity text, p_entity_id uuid) returns text
language sql immutable set search_path = public, app as $$
  select case p_code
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
    else null end
$$;

create or replace function app.notice_default_link() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.url is null or btrim(new.url) = '' then
    new.url := app.alert_default_path(new.code, new.entity, new.entity_id);
  end if;
  return new;
end $$;

drop trigger if exists a0_default_link on notifications;
create trigger a0_default_link before insert on notifications for each row execute function app.notice_default_link();
