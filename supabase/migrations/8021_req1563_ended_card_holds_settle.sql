-- REQ-1563: a card hold ends at the bank by itself; from then on nothing is held and nothing can be charged on it. Our record kept
-- saying "held", and every hour asked a person to "check Stripe", a service we closed: on Jan 1 2027 twelve such To dos were open,
-- the oldest from Nov 8. Staff could already press "Mark settled (released by expiry)". Now the record does the same by itself
-- 14 days after the hold ended, only when the trip is over, nothing is owed and no claim is open. No money moves, nobody is
-- told that a deposit was sent back, and a deposit that was really taken (captured, e-Transfer, cash) is never touched.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- (8020, its slow part) the checks that asked a person only because nothing answered are asked again now; their To do closes when the signature matches
update esign_sessions e set id_match = 'not_checked', id_match_tries = 1, id_match_reason = 'The check did not answer yet: it is asked again by itself', id_match_at = now() - interval '1 hour'
 where e.id_match = 'unsure' and e.signature_path is not null and e.signed_at > now() - interval '60 days' and (e.id_match_reason like 'The model did not answer%' or e.id_match_reason like 'The comparison failed%' or e.id_match_reason like 'The day''s ID check allowance%')
   and exists (select 1 from tasks t where t.dedupe_key = 'signature_id_review:' || e.id::text and t.status in ('open', 'in_progress', 'waiting'));

create function app.deposit_expiry_settle_due(p_now timestamptz default now())
returns setof uuid language sql stable security definer set search_path = public, app, pg_temp as $$
  select d.id from deposits d join bookings b on b.id = d.booking_id
   where app.deposit_hold_expired(d) and d.hold_expires_at < p_now - interval '14 days'
     and b.status::text in ('returned', 'closed', 'cancelled', 'no_show') and d.captured_cents = 0 and d.held_back_cents = 0 and not coalesce(d.held_as_charge, false)
     and app.booking_balance_open(b.id) <= 0
     and not exists (select 1 from payments p where p.booking_id = b.id and p.status = 'pending' and p.server_action is not null)
     and not exists (select 1 from claims c where c.booking_id = b.id and c.status::text not in ('closed', 'denied', 'withdrawn', 'distributed')) $$;
revoke all on function app.deposit_expiry_settle_due(timestamptz) from public, anon, authenticated;
grant execute on function app.deposit_expiry_settle_due(timestamptz) to service_role;

create function app.deposit_expiry_settle()
returns integer language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d deposits; b bookings; v_left bigint; v_n integer := 0;
begin
  for d in select x.* from deposits x where x.id in (select app.deposit_expiry_settle_due())
            and x.method = 'card_hold' and x.status = 'held' and x.captured_cents = 0 for update skip locked loop   -- rechecked on the locked row
    begin
      select * into b from bookings where id = d.booking_id;
      v_left := greatest(d.amount_cents - d.applied_cents - d.held_back_cents - d.released_cents, 0);
      perform set_config('app.deposit_expiry', d.id::text, true);
      update deposits set status = 'settled', released_cents = released_cents + v_left, updated_at = now() where id = d.id;
      perform set_config('app.deposit_expiry', '', true);
      insert into deposit_events (deposit_id, kind, amount_cents, note) values (d.id, 'released', v_left, 'Released by expiry: the card hold ended; no money moved');
      perform app.resolve_tasks(array['approve_deposit_release', 'release_deposit', 'deposit_hold_lapsed', 'deposit_hold_expiring'], b.id, null, 'Released by expiry');
      update tasks set status = 'done', completed_at = now(), completion_note = 'The card hold ended at the bank; recorded as released by expiry'
       where dedupe_key = 'deposit_money_review:hold:' || d.id and status in ('open', 'in_progress', 'waiting');
      perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
        format('Deposit marked settled: released by expiry (the card hold of %s ended)', app.fmt_money(d.amount_cents)), null, 'system',
        jsonb_build_object('deposit_id', d.id, 'released_by_expiry', true));
      v_n := v_n + 1;
    exception when others then   -- one deposit never stops the hourly check
      raise warning '8021: deposit % not settled: %', d.id, sqlstate;
    end;
  end loop;
  return v_n;
end $$;
revoke all on function app.deposit_expiry_settle() from public, anon, authenticated;
grant execute on function app.deposit_expiry_settle() to service_role;

-- the hourly deposit check settles them first, and its To do says what to do today
select pg_temp.patch_fn('public.server_deposit_guard_sweep_pre0541()'::regprocedure, '  -- a hold the records still call held after it lapsed:', '  perform app.deposit_expiry_settle();   -- 8021
  -- a hold the records still call held after it lapsed:');
select pg_temp.patch_fn('public.server_deposit_guard_sweep_pre0541()'::regprocedure, 'the deposit hold lapsed on %s but is still recorded as held: check Stripe, then settle or charge by hand', 'the card hold for the deposit ended on %s: bill what is still owed, or take a new deposit while the car is out');

-- staff hear "Deposit released" only when one was: an expired hold is not
select pg_temp.patch_fn('app.sa_deposit()'::regprocedure, 'if new.released_at is not null and', $q$if coalesce(current_setting('app.deposit_expiry', true), '') <> new.id::text and new.released_at is not null and$q$);
