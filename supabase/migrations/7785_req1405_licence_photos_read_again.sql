-- 7785 (REQ-1405, Dec 26 2026)
-- Licence photos of an open booking that used up their three tries while the image model was refused (free plan, until
-- Dec 25 2026) are read again. Once: a photo that still cannot be read stays with a person as before.
update licence_read_tries t set tries = 0
  from verification_uploads u join bookings b on b.id = u.booking_id
 where u.id = t.upload_id and t.tries >= 3 and u.status = 'submitted' and b.handed_over_at is null and b.return_at > now()
   and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')
   and not exists (select 1 from licence_reads r where r.upload_id = u.id);
