-- 7735 (REQ-1377, REQ-1282). The licence photos that wait today are put on the list of 7734.
-- SCHEMA_MARKER 7735.

-- the waiting photos now: the first try two hours from here, when the website that reads them is live
insert into licence_read_tries (upload_id, tries, tried_at, again)
select u.id, 0, now() + interval '2 hours', exists (select 1 from licence_reads r where r.upload_id = u.id)
  from verification_uploads u join bookings b on b.id = u.booking_id
 where u.status = 'submitted' and u.kind in ('licence_front', 'licence_back') and b.handed_over_at is null and b.return_at > now()
   and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')
   and ((not exists (select 1 from licence_reads r where r.upload_id = u.id) and b.pickup_at > now() + interval '6 hours')
        or (u.kind = 'licence_back' and not exists (select 1 from licence_reads r where r.upload_id = u.id and r.source = 'barcode')
            and exists (select 1 from licence_reads r where r.upload_id = u.id)))
on conflict (upload_id) do update set tries = 0, tried_at = excluded.tried_at, again = excluded.again;
