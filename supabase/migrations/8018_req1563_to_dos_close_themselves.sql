-- REQ-1563: on Jan 1 2027, 563 To dos were open, many about something that had already happened or that nobody could act on any
-- more: a late return of a rental that was extended, cover to buy for a car that is back, a card name on a cancelled booking,
-- a pickup report for a rental weeks old. Each kind had one way to close (a person, or the end of the booking). Now the hourly
-- sweep closes a To do as soon as its question is answered, and says why. None of these moves money or changes a booking.

create function app.dh_resolved_tasks_8018()
returns table(task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with o as materialized (
    select t.id, t.task_type, t.dedupe_key, t.created_at, t.detail, t.renter_id, t.vehicle_id, b.id as b_id, b.status::text as st, b.return_at, b.bill_to,
           b.deposit_waived_at, b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show') as over
      from tasks t left join bookings b on b.id = t.booking_id
     where t.status in ('open', 'in_progress', 'waiting'))
  -- late: the rental was extended since (still late later: the job asks again)
  select o.id, 'The return is now ' || app.fmt_at(o.return_at)
    from o where o.task_type in ('late_return', 'late_return_admin', 'past_trip_open', 'checkout_needed') and o.st in ('on_rent', 'confirmed') and o.return_at > now()
  union all
  -- the next week of a long rental: asked per return time, so a new return time means that week is settled
  select o.id, case when o.over then 'The rental is over' else 'The return is now ' || app.fmt_at(o.return_at) end
    from o where o.task_type = 'rolling_week_due' and o.b_id is not null and o.dedupe_key not like '%:owed'
     and (o.over or o.dedupe_key is distinct from 'rolling_week_due:' || o.b_id || ':' || extract(epoch from o.return_at)::bigint)
  union all
  select o.id, 'The booking is over (' || replace(o.st, '_', ' ') || ')'
    from o where o.over and case
      when o.task_type in ('card_name_review', 'pickup_gap') then true
      -- a car that came back with the plan still charged and no policy: a person decides about that money
      when o.task_type in ('cover_buy', 'cover_missing') then o.st not in ('returned', 'closed')
           or not exists (select 1 from booking_line_items l where l.booking_id = o.b_id and l.charge_type = 'coverage_sold' and l.voided_at is null)
      -- an expired request still waits for the insurer (app.insurer_request_open) until the days it asked for are over
      when o.task_type = 'insurer_replacement_request' then o.st <> 'expired' or o.return_at < now() end
  union all
  -- a card hold that ended: another deposit is there, or an Admin waived it
  select o.id, 'The deposit is taken or waived'
    from o where o.task_type in ('deposit_hold_lapsed', 'deposit_hold_expiring') and o.b_id is not null
     and not exists (select 1 from deposits h where h.booking_id = o.b_id and h.status = 'held' and h.method = 'card_hold' and not app.deposit_hold_expired(h))
     and (o.deposit_waived_at is not null
          or exists (select 1 from deposits d where d.booking_id = o.b_id and (d.status = 'captured' or d.status = 'held' and d.method <> 'card_hold')))
  union all
  -- a rental added while it was already underway: the one thing each To do asked for is there
  select o.id, x.why from o cross join lateral (select case o.task_type
      when 'live_rental_identity' then case when exists (select 1 from booking_drivers d where d.booking_id = o.b_id and d.role = 'renter')
          and not exists (select 1 from booking_drivers d where d.booking_id = o.b_id and d.identity_verified_on is null)
        then 'The drivers are verified' end
      when 'live_rental_coverage' then case when o.bill_to <> 'renter' then 'The insurer pays: the coverage comes from the insurer' end
      when 'live_rental_deposit' then case when o.deposit_waived_at is not null
          or exists (select 1 from deposits d where d.booking_id = o.b_id and d.status in ('held', 'captured') and not app.deposit_hold_expired(d))
        then 'The deposit is taken or waived' end
      when 'live_rental_condition' then case when exists (select 1 from condition_reports c where c.booking_id = o.b_id and c.kind = 'pickup' and c.completed_at is not null)
        then 'The pickup report is there' end
      when 'live_rental_car_status' then case when exists (select 1 from vehicles v where v.id = o.vehicle_id and v.status = 'on_rent') then 'The car shows On rent' end
      when 'live_rental_insurance' then case when app.vehicle_on_policy(o.vehicle_id) then 'The car is on the fleet policy' end
      when 'live_rental_agreement' then case when app.agreement_signed_for(o.b_id) then 'The agreement is signed'
        when exists (select 1 from tasks s where s.booking_id = o.b_id and s.task_type = 'rental_out_unsigned' and s.status in ('open', 'in_progress', 'waiting'))
        then 'The To do "out and not signed" of this rental covers it' end
    end as why) x
   where o.task_type like 'live\_rental\_%' and o.st in ('on_rent', 'confirmed') and x.why is not null
  union all
  -- an email the assistant could not answer: somebody wrote to them after it, or an agent read it and it needs no answer
  select o.id, 'The email is answered'
    from o cross join lateral (select app.todo_person(o.detail, null) as mail offset 0) p
   where o.task_type = 'auto_reply_handoff' and o.detail like '%Reply in the inbox.%' and p.mail like '%@%'
     and (exists (select 1 from app_events v where v.code in ('sales_lead_reply', 'sales_form_follow_up') and v.payload ->> 'to' = p.mail and v.created_at > o.created_at)
          or exists (select 1 from auto_replies a where a.channel = 'email' and a.sender = p.mail and a.status = 'sent' and a.created_at > o.created_at)
          or exists (select 1 from messages m where (m.renter_id in (select r.id from renters r where lower(r.email) = p.mail) or m.owner_id in (select w.id from owners w where lower(w.email) = p.mail))
                       and m.direction = 'outbound' and m.channel in ('email', 'portal', 'whatsapp') and m.sent_by is not null and m.template_code is null and m.occurred_at > o.created_at)
          or exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and e.created_at > o.created_at
                       and split_part(e.source_ref, '@', 1) in (select 'e:' || i.id from inbound_emails i where lower(i.from_address) = p.mail
                                                                union all select 'r:' || r.id from renters r where lower(r.email) = p.mail
                                                                union all select 'o:' || w.id from owners w where lower(w.email) = p.mail
                                                                union all select 'l:' || l.id from leads l where lower(l.email) = p.mail)))
$$;
comment on function app.dh_resolved_tasks_8018() is 'Open To dos whose question is answered or can no longer be acted on, with the reason (REQ-1563)';
revoke all on function app.dh_resolved_tasks_8018() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks_8018() to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.dh_resolved_tasks()'::regprocedure, '  select * from app.dh_resolved_tasks_7767()',
  E'  select * from app.dh_resolved_tasks_7767()\n  union all\n  select * from app.dh_resolved_tasks_8018()');

-- a reminder of one day, or of one moment, ends with it
select pg_temp.patch_fn('app.todo_expires_after(text)'::regprocedure, $q$then interval '2 days' else$q$,
  $q$then interval '2 days'
              when p_type in ('opening_checks', 'closing_checks') then interval '1 day'   -- 8018
              when p_type = 'agent_over_person' then interval '2 days'
              when p_type = 'live_rental_condition' then interval '7 days'
              when p_type = 'auto_reply_handoff' then interval '14 days' else   -- as long as the agents look back for an email that waits (app.waiting_elsewhere)
                $q$);

-- a rental the insurer pays has its coverage from the insurer (the rule of app.protection_block): no proof is asked for
select pg_temp.patch_fn('app.manual_rental_went_out(uuid,uuid)'::regprocedure, $q$if b.booking_type <> 'owner' and coalesce(b.coverage_option, 0) not in (3, 4)$q$,
  $q$if b.booking_type <> 'owner' and b.bill_to = 'renter' and coalesce(b.coverage_option, 0) not in (3, 4)$q$);
