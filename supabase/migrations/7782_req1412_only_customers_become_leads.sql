-- 7782 (REQ-1412, Dec 25 2026): "there's a lot of emails that are very clearly just not customers that are going in as leads,
-- and there are some texts with verification codes that are going in as leads too."
-- 1. More services that write to our inboxes (they file themselves: no lead, no automatic answer).
-- 2. More ways a code text is worded (app.sender_is_automated, keep in step with web/src/features/phone/automated.ts).
-- 3. A missed call whose voicemail reads out a code makes no lead either.
-- 4. Leads and phone threads already there that these rules catch are set aside: status spam, what they were kept in
--    payload.set_aside. Nothing is deleted; "Open again" on the lead puts it back.
set local check_function_bodies = off;

insert into email_senders (pattern, name, kind)
select v.pattern, v.name, 'service'
  from (values ('stripe.com', 'Stripe'), ('bnc.salesforce.com', 'Help desk mail'), ('nfp.com', 'NFP'), ('nfp.ca', 'NFP'),
               ('interac.ca', 'Interac'), ('18122211canadainc@gmail.com', 'CarmaCars company mailbox')) v(pattern, name)
 where not exists (select 1 from email_senders s where s.pattern = v.pattern);

create or replace function app.sender_is_automated(p_sender text, p_body text) returns boolean
    language sql immutable
    set search_path to 'public', 'app'
    as $_$
  select
    case
      when coalesce(btrim(p_sender), '') = '' then false
      when p_sender like '%@%' then p_sender ~* '(^|[<[:space:]])(([a-z0-9._+-]*[._+-])?(no[-_.]?reply|do[-_.]?not[-_.]?reply)([._-][a-z0-9._-]*)?|mailer-daemon|postmaster|bounces?|notifications?|alerts?|verify|verification|security|auto-?mailer)(\+[^@[:space:]]*)?@'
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
             or p_body ~* '\mexpires? in [0-9]+ ?(min|minutes|mins|seconds)'
             or (p_body !~* '\mCC-?[0-9]{4,6}\M' and (
                    p_body ~* '\m[0-9]{4,8} is your\M[^\n]{0,30}\m(code|otp|passcode|pin)\M'
                 or p_body ~* '\myour otp\M'
                 or p_body ~* '\motp\M[^\n]{0,20}[0-9]{4,8}'
                 or p_body ~* '\m(use|enter|type|input)\M[^\n]{0,20}\m[0-9]{4,8}\M[^\n]{0,30}\m(verify|confirm|log ?in|sign ?in|authenticate|reset)\M'
                 or p_body ~* '\mcode (for|to) [^.\n]{0,40}(\mis\M|:)'
                 or p_body ~* '\mcode de (v[ée]rification|s[ée]curit[ée])'
                 or p_body ~* '\mG-[0-9]{4,8}\M')))
            and p_body ~ '(^|[^0-9])([0-9]{4,8}|[0-9]{3}[- ][0-9]{3})($|[^0-9])'))
$_$;

create or replace function app.lead_not_automated() returns trigger
    language plpgsql
    set search_path to 'public', 'app'
    as $$
begin
  if new.source is distinct from 'manual' and (
       (new.email is not null and app.sender_is_automated(new.email, null))
       or (new.phone is not null and exists (select 1 from phone_threads t where t.number = app.phone_e164(new.phone) and t.automated and t.match_kind in ('unknown', 'lead')))
       -- 7782: the words of a missed call's voicemail are a code, from a number of nobody we know
       or (new.source = 'missed_call' and app.sender_is_automated(new.phone, new.message)
           and not exists (select 1 from phone_threads t where t.number = app.phone_e164(new.phone) and (t.renter_id is not null or t.owner_id is not null)))
     ) then
    return null;
  end if;
  return new;
end $$;

update phone_threads t set automated = true
 where not t.automated and t.match_kind in ('unknown', 'lead') and t.renter_id is null and t.owner_id is null
   and t.staff_user_id is null and t.booking_id is null and t.last_direction = 'in' and app.sender_is_automated(null, t.last_preview);

update leads l
   set status = 'spam', handled_at = coalesce(l.handled_at, now()),
       payload = coalesce(l.payload, '{}'::jsonb) || jsonb_build_object('set_aside',
         jsonb_build_object('by', 'REQ-1412', 'was', l.status, 'was_handled_at', l.handled_at, 'at', now()))
 where l.status in ('new', 'contacted')
   and ((l.source = 'email' and ((app.email_sender_known(l.email)).id is not null
                                 or lower(split_part(l.email, '@', 2)) in ('sworld.co.uk')))
     or (l.source in ('text_in', 'missed_call') and app.sender_is_automated(null, l.message)
         and not exists (select 1 from phone_threads t where t.number = app.phone_e164(l.phone) and (t.renter_id is not null or t.owner_id is not null))));
