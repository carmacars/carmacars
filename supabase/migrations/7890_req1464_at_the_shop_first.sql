-- 7890 (REQ-1464, the owner, Dec 27): a renter stood at the shop with the car and got no answer for seven minutes. Every new message
-- ("Good ?", "???") started the agents' two-minute pause again, so the more they wrote, the longer they waited.
-- 1. A renter due within a day is given to an agent two minutes after their FIRST unanswered message; only the last 30 seconds must be quiet.
-- 2. A pickup or return within three hours goes before every other conversation.
-- 3. The automatic "Thanks for your message" is not sent to somebody we texted or called in the last day.
-- 4. When the renter told us that they are here or left the car, the alert asks to check the car, it does not say "not back".

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7890: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1.
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$else v.waiting end as waiting, s.soon,$q$, $q$else v.waiting end as waiting, v.waiting as since /* 7890 */, s.soon,$q$);
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$where w.waiting < p_now - case when w.soon then interval '2 minutes' else interval '3 minutes' end and coalesce(w.last_in, w.waiting) < p_now - interval '2 minutes'$q$,
  $q$where case when w.soon then w.since < p_now - interval '2 minutes' and coalesce(w.last_in, w.waiting) < p_now - interval '30 seconds' /* 7890 */
                else w.waiting < p_now - interval '3 minutes' and coalesce(w.last_in, w.waiting) < p_now - interval '2 minutes' end$q$);

-- 2.
create function app.renter_at_door(p_renter uuid, p_now timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from bookings b where b.renter_id = p_renter
                    and ((b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') and b.pickup_at between p_now - interval '3 hours' and p_now + interval '3 hours')
                      or (b.status in ('on_rent', 'returned') and b.return_at between p_now - case when b.status = 'on_rent' then interval '24 hours' else interval '3 hours' end and p_now + interval '3 hours')))
$$;
revoke all on function app.renter_at_door(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.renter_at_door(uuid, timestamptz) to service_role;
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$case when v_due is not null or x.kind = 'r' and app.says_late_or_longer(x.said) then 1 else 2 end$q$,
  $q$case when x.kind = 'r' and (app.renter_at_door(split_part(x.convo, ':', 2)::uuid, p_now) /* 7890 */ or app.says_late_or_longer(x.said)) then 1 else 2 end$q$);

-- 3.
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$a.direction = 'out' and a.started_at > now() - interval '10 minutes')$q$, $q$a.direction = 'out' and a.started_at > now() - interval '24 hours')$q$);
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$o.created_at > now() - interval '10 minutes' and$q$, $q$o.created_at > now() - interval '24 hours' and$q$);
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure, $q$'texted in the last 10 minutes'$q$, $q$'texted or called in the last day'$q$);

-- 4.
create function app.says_here_or_left(p_text text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select (app.call_says_returned(t.x) or t.x ~* '\m(i am|i''m|im|we are|we''re) (already |now |just )?(here|outside|parked)\M(?! (of|the) )')
     -- on the way, late, or not yet: the car is still out
     and t.x !~* '\m(will|would|''ll|going to|not|if|when|until|till|late|away|minutes?|mins?|hours?|hrs?|traffic|on my way|at (work|home))\M'
    from (select translate(coalesce(p_text, ''), chr(8217) || chr(8216), '''''') as x) t
$$;
create function app.renter_says_back(p_renter uuid, p_mobile text, p_from timestamptz, p_to timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from phone_threads t join phone_activity a on a.thread_id = t.id
                  where (t.renter_id = p_renter or t.number = app.phone_e164(p_mobile))
                    and a.kind = 'text' and a.direction = 'in' and a.started_at between p_from and p_to and app.says_here_or_left(a.body))
      or exists (select 1 from messages m where m.renter_id = p_renter and m.direction = 'inbound' and m.occurred_at between p_from and p_to and app.says_here_or_left(m.body))
$$;
revoke all on function app.says_here_or_left(text) from public, anon, authenticated;
revoke all on function app.renter_says_back(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.says_here_or_left(text) to service_role;
grant execute on function app.renter_says_back(uuid, text, timestamptz, timestamptz) to service_role;
select pg_temp.patch_fn('app.not_back_alerts(timestamptz)'::regprocedure, 'select b.id, b.booking_number, b.return_at,', 'select b.id, b.booking_number, b.return_at, b.renter_id,');
select pg_temp.patch_fn('app.not_back_alerts(timestamptz)'::regprocedure,
  $q$    v_who := concat_ws(', ',$q$,
  $q$    if app.renter_says_back(r.renter_id, r.mobile, r.return_at - interval '2 hours', p_now) then   -- 7890
      v_title := format('%s: the renter says the car is here (due %s). Check the car and record the return', r.booking_number, app.fmt_time(r.return_at));
    end if;
    v_who := concat_ws(', ',$q$);
