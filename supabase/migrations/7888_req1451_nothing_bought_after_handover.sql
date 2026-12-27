-- 7888 (REQ-1451): once the car is handed over nothing is bought and no To do says to buy. RentalCover sells Canadians
-- renting in Canada no cover after pick-up
-- (rentalcover.com/help/amend-your-cover/purchase-rentalcover-protection-after-pick-up, read Dec 26 2026).

create or replace function app.cover_excluded(b public.bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    -- handed over. A purchase that may exist is looked up before anything is refunded
    when b.status in ('on_rent', 'returned', 'closed') and exists (select 1 from cover_policies c where c.booking_id = b.id and c.sent)
      then 'The car is handed over and a purchase may already exist: look in RentalCover first. If there is a policy, record its number on the booking. If there is none, it can no longer be bought: take the Protection Plan off the booking and refund it, or get proof of the renter''s own cover.'
    when b.status in ('on_rent', 'returned', 'closed')
      then 'The car is handed over, so a RentalCover policy can no longer be bought. Choices: take the Protection Plan off the booking and refund it, or get proof of the renter''s own cover. If it was bought before the handover, record its number on the booking.'
    when exists (select 1 from vehicles v where v.id = b.vehicle_id and v.class::text = 'pickup')
      then 'RentalCover''s policy wording excludes trucks. Arrange other cover.'
    when b.return_at > b.pickup_at + interval '365 days'
      then 'RentalCover covers a rental of at most 365 days. Arrange other cover.'
    when exists (select 1 from unnest(app.cover_ages(b)) a where a < 19 or a > 75)
      then 'RentalCover covers drivers aged 19 to 75 only, and a driver is outside that. Arrange other cover.'
    when exists (select 1 from renters r where r.id = b.renter_id and upper(btrim(coalesce(r.province, ''))) in ('QC', 'QUEBEC', 'QUÉBEC'))
      then 'RentalCover is not sold to Québec residents. Arrange other cover.'
  end
$$;

create or replace function app.cover_todo(p_booking uuid, p_type text default 'cover_buy') returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; c cover_policies; r renters; v vehicles; v_plan bigint; v_title text; v_open uuid; v_out boolean;
begin
  select * into b from bookings where id = p_booking;
  v_out := b.status in ('on_rent', 'returned', 'closed');
  v_title := left(case when v_out then format('%s: car is handed over and we have recorded no RentalCover policy', b.booking_number)
                       else format(case p_type when 'cover_missing' then '%s: pickup %s and no RentalCover policy' else '%s: buy the RentalCover policy before %s' end,
                                   b.booking_number, app.fmt_at(b.pickup_at)) end, 200);
  select id into v_open from tasks where booking_id = b.id and task_type in ('cover_buy', 'cover_missing')
     and status in ('open', 'in_progress', 'waiting') limit 1;
  if v_open is not null then
    if p_type = 'cover_missing' then
      update tasks set title = v_title, priority = 'urgent', due_at = least(due_at, now() + interval '1 hour') where id = v_open;
    end if;
    return;
  end if;
  select * into c from cover_policies where booking_id = p_booking;
  select * into r from renters where id = b.renter_id;
  select * into v from vehicles where id = b.vehicle_id;
  select coalesce(sum(li.amount_cents), 0) into v_plan from booking_line_items li where li.booking_id = b.id and li.charge_type = 'coverage_sold' and li.voided_at is null;
  perform app.raise_task(p_type => p_type, p_title => v_title,
    p_detail => concat_ws(E'\n',
      case when v_out then app.cover_excluded(b) else coalesce(c.reason, 'No policy is recorded.') end,
      case when not v_out then 'After buying: record the policy number on the booking page (Protection Plan policy) and add the document under Photos and files.' end,
      format('Renter: %s, born %s, %s, %s', r.legal_name, coalesce(r.date_of_birth::text, 'unknown'), coalesce(r.email, 'no email'), coalesce(r.mobile, 'no phone')),
      'Address: ' || coalesce(nullif(concat_ws(', ', r.address_line1, r.address_line2, r.city, r.province, r.postal_code, r.country), ''), 'not on file'),
      'Driver ages at pickup: ' || coalesce(array_to_string(app.cover_ages(b), ', '), 'unknown'),
      format('Cover from %s to %s (Toronto)', app.fmt_at(b.pickup_at), app.fmt_at(b.return_at)),
      format('Car: %s', concat_ws(' ', v.year::text, v.make, v.model)),
      format('The plan on the booking: %s.', app.fmt_money(v_plan))),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,
    p_due_at => greatest(least(b.pickup_at - interval '24 hours', now() + interval '4 hours'), now() + interval '30 minutes'),
    p_priority => case when b.pickup_at < now() + interval '24 hours' then 'urgent' else 'high' end,
    p_dedupe => p_type || ':' || b.id);
end $$;

-- an open To do raised before the handover is reworded at the next sweep
do $patch$
declare d text := pg_get_functiondef('public.server_cover_sweep(jsonb)'::regprocedure);
  o constant text := $o$if b.status in ('confirmed', 'on_rent') and c.status in ('bought', 'pending')$o$;
begin
  if position(o in d) = 0 then raise exception '7888: server_cover_sweep has changed'; end if;
  execute replace(d, o, $n$if b.status in ('on_rent', 'returned', 'closed') and c.status = 'manual' then
      v_reason := app.cover_excluded(b);
      update tasks set title = b.booking_number || ': car is handed over and we have recorded no RentalCover policy', priority = 'urgent',
             detail = concat_ws(E'\n', v_reason, substring(detail from 'Renter: .*$'))
       where booking_id = b.id and task_type in ('cover_buy', 'cover_missing') and status in ('open', 'in_progress', 'waiting')
         and position(v_reason in coalesce(detail, '')) = 0;
      update cover_policies set reason = v_reason, updated_at = now() where booking_id = c.booking_id and reason is distinct from v_reason;
    end if;
    $n$ || o);
end $patch$;
