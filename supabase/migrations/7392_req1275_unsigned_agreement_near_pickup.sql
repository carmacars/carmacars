-- 7392 (REQ-1275, from the CC-10843 finding Dec 22, not an owner instruction): a CLA went out on Dec 14 with no signed
-- rental agreement. Six agreement versions were opened and voided; staff unlocked the car by text at the pickup time and no
-- handover was recorded, so the signing check of the handover never ran and nobody was told the agreement was unsigned.
-- Now a confirmed renter booking (not an insurer, owner or placeholder booking) whose renter has not signed, from 2 hours
-- before the pickup to 3 hours after it and not handed over, raises the urgent alert of REQ-1274 (rule
-- renter_waiting_at_pickup, to the person on the handover job and every Admin) with an urgent Fleet To do
-- renter_unsigned_pickup. The reminders job (every 5 minutes) repeats the alert every 10 minutes until a person takes the
-- To do, the renter signs or the handover is recorded; the To do closes itself once the renter signs or the car is handed over.
-- No applied migration is edited: app.pickup_wait_alert (7391) and app.notify_reminders are patched from their live
-- definitions. SCHEMA_MARKER 7392.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7392: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

update staff_alert_rules
   set label = 'A renter is waiting at pickup, or the pickup is near and the agreement is not signed',
       hint = 'Repeats every 10 minutes until someone takes the To do, the renter signs or the handover is recorded.'
 where rule = 'renter_waiting_at_pickup';
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('renter_unsigned_pickup', 'fleet', 'The pickup is near and the renter has not signed', 'urgent', 'expires', null)
on conflict (task_type) do nothing;

-- the alert of REQ-1274, with the reason "unsigned": its own To do type, text and dedupe key
select pg_temp.patch_fn('app.pickup_wait_alert(uuid, text, timestamptz)'::regprocedure,
  $o$  v_what text := case p_reason when 'missed_calls' then 'keeps calling and nobody answers'$o$,
  $n$  v_what text := case p_reason when 'unsigned' then 'has not signed the rental agreement'   -- 7392 (REQ-1275)
                               when 'missed_calls' then 'keeps calling and nobody answers'$n$);
select pg_temp.patch_fn('app.pickup_wait_alert(uuid, text, timestamptz)'::regprocedure,
  $o$  v_task := app.raise_task(p_type => 'renter_waiting_pickup', p_title => v_title,
    p_detail => left(format('Pickup %s at %s for the %s. Handover job: %s. Go now or call the renter, then take this To do so the alerts stop, and record the handover.',$o$,
  $n$  v_task := app.raise_task(p_type => case when p_reason = 'unsigned' then 'renter_unsigned_pickup' else 'renter_waiting_pickup' end, p_title => v_title,
    p_detail => left(format(case when p_reason = 'unsigned'
                  then 'Pickup %s at %s for the %s. Handover job: %s. Do not hand over or unlock the car until the agreement is signed. Call the renter and resend the signing link from the booking, then take this To do so the alerts stop.'
                  else 'Pickup %s at %s for the %s. Handover job: %s. Go now or call the renter, then take this To do so the alerts stop, and record the handover.' end,$n$);
select pg_temp.patch_fn('app.pickup_wait_alert(uuid, text, timestamptz)'::regprocedure,
  $o$    p_dedupe => 'renter_waiting_pickup:' || b.id || ':' || extract(epoch from b.pickup_at)::bigint);$o$,
  $n$    p_dedupe => case when p_reason = 'unsigned' then 'renter_unsigned_pickup:' else 'renter_waiting_pickup:' end || b.id || ':' || extract(epoch from b.pickup_at)::bigint);$n$);
select pg_temp.patch_fn('app.pickup_wait_alert(uuid, text, timestamptz)'::regprocedure,
  $o$    format('Pickup %s at %s. Nobody has recorded the handover.', app.fmt_at(b.pickup_at), app.booking_leg_place(b.id, 'pickup')),$o$,
  $n$    format(case when p_reason = 'unsigned' then 'Pickup %s at %s. The rental agreement is not signed: do not hand over the car.'
                else 'Pickup %s at %s. Nobody has recorded the handover.' end, app.fmt_at(b.pickup_at), app.booking_leg_place(b.id, 'pickup')),$n$);

create function app.agreement_signed(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from rental_agreements a where a.booking_id = p_booking and a.status in ('signed', 'completed') and a.renter_signed_at is not null)
$$;

-- every 5 minutes: close the To dos the renter's signature or the handover answered; alert for the rest until a person takes it
create function app.unsigned_pickup_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now,
         completion_note = case when b.handed_over_at is not null then 'The car was handed over' when b.status <> 'confirmed' then 'The booking is ' || b.status else 'The renter signed the agreement' end
    from bookings b
   where t.task_type = 'renter_unsigned_pickup' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (b.handed_over_at is not null or b.status <> 'confirmed' or app.agreement_signed(b.id));
  for r in select b.id from bookings b
            where b.status = 'confirmed' and b.handed_over_at is null and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and b.bill_to = 'renter' and b.insurer_id is null and b.insurer_adjuster_id is null and b.insurer_rate_id is null
              and b.pickup_at between p_now - interval '3 hours' and p_now + interval '2 hours'
              and not app.agreement_signed(b.id)
              and not exists (select 1 from tasks t where t.task_type = 'renter_unsigned_pickup' and t.booking_id = b.id
                                and t.dedupe_key = 'renter_unsigned_pickup:' || b.id || ':' || extract(epoch from b.pickup_at)::bigint
                                and (t.assigned_to is not null or t.status <> 'open')) loop
    if app.pickup_wait_alert(r.id, 'unsigned', p_now) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$    raise warning '7391: pickup wait sweep failed: %', sqlerrm;
  end;$o$,
  $n$    raise warning '7391: pickup wait sweep failed: %', sqlerrm;
  end;
  begin
    v := v + app.unsigned_pickup_sweep(p_now);   -- 7392 (REQ-1275)
  exception when others then
    raise warning '7392: unsigned pickup sweep failed: %', sqlerrm;
  end;$n$);

revoke all on function app.agreement_signed(uuid), app.unsigned_pickup_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.agreement_signed(uuid), app.unsigned_pickup_sweep(timestamptz) to service_role;
