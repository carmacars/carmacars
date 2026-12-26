-- 7795 (REQ-1413, Dec 26 2026): before 7786 a period kept its dates once its agreement was sent. A rental made longer after
-- that has an agreement waiting for a signature that ends too early (CC-10293: Dec 14, the car is out until Dec 28). The
-- last period gets the return of the booking, and an agreement nobody signed yet is made again with those dates. Nobody is
-- emailed: staff send it from the booking, and its To do is there.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '%: text not found', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- made again by the site after a correction of its own: no email, until the next change of the booking
select pg_temp.patch_fn('app.agreement_kept_quiet(uuid,uuid)'::regprocedure,
$q$  if not coalesce((select bool_and(not x.told_renter)$q$,
$q$  if exists (select 1 from booking_events e where e.booking_id = p_booking and e.details ->> 'remade_quietly' = 'true' and e.created_at >= v_since)
     and not exists (select 1 from booking_staff_edits x where x.booking_id = p_booking and x.told_renter and x.edited_at >= v_since) then
    return true;
  end if;
  if not coalesce((select bool_and(not x.told_renter)$q$);

do $$
declare r record;
begin
  for r in select b.id, app.booking_amount_owed(b.id) as owed, a.id as open_agreement
             from bookings b
             left join rental_agreements a on a.booking_id = b.id and a.status = 'open'
            where b.status in ('confirmed', 'on_rent')
              and exists (select 1 from booking_periods bp where bp.booking_id = b.id and bp.status = 'issued' and bp.ends_at <> b.return_at
                             and bp.seq = (select count(*) from app.rental_periods(b.pickup_at, b.return_at)))
              and not exists (select 1 from booking_periods bp where bp.booking_id = b.id and bp.charge_status in ('pending', 'charged'))
  loop
    -- everything paid: the periods share the price by their days again (the old rule left the added days on the first one)
    if r.owed <= 0 then
      update booking_periods set amount_cents = 0, kept_cents = null where booking_id = r.id and status <> 'cancelled';
    end if;
    perform app.booking_periods_sync(r.id);
    if r.open_agreement is not null and not exists (select 1 from rental_agreement_signers g where g.agreement_id = r.open_agreement and g.signed_at is not null) then
      perform app.log_booking_event(r.id, 'adjusted', null, null, null,
        'The agreement waiting for a signature is made again: it ended before the return of the booking. Not emailed: send it from the booking when the renter should sign', null, 'system',
        jsonb_build_object('remade_quietly', true, 'agreement_id', r.open_agreement, 'migration', 7795));
      perform app.agreement_job_put('version', r.id);
    end if;
  end loop;
end $$;
