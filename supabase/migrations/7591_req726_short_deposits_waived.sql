-- 7591 (REQ-726; Abbas Dec 4 2026: "where staff accepted an e-Transfer deposit below the 2x rule, waive the difference;
-- never tell the renter they owe it"). app.deposit_waive (5575) does it for one booking when an Admin asks; the bookings of
-- November were never done by hand. The requirement says every such booking, found with a query.
--   1. app.deposit_short_waive(): every booking whose car went out (on the road for a day, returned or closed) with an
--      e-Transfer or cash deposit taken below what the offline rule asks: the difference is waived with the reason
--      "accepted below 2x by staff", written on the booking history and in the audit log. Nothing is sent to anyone, no money
--      moves, the deposit taken stands. Left alone: a booking with no deposit taken; one where an Admin declined a waiver (the renter
--      pays the rest); one with an e-Transfer waiting to be checked; one whose deposit an Admin set by hand or raised after it was taken.
--   2. It runs once here for the bookings of the past, then every day.
-- SCHEMA_MARKER 7591. No applied migration is edited.
set local check_function_bodies = off;

create function app.deposit_short_waive(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  b bookings;
  s jsonb;
  v_owed bigint;
  v_done jsonb := '[]'::jsonb;
begin
  for r in
    select k.id from bookings k join deposits d on d.booking_id = k.id
     where k.booking_type::text <> 'owner' and k.deposit_waived_at is null
       and d.method = 'offline' and d.paid_method in ('e_transfer', 'cash') and d.amount_cents > 0
       and (k.status::text in ('returned', 'closed') or (k.status::text = 'on_rent' and k.handed_over_at < p_now - interval '1 day'))
       -- short because staff accepted less, not because the deposit was set or raised afterwards: that rest is still asked for
       and k.debit_deposit_cents is null
       and not exists (select 1 from booking_events e where e.booking_id = k.id and e.created_at >= coalesce(d.taken_at, d.created_at)
                         and (e.details ->> 'deposit_after')::bigint > (e.details ->> 'deposit_before')::bigint)
       and not exists (select 1 from booking_staff_edits x, jsonb_array_elements(case when jsonb_typeof(x.changes) = 'array' then x.changes else '[]'::jsonb end) c
                        where x.booking_id = k.id and x.edited_at >= coalesce(d.taken_at, d.created_at) and c ->> 'field' = 'deposit_cents'
                          and (c ->> 'after')::bigint > coalesce((c ->> 'before')::bigint, 0))
       and not exists (select 1 from deposit_waive_requests w where w.booking_id = k.id and w.status in ('open', 'declined'))
       and not exists (select 1 from tasks t where t.booking_id = k.id and t.task_type = 'etransfer_check' and t.status not in ('done', 'cancelled'))
     order by k.booking_number
       for update of k skip locked
  loop
    s := app.deposit_state(r.id);
    v_owed := coalesce((s ->> 'owed_cents')::bigint, 0);
    continue when v_owed <= 0;
    begin
      update bookings set debit_deposit_cents = (s ->> 'required_cents')::bigint - v_owed, updated_at = now() where id = r.id returning * into b;
      if (app.deposit_state(b.id) ->> 'owed_cents')::bigint <> 0 then raise exception 'the deposit is still short'; end if;
      perform app.log_booking_event(b.id, 'deposit_waived', b.status::text, b.status::text, null,
        format('Deposit waived in part: %s of %s (accepted below %sx by staff)', app.fmt_money(v_owed), app.fmt_money((s ->> 'required_cents')::bigint), (s ->> 'multiplier')::numeric::float8),
        null, 'system', jsonb_build_object('deposit_waived_cents', v_owed, 'required_cents', (s ->> 'required_cents')::bigint,
          'taken_cents', (s ->> 'taken_cents')::bigint, 'method', s ->> 'method', 'part', true));
      perform app.resolve_tasks(array['take_deposit', 'deposit_declined'], b.id, null, 'Deposit waived: accepted below the offline rule by staff');
      -- an open e-Transfer request stops asking for the deposit; nothing is sent
      update etransfer_requests set status = 'replaced', closed_at = now() where booking_id = b.id and status = 'open' and deposit_cents > 0 and rental_cents = 0;
      update etransfer_requests set deposit_cents = 0, total_cents = rental_cents where booking_id = b.id and status = 'open' and deposit_cents > 0;
      insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
      values (null, 'deposit_waive', 'bookings', b.id::text,
              jsonb_build_object('required_cents', (s ->> 'required_cents')::bigint, 'taken_cents', (s ->> 'taken_cents')::bigint),
              jsonb_build_object('waived_cents', v_owed, 'whole', false, 'method', s ->> 'method', 'reason', 'accepted below 2x by staff', 'req', 'REQ-726'));
      v_done := v_done || jsonb_build_object('booking', b.booking_number, 'waived_cents', v_owed);
    exception when others then
      raise warning '7591: the deposit of % was not waived: %', r.id, sqlerrm;
    end;
  end loop;
  return v_done;
end $$;
comment on function app.deposit_short_waive(timestamptz) is '7591 (REQ-726): waives the difference on every e-Transfer or cash deposit staff accepted below the offline rule, once the car went out. Nothing is sent and no money moves.';
revoke all on function app.deposit_short_waive(timestamptz) from public, anon, authenticated;
grant execute on function app.deposit_short_waive(timestamptz) to service_role;

select app.deposit_short_waive();

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise warning 'pg_cron is not in this database: the short deposit job is not scheduled';
    return;
  end if;
  perform cron.schedule('carmacars-short-deposits', '25 9 * * *', $q$select app.deposit_short_waive()$q$);
end $$;
