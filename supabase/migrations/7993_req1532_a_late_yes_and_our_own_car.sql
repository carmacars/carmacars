-- 7993 (REQ-1532): our own cars come first also when a partner answers late. They were asked while none of ours fitted; then the renter asked
-- again, one of ours had come free, and the agent was told to offer it. A partner's yes after that still told the agent to offer their car. Now
-- the lead ends with our car, and a partner who said yes is told that the car is not needed. When the renter refuses ours, the site asks again.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), chr(13), '');
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7993: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;


select pg_temp.patch_fn('public.server_partner_wa_answer(uuid,text,text,boolean)'::regprocedure, $o$  if v is not null then
    for c in select q.* from partner_car_checks q join vehicles vv$o$,
$n$  -- 7993: one of ours came free after they were asked: the renter holds its offer, or it still fits. Our own cars come first
  if v is not null and l.own_pick is not null and (exists (select 1 from bookings b where b.id = any (l.booking_ids) and b.vehicle_id = l.own_pick and b.status in ('offered', 'pending_payment', 'confirmed', 'on_rent'))
       or coalesce((select (o ->> 'fits')::boolean from jsonb_array_elements(app.own_car_search(app.partner_lead_car(l.id), l.pickup_at, l.return_at, l.booking_ids[1])) o where (o ->> 'vehicle_id')::uuid = l.own_pick), false)) then
    v_kept := false;   -- somebody else still waits for this car: the partner is not told that it is not needed
    for x in select q.id, q.renter_note from partner_car_checks q where q.lead_id = l.id and q.free is null loop
      if x.renter_note is not null then   -- a person with no request yet: an Admin reads the answer for them
        perform app.partner_car_todo(x.id, format('%s answered %s in the chat.', p.business_name, case when v then 'yes' else 'no' end)); v_kept := true;
      elsif app.partner_check_hand_over(x.id) then v_kept := true;
      else perform app.partner_car_drop(x.id, 'One of our own cars fits');
      end if;
    end loop;
    perform app.partner_lead_close(l.id, 'One of our own cars fits', case when v_kept then p.id end);
    return jsonb_build_object('result', 'ours');
  end if;
  if v is not null then
    for c in select q.* from partner_car_checks q join vehicles vv$n$);
