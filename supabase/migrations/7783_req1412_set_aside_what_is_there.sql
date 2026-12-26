-- 7783 (REQ-1412): leads and phone threads already there that 7782's rules catch are set aside: status spam, what they were
-- kept in payload.set_aside. Nothing is deleted; "Open again" on the lead puts it back.
update phone_threads t set automated = true
 where not t.automated and t.match_kind in ('unknown', 'lead') and t.renter_id is null and t.owner_id is null
   and t.staff_user_id is null and t.booking_id is null and t.last_direction = 'in' and app.text_surely_code(t.last_preview);

update leads l
   set status = 'spam', handled_at = coalesce(l.handled_at, now()),
       payload = coalesce(l.payload, '{}'::jsonb) || jsonb_build_object('set_aside',
         jsonb_build_object('by', 'REQ-1412', 'was', l.status, 'at', now()))
 where l.status in ('new', 'contacted') and l.kind <> 'owner_program'
   and not exists (select 1 from renters r where lower(r.email) = lower(l.email))
   and not exists (select 1 from owners o where lower(o.email) = lower(l.email))
   and ((l.source = 'email' and ((app.email_sender_known(l.email)).id is not null or app.email_is_our_company(l.email)
                                 or lower(split_part(l.email, '@', 2)) = 'sworld.co.uk'))
     or (l.source in ('text_in', 'missed_call') and app.text_surely_code(l.message)
         and not exists (select 1 from phone_threads t where t.number = app.phone_e164(l.phone) and (t.renter_id is not null or t.owner_id is not null))));
