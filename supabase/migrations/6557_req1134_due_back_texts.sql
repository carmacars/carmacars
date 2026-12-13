-- 6557: REQ-1134 (Abbas Dec 13: "Make sure auto reminders/extension messages r setup as texts and emails when cars are
-- due back soon"). Live on Dec 12 the due-back reminders went by email only, for two reasons:
--   1. 2971/5643 send each message type by email once email is ready, and only the short urgent list keeps its text.
--      "Return in 24 hours", "ends in about 3 hours" and "your return time is now" (all with the Extend link) were not on it.
--   2. A notification text needs a phone verified by a code (app.notify_reach). Most renters book with a mobile number
--      but never verify it, so even the urgent late-return texts went to nobody.
-- Now: the three due-back types join the urgent list (text and email), and an urgent text to a renter with no verified
-- phone goes to the mobile on the renter's record (as the pickup essentials texts of 0263 already do). Opt-outs, the
-- renter's own choice of email only, and the Canada/US rule still apply.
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
               'renter_return_reminder', 'renter_return_soon', 'renter_return_due']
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
