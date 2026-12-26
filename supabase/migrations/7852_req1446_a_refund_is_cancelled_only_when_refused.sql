-- REQ-1446: a deposit refund is cancelled or shown as held again only when it surely did not happen. A timeout or a lost
-- connection is not an answer: the processor may have made the refund.
alter table public.payments add column server_unclear boolean not null default false, add column server_put_back boolean not null default false;
-- tries made before the runner said which answers were refusals count as unclear
update public.payments set server_unclear = true where server_action = 'refund_deposit' and status = 'pending' and server_attempts > 0;

-- the deposit and the statement go back to held: only for a refund that was never made
create function app.deposit_refund_put_back(p_payment uuid, p_processor_says boolean default false) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x payments; v_dep uuid;
begin
  select * into x from payments where id = p_payment for update;
  -- p_processor_says: the processor itself reported this refund as failed
  if x.id is null or x.server_action is distinct from 'refund_deposit' or x.server_put_back
     or (not p_processor_says and (x.server_unclear or exists (select 1 from payment_processor_details pd where pd.payment_id = x.id and pd.processor_refund_id is not null))) then
    return false;
  end if;
  update deposits set released_cents = greatest(released_cents - x.amount_cents, 0), status = 'captured',
         released_at = case when released_cents > x.amount_cents then released_at end
   where booking_id = x.booking_id returning id into v_dep;
  if v_dep is null then return false; end if;
  update booking_statements set deposit_returned_cents = greatest(deposit_returned_cents - x.amount_cents, 0)
   where id = (select id from booking_statements where booking_id = x.booking_id and deposit_returned_cents > 0 limit 1);
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note) values (v_dep, 'failed', x.amount_cents, x.id, 'The refund was not sent: still held');
  update payments set server_put_back = true where id = x.id;
  return true;
end $$;

-- the processor says after all that it went: returned again, and a person checks it was not also sent by hand
create function app.deposit_refund_came_late() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_dep uuid; v_id uuid; v_st uuid;
begin
  select id into v_dep from deposits where booking_id = new.booking_id;
  -- the money has already moved: whoever approved the release need not be able to approve it today
  perform set_config('app.deposit_expiry', coalesce(v_dep::text, ''), true);
  update deposits set released_cents = released_cents + new.amount_cents,
         status = case when applied_cents + released_cents + new.amount_cents = amount_cents then 'settled' else status end, released_at = now()
   where booking_id = new.booking_id and applied_cents + held_back_cents + released_cents + new.amount_cents <= amount_cents returning id into v_id;
  perform set_config('app.deposit_expiry', '', true);
  if v_id is not null then
    update booking_statements set deposit_returned_cents = deposit_returned_cents + new.amount_cents
     where id = (select id from booking_statements where booking_id = new.booking_id limit 1) returning id into v_st;
    insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note) values (v_id, 'released', new.amount_cents, new.id, 'The processor confirmed a refund that had been cancelled');
  end if;
  update payments set server_put_back = false where id = new.id;
  select * into b from bookings where id = new.booking_id;
  perform app.raise_task(p_type => 'deposit_money_stuck',
    p_title => format('Booking %s: a cancelled deposit refund of %s went through after all: check it was not also sent another way', b.booking_number, app.fmt_money(new.amount_cents)),
    p_booking => b.id, p_renter => b.renter_id, p_related_table => 'payments', p_related_id => new.id, p_dedupe => 'deposit_refund_late:' || new.id);
  return new;
end $$;
create trigger deposit_refund_came_late after update of status on public.payments
  for each row when (old.server_put_back and new.status = 'succeeded' and old.status is distinct from new.status) execute function app.deposit_refund_came_late();
revoke all on function app.deposit_refund_put_back(uuid, boolean), app.deposit_refund_came_late() from public, anon, authenticated;
grant execute on function app.deposit_refund_put_back(uuid, boolean), app.deposit_refund_came_late() to service_role;

create or replace function public.server_money_auto_plan() returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare c record; p record; v_gone boolean;
begin
  for c in select s.id, s.booking_id from money_auto_sends s
            where s.kind = 'deposit' and s.rail = 'card_refund' and s.status = 'claimed' and s.created_at < now() - interval '3 days' loop
    v_gone := false;
    -- never asked, or refused outright: an unclear answer or a refund id at the processor keeps it open
    for p in update payments x set status = 'cancelled' where x.booking_id = c.booking_id and x.server_action = 'refund_deposit' and x.status = 'pending'
           and x.server_attempts < 5 and not x.server_unclear and (x.server_asked_at is null or x.server_attempted_at >= x.server_asked_at)
           and coalesce(x.server_asked_at, x.server_attempted_at, x.created_at) < now() - interval '10 minutes'
           and not exists (select 1 from payment_processor_details pd where pd.payment_id = x.id and pd.processor_refund_id is not null)
        returning x.id loop
      v_gone := app.deposit_refund_put_back(p.id) or v_gone;
    end loop;
    if v_gone then
      perform public.server_money_auto_result(c.id, jsonb_build_object('status', 'failed',
        'error', 'the deposit refund was not done in three days and is cancelled on the site, so the deposit shows as held again. Give it back by hand only if Airwallex shows no refund on that card payment'));
    end if;
  end loop;
  return public.server_money_auto_plan_pre7849();
end $$;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch of % does not match once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('public.server_money_action_finish(uuid, jsonb)', 'server_last_error = v_err where id = x.id;',
  $n$server_last_error = v_err, server_unclear = server_unclear or (not v_ok and not coalesce((p ->> 'refused')::boolean, false)) where id = x.id;$n$);
-- the fifth refusal: held again; after an unclear answer it stays as it is and a person looks first
select pg_temp.patch_fn('public.server_money_action_finish(uuid, jsonb)', $o$    perform app.raise_task(p_type => 'deposit_money_stuck',$o$,
  $n$    perform app.deposit_refund_put_back(x.id);
    perform app.raise_task(p_type => 'deposit_money_stuck',$n$);
select pg_temp.patch_fn('public.server_money_action_finish(uuid, jsonb)', $o$else 'Do it in Stripe or give it back another way, then record it on the booking (Money).' end,$o$,
  $n$when x.server_action = 'refund_deposit' then 'Look in Airwallex first: give it back by hand only if no refund is there, then record it on the booking (Money).'
                                                         else 'Do it in Stripe or give it back another way, then record it on the booking (Money).' end,$n$);
-- a try whose answer never came stays unclear for good: a later refusal says nothing about it
select pg_temp.patch_fn('public.server_money_action(uuid)', 'update payments set server_asked_at = now() where',
  $n$update payments set server_unclear = server_unclear or (server_action = 'refund_deposit' and server_asked_at is not null and (server_attempted_at is null or server_attempted_at < server_asked_at)),
    server_asked_at = now() where$n$);
-- the processor reports the refund failed (also before the runner recorded it): held again
select pg_temp.patch_fn('public.server_airwallex_refund_event(jsonb)', $o$      update payments set status = 'failed' where id = rp.id;$o$,
  $n$      update payments set status = 'failed' where id = rp.id;
      perform app.deposit_refund_put_back(rp.id, true);$n$);

-- the run stays inside the database's time limit (live, Dec 26 18:00Z: "canceling statement due to statement timeout", so
-- nothing was ever written): each call checks for a few seconds, remembers where it got to, and says there is more
alter table public.money_auto add column plan_cursor text, add column plan_budget_ms integer not null default 3000;
select pg_temp.patch_fn('public.server_money_auto_plan_pre7849()', $o$  v_why text;
begin$o$, $n$  v_why text;
  v_from timestamptz := clock_timestamp();
  v_last text;
  v_more boolean := false;
begin$n$);
select pg_temp.patch_fn('public.server_money_auto_plan_pre7849()', $o$  -- at most 100 a run, so the job stays inside its time limit; the order changes each quarter hour, so all get their turn
  for c in select * from app.money_auto_candidates() x
            order by hashtext(x.item_id::text || (floor(extract(epoch from now()) / 900))::text) limit 100 loop
    begin$o$, $n$  for c in select * from app.money_auto_candidates() x
            where x.item_id::text > coalesce(m.plan_cursor, '') order by x.item_id::text loop
    -- at least one a call
    if v_last is not null and clock_timestamp() - v_from >= make_interval(secs => m.plan_budget_ms / 1000.0) then
      v_more := true;
      exit;
    end if;
    v_last := c.item_id::text;
    begin$n$);
select pg_temp.patch_fn('public.server_money_auto_plan_pre7849()', $o$  return jsonb_build_object('mode', m.mode, 'items', v_pass);$o$,
  $n$  update money_auto set plan_cursor = case when v_more then v_last end where id;
  return jsonb_build_object('mode', m.mode, 'items', v_pass, 'more', v_more);$n$);
