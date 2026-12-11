-- 6140_req814_automated_senders.sql
-- REQ-814: texts and emails from machines (login and verification codes from Airwallex, Google, Apple, banks; short codes,
-- alphanumeric sender ids, no-reply addresses) are never leads, never unread inbox items. Their texts stay readable in the phone
-- inbox (a person may need the code), flagged "automated". Mirror of web/src/features/phone/automated.ts: keep both in step.

create or replace function app.sender_is_automated(p_sender text, p_body text) returns boolean
language sql immutable set search_path = public, app as $$
  select
    case
      when coalesce(btrim(p_sender), '') = '' then false
      when p_sender like '%@%' then p_sender ~* '(^|[<[:space:]])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?|alerts?|verify|verification|security|auto-?mailer)(\+[^@[:space:]]*)?@'
      when p_sender ~* '[a-z]' then true
      else length(regexp_replace(p_sender, '\D', '', 'g')) between 1 and 8
    end
    or (btrim(coalesce(p_body, '')) <> '' and (
         btrim(p_body) ~* '^\W*([a-z]{1,3}-)?[0-9]{4,8}\W*$'
         or (p_body ~* '\m(verification|verify|security|login|log-?in|sign-?in|one[- ]time|otp|2fa|passcode|auth(entication)?|confirmation|access)\s+(code|pin|number)\M'
             or p_body ~* '\m(code|pin|passcode)\s*(is|:)'
             or p_body ~* '\myour\s+\S+\s+code\M'
             or p_body ~* '\mis your [[:alnum:]'' ]{0,25}code\M'
             or p_body ~* 'don''?t share'
             or p_body ~* '\m(do|never) (not )?share (this|the|your) (code|pin)'
             or p_body ~* '\mexpires? in [0-9]+ ?(min|minutes|mins|seconds)')
            and p_body ~ '(^|[^0-9])([0-9]{4,8}|[0-9]{3}[- ][0-9]{3})($|[^0-9])'))
$$;
comment on function app.sender_is_automated(text, text) is 'REQ-814: a machine sender (short code, alphanumeric id, no-reply address) or a code text. Never true for a known person: callers check that.';

alter table phone_threads add column if not exists automated boolean not null default false;
comment on column phone_threads.automated is 'REQ-814: the latest text is a code or from a machine, from a number we do not know. Never counted as unread, never a lead, never in the inbox of Sales.';

-- A text from a number we do not know that is a code: flagged, and not counted as unread. A person we know (renter, owner,
-- staff, a booking) is never flagged. A later real text from the number clears the flag.
create or replace function app.phone_thread_automated() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.last_direction = 'in' and new.last_preview is distinct from old.last_preview then
    new.automated := new.renter_id is null and new.owner_id is null and new.staff_user_id is null and new.booking_id is null
                     and app.sender_is_automated(null, new.last_preview);
    if new.automated then new.unread := old.unread; end if;
  end if;
  return new;
end $$;
drop trigger if exists phone_threads_automated on phone_threads;
create trigger phone_threads_automated before update on phone_threads for each row execute function app.phone_thread_automated();

-- No lead is ever made for a machine: a missed call or a text thread flagged automated, a no-reply email address.
create or replace function app.lead_not_automated() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.source is distinct from 'manual' and (
       (new.email is not null and app.sender_is_automated(new.email, null))
       or (new.phone is not null and exists (select 1 from phone_threads t where t.number = app.phone_e164(new.phone) and t.automated and t.match_kind in ('unknown', 'lead')))
     ) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists leads_not_automated on leads;
create trigger leads_not_automated before insert on leads for each row execute function app.lead_not_automated();

-- Today's threads: flag them, clear their unread, and close the leads they made (status spam, reversible; nothing deleted).
update phone_threads t set automated = true, unread = 0
 where t.renter_id is null and t.owner_id is null and t.staff_user_id is null and t.booking_id is null
   and t.last_direction = 'in' and app.sender_is_automated(null, t.last_preview);
update leads l set status = 'spam'
 where l.status in ('new', 'contacted') and l.source in ('missed_call', 'unfinished_form') and (
         (l.email is not null and app.sender_is_automated(l.email, null))
         or exists (select 1 from phone_threads t where t.number = app.phone_e164(l.phone) and t.automated and t.match_kind in ('unknown', 'lead')));

