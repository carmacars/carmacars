-- 7781 (REQ-1405, Dec 26 2026): the alert left by a rollback (#444, Nov 28) waited for a build that had run for a day (7766).
-- With several releases a day none ever does. An hour on a build that is neither the bad one nor the one before it is
-- enough: a bad build is taken back within minutes.
do $m$
declare d text := pg_get_functiondef('app.job_heal(timestamptz)'::regprocedure);
        v_old constant text := $q$ss.deployed_at < p_now - interval '1 day'$q$;
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7781: app.job_heal changed, look again'; end if;
  execute replace(d, v_old, $q$ss.deployed_at < p_now - interval '1 hour'$q$);
end $m$;

-- Licence photos of an open booking that used up their three tries while the image model was refused (free plan, until
-- Dec 25 2026) are read again. Once: a photo that still cannot be read stays with a person as before.
update licence_read_tries t set tries = 0
  from verification_uploads u join bookings b on b.id = u.booking_id
 where u.id = t.upload_id and t.tries >= 3 and u.status = 'submitted' and b.handed_over_at is null and b.return_at > now()
   and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')
   and not exists (select 1 from licence_reads r where r.upload_id = u.id);
