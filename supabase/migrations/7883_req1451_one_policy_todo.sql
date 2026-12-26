-- 7883 (REQ-1451): one Admin To do per booking with no RentalCover policy. A pickup within 24 hours used to add a second,
-- cover_missing, beside the open cover_buy one; now the open one is made urgent and retitled.

create or replace function app.cover_todo(p_booking uuid, p_type text default 'cover_buy') returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; c cover_policies; r renters; v vehicles; v_plan bigint; v_title text; v_open uuid;
begin
  select * into b from bookings where id = p_booking;
  v_title := left(format(case p_type when 'cover_missing' then '%s: pickup %s and no RentalCover policy' else '%s: buy the RentalCover policy before %s' end,
                         b.booking_number, app.fmt_at(b.pickup_at)), 200);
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
      coalesce(c.reason, 'No policy is recorded.'),
      'After buying: record the policy number on the booking page (Protection Plan policy) and add the document under Photos and files.',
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

-- warned once: an open warning, or one a person closed. A warning closed by a recorded policy or a removed plan can come back.
do $patch$
declare d text := pg_get_functiondef('public.server_cover_sweep(jsonb)'::regprocedure);
  o constant text := $o$not exists (select 1 from tasks t where t.dedupe_key = 'cover_missing:' || b.id)$o$;
begin
  if position(o in d) = 0 then raise exception '7883: server_cover_sweep has changed'; end if;
  execute replace(d, o, $n$not exists (select 1 from tasks t where t.booking_id = b.id and t.task_type in ('cover_buy', 'cover_missing')
                        and t.title like '%no RentalCover policy'
                        and (t.status in ('open', 'in_progress', 'waiting')
                             or (t.completed_by is not null and coalesce(t.completion_note, '') <> 'The RentalCover policy is recorded')))$n$);
end $patch$;

-- the pairs open now become one: the urgent warning stays (no second urgent email), the other closes
update tasks t set status = 'done', completed_at = now(), completion_note = 'Merged into one To do'
 where t.task_type = 'cover_buy' and t.status in ('open', 'in_progress', 'waiting')
   and exists (select 1 from tasks m where m.booking_id = t.booking_id and m.task_type = 'cover_missing' and m.status in ('open', 'in_progress', 'waiting'));
