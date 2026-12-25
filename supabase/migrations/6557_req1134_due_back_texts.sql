-- 6557: REQ-1134 (Abbas Dec 13: "Make sure auto reminders/extension messages r setup as texts and emails when cars are
-- due back soon"). Live on Dec 12 the due-back reminders went by email only, for two reasons:
--   1. 2971/5643 send each message type by email once email is ready, and only the short urgent list keeps its text.
--      "Return in 24 hours", "ends in about 3 hours" and "your return time is now" (all with the Extend link) were not on it.
--   (also: an overdue balance reminder went by email only)
--   2. A notification text needs a phone verified by a code (app.notify_reach). Most renters book with a mobile number
--      but never verify it, so even the urgent late-return texts went to nobody.
-- Now: the three due-back types join the urgent list (text and email), and an urgent text to a renter with no verified
-- phone goes to the mobile on the renter's record (as the pickup essentials texts of 0263 already do). Opt-outs, the
-- renter's own choice of email only, and the Canada/US rule still apply. The overdue balance reminder joins the list too.
-- And (coordinator, same review): no marketing email (new cars, weekly picks, promos) to a renter who has a car out or
-- owes money on a booking ([person 10] CC-10293 got a "new car" email every day while $1,850 was overdue).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6557: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create or replace function app.channel_urgent_codes() returns text[]
language sql immutable as $$
  select array['renter_pickup_details', 'renter_pickup_soon', 'renter_return_details', 'renter_late_return_first', 'renter_late_return_final',
               'renter_payment_failed', 'owner_payment_failed', 'renter_deposit_declined',
               'renter_return_reminder', 'renter_return_soon', 'renter_return_due', 'renter_balance_overdue']
$$;

-- who a notification reaches, by its type: app.notify_reach, plus the renter's mobile on record for an urgent type
create or replace function app.notify_reach_for(p_code text, p_user uuid, p_kind text, p_record uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  r jsonb := app.notify_reach(p_user, p_kind, p_record);
  v_phone text;
  v_country text;
  v_chosen text;
begin
  if p_kind <> 'renter' or p_record is null or coalesce(r ->> 'why_not', '') <> 'no_verified_phone'
     or not (p_code = any (app.channel_urgent_codes())) then
    return r;
  end if;
  select app.phone_e164(rn.mobile) into v_phone from renters rn where rn.id = p_record;
  v_country := app.phone_country(v_phone);
  if v_phone is null
     or exists (select 1 from phone_threads t where t.number = v_phone and t.opted_out_at is not null)
     or exists (select 1 from renters rn where rn.id = p_record and rn.sms_opt_out_at is not null)
     or (v_country = 'US' and not s.signin_phone_us_allowed)
     or coalesce(v_country, 'other') not in ('CA', 'US') then
    return r;
  end if;
  v_chosen := r ->> 'chosen';
  return r || jsonb_build_object('phone', v_phone, 'country', v_country, 'textable', true, 'why_not', null, 'phone_on_record', true,
    'channel', case when r ->> 'email' is null then 'text' else coalesce(v_chosen, s.sms_default_with_phone) end);
end $$;
revoke all on function app.notify_reach_for(text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function app.notify_reach_for(text, uuid, text, uuid) to service_role;

select pg_temp.patch_fn('app.notify_route()'::regprocedure,
  $o$r := app.notify_reach(v_user, w ->> 'kind', (w ->> 'record')::uuid);$o$,
  $n$r := app.notify_reach_for(new.code, v_user, w ->> 'kind', (w ->> 'record')::uuid);$n$);
select pg_temp.patch_fn('app.notify_route_text()'::regprocedure,
  $o$r := app.notify_reach((w ->> 'user_id')::uuid, w ->> 'kind', (w ->> 'record')::uuid);$o$,
  $n$r := app.notify_reach_for(new.code, (w ->> 'user_id')::uuid, w ->> 'kind', (w ->> 'record')::uuid);$n$);

-- no marketing to a renter with a car out or money owed (by the email or the account)
create or replace function app.marketing_hold_renter(p_email text, p_user uuid default null) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (
    select 1 from bookings b join renters rn on rn.id = b.renter_id
     where (rn.user_id = p_user or (nullif(btrim(coalesce(p_email, '')), '') is not null and lower(rn.email) = lower(btrim(p_email)))
            or rn.user_id in (select u.id from users u where nullif(btrim(coalesce(p_email, '')), '') is not null and lower(u.email) = lower(btrim(p_email))))
       and b.booking_type <> 'owner'
       and b.created_at > now() - interval '18 months'
       and (b.status = 'on_rent' or app.booking_is_out(b, now())
            or (b.status in ('confirmed', 'on_rent', 'returned', 'closed') and (app.booking_amount_owed(b.id) > 0 or app.booking_balance_open(b.id) > 0))))
$$;
revoke all on function app.marketing_hold_renter(text, uuid) from public, anon, authenticated;
grant execute on function app.marketing_hold_renter(text, uuid) to service_role;

select pg_temp.patch_fn('app.marketing_can_email(text)'::regprocedure,
  $o$and not app.email_is_test(p_email)$o$,
  $n$and not app.email_is_test(p_email)
     and not app.marketing_hold_renter(p_email)$n$);

create or replace function app.outbox_marketing_hold() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.category = 'marketing' and new.audience = 'renter' and new.status in ('queued', 'delayed')
     and app.marketing_hold_renter(new.to_address, new.recipient_user_id) then
    new.status := 'suppressed';
    new.status_reason := 'not sent: marketing held while the renter has a car out or owes money (REQ-1134)';
    new.sms_planned := false;
  end if;
  return new;
end $$;
drop trigger if exists notification_outbox_zz_marketing_hold on notification_outbox;
create trigger notification_outbox_zz_marketing_hold before insert on notification_outbox for each row execute function app.outbox_marketing_hold();
revoke all on function app.outbox_marketing_hold() from public, anon, authenticated;
grant execute on function app.outbox_marketing_hold() to service_role;
