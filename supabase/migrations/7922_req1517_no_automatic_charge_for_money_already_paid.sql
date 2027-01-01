-- REQ-1517 (Dec 31 2026). Staff took a renter's late-return charge before the check-out statement existed, so the payment was tied to no line.
-- A day later the hourly job issued the statement, app.settle_deposit counted the line as unpaid and the saved card was charged again.
-- 1. Money already paid for later charges is used first: by the statement, the deposit and the balance (app.later_money_spare).
-- 2. An automatic card charge asks what is still owed right before it runs (public.server_money_action), under the booking's lock.
-- 3. A charge whose answer was lost stays waiting and is asked again under the same key. It was marked refused, and a pay link followed.
-- 4. A booking paid more than it was billed gets a To do, and its later charges use that money first.

-- p: old and new texts in pairs, all replaced in one go; each old text is there once
create function pg_temp.patch_fn(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer; i integer;
begin
  for i in 1 .. cardinality(p) / 2 loop
    n := (length(d) - length(replace(d, p[2 * i - 1], ''))) / length(p[2 * i - 1]);
    if n <> 1 then raise exception '7922: % is there % times in %', p[2 * i - 1], n, p_fn; end if;
    d := replace(d, p[2 * i - 1], p[2 * i]);
  end loop;
  execute d;
end $$;
-- a layer is found by its text: its name differs between a fresh database and the live one
create function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('app', 'public') and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7922: % functions like % hold %', coalesce(cardinality(v), 0), p_like, p_text; end if;
  return v[1];
end $$;

-- ---------------------------------------------------------------- what was paid for later charges and is not used yet
-- what a line takes from the payment it is tied to: the line less what the deposit paid of it
create function app.line_card_part(p_line uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(0, l.amount_cents + l.hst_cents
         - coalesce((select sum(e.amount_cents) from deposit_events e left join payments px on px.id = e.payment_id
                      where e.line_item_id = l.id and e.kind = 'applied' and (px.id is null or px.status not in ('failed', 'cancelled'))), 0))
    from booking_line_items l where l.id = p_line and l.voided_at is null and l.charged_to_renter
$$;

-- each payment for later charges: what its lines do not use. Insurer money, claim money with no line and an extension's own payment are not it.
-- A refund given or on its way comes off what is free; a goodwill refund of a part does not (the charge was paid). Less than zero only where a
-- line was paid together with an earlier payment's rest, so the sum is what counts. rent: paid as a later charge, so what is over may be rent.
create function app.later_money_free(p_booking uuid) returns table (payment_id uuid, status text, paid_at timestamptz, rent boolean, free_cents bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.id, x.status, x.paid_at, x.rent, case when x.free > 0 then greatest(0, x.free - case when x.back_all >= x.amount_cents then x.back_all else x.back end) else x.free end
    from (select p.id, p.status, p.amount_cents, coalesce(p.processed_at, p.created_at) as paid_at, p.purpose = 'post_rental' as rent,
                 p.amount_cents - coalesce((select sum(app.line_card_part(l.id)) from booking_line_items l where l.payment_id = p.id and l.stage <> 'booking'), 0) as free,
                 coalesce((select sum(f.amount_cents) from refunds f where f.payment_id = p.id and f.status in ('pending_approval', 'approved', 'processing', 'paid')), 0) as back_all,
                 coalesce((select sum(f.amount_cents) from refunds f where f.payment_id = p.id and f.status in ('pending_approval', 'approved', 'processing', 'paid') and f.reason <> 'goodwill'), 0) as back
            from payments p
           where p.booking_id = p_booking and p.purpose in ('post_rental', 'toll_ticket', 'damage', 'deductible') and p.kind = 'charge' and p.method <> 'insurer'
             -- a charge still on its way counts once its lines are tied to it
             and (p.status = 'succeeded' or (p.status in ('pending', 'authorized', 'requires_action') and exists (select 1 from booking_line_items l where l.payment_id = p.id and l.stage <> 'booking')))
             and not exists (select 1 from claim_ledger_entries e where e.payment_id = p.id and e.line_item_id is null)
             and not exists (select 1 from booking_extensions x where x.payment_id = p.id and x.rental_part_cents is not null)) x
$$;

-- the charges on a statement that nobody paid
create function app.later_lines_open(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(app.line_open_cents(l.id)), 0)::bigint from booking_line_items l
   where l.booking_id = p_booking and l.stage <> 'booking' and l.statement_id is not null and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0
$$;

-- what of the later money the later charges take; the rest of it counts for the rental, as it did
create function app.later_money_taken(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select least(coalesce(sum(f.free_cents) filter (where f.rent and f.free_cents > 0), 0),
               greatest(0, app.later_lines_open(p_booking) - coalesce(sum(f.free_cents) filter (where f.free_cents < 0 or not f.rent), 0)))::bigint
    from app.later_money_free(p_booking) f
$$;

-- what was paid for the rental itself, less its price and the charges on no statement (an extension paid by hand is not money left over):
-- more than nothing when it was paid too much (a refund on its way counts as given)
create function app.rental_paid_over(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.over - least(greatest(x.over, 0), x.goodwill) from (
    select app.booking_rental_paid_cents(b.id) + app.later_money_taken(b.id)
           - coalesce((select sum(f.free_cents) from app.later_money_free(b.id) f where f.rent and f.free_cents > 0), 0)
           - coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents, 0)
           - coalesce((select sum(app.line_open_cents(l.id)) from booking_line_items l where l.booking_id = b.id and l.stage <> 'booking' and l.statement_id is null
                         and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0), 0)
           - coalesce((select sum(f.amount_cents) from refunds f join payments p on p.id = f.payment_id where f.booking_id = b.id and p.purpose <> 'deposit' and f.status in ('pending_approval', 'approved', 'processing')), 0) as over,
           coalesce((select sum(f.amount_cents) from refunds f join payments p on p.id = f.payment_id where f.booking_id = b.id and p.purpose in ('booking_total', 'extension', 'other') and f.status = 'paid' and f.reason = 'goodwill'), 0) as goodwill
      from bookings b where b.id = p_booking) x
$$;

-- the money already in that a later charge uses first: what was paid for later charges and, after the trip, what the rental was paid too much.
-- p_without: a charge that is only waiting, left out
create function app.later_money_spare(p_booking uuid, p_without uuid default null) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(0, coalesce((select sum(f.free_cents) from app.later_money_free(p_booking) f where f.payment_id is distinct from p_without), 0)
           + case when b.status::text in ('returned', 'closed') and b.booking_type::text <> 'owner' then greatest(0, app.rental_paid_over(b.id)) else 0 end)::bigint
    from bookings b where b.id = p_booking
$$;

-- what the issued lines still ask of the deposit and the card: the lines with no payment, less the deposit's part and the money already paid
create function app.booking_statement_due(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(0, coalesce(sum(greatest(0, l.amount_cents + l.hst_cents
           - coalesce((select sum(e.amount_cents) from deposit_events e where e.line_item_id = l.id and e.kind = 'applied'), 0))), 0)
         - app.later_money_spare(p_booking))::bigint
    from booking_line_items l
   where l.booking_id = p_booking and l.statement_id is not null and l.payment_id is null and l.voided_at is null and l.charged_to_renter
$$;

-- charges paid by money that has no one payment for them (the rental was paid too much, or two payments together): nothing is owed, so their
-- statement says paid and the claim has its entry
create function app.later_lines_closed(p_booking uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.later_lines_open(p_booking) = 0 or app.booking_balance_open(p_booking) > 0
     or exists (select 1 from payments p where p.booking_id = p_booking and p.purpose = 'post_rental' and p.kind = 'charge' and p.status in ('pending', 'authorized', 'requires_action')) then return; end if;
  insert into claim_ledger_entries (claim_id, entry_date, kind, amount_cents, description, line_item_id)
  select c.id, app.local_date(p_now), case when l.charge_type = 'deductible' then 'renter_deductible' else 'renter_at_cost' end, l.amount_cents, 'Paid by the renter, from money already in', l.id
    from booking_line_items l join claims c on c.incident_id = l.incident_id
   where l.booking_id = p_booking and l.statement_id is not null and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0 and l.charge_type in ('deductible', 'damage_at_cost', 'loss_of_use')
     and app.line_open_cents(l.id) > 0 and not exists (select 1 from claim_ledger_entries e where e.line_item_id = l.id);
  update booking_statements s set paid_at = p_now where s.booking_id = p_booking and s.paid_at is null
     and exists (select 1 from booking_line_items l where l.statement_id = s.id and l.voided_at is null and l.charged_to_renter and app.line_open_cents(l.id) > 0);
end $$;

-- a succeeded payment that now has lines: the claim's ledger and the statement say paid (this was inside post_rental_payment_result)
create function app.later_payment_applied(p_payment uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  insert into claim_ledger_entries (claim_id, entry_date, kind, amount_cents, description, payment_id, line_item_id)
  select c.id, app.local_date(p_now), case when l.charge_type = 'deductible' then 'renter_deductible' else 'renter_at_cost' end, l.amount_cents, 'Paid by the renter', p_payment, l.id
    from booking_line_items l join claims c on c.incident_id = l.incident_id
   where l.payment_id = p_payment and l.voided_at is null and l.amount_cents > 0 and l.charge_type in ('deductible', 'damage_at_cost', 'loss_of_use')
     and not exists (select 1 from claim_ledger_entries e where e.line_item_id = l.id);
  update booking_statements s set paid_at = p_now
   where s.booking_id = (select booking_id from payments where id = p_payment) and s.paid_at is null
     and exists (select 1 from booking_line_items l where l.statement_id = s.id and l.payment_id = p_payment)
     and not exists (select 1 from booking_line_items l left join payments q on q.id = l.payment_id
                      where l.statement_id = s.id and l.voided_at is null and (q.id is null or q.status <> 'succeeded'));
  perform app.later_lines_closed((select booking_id from payments where id = p_payment), p_now);
end $$;

-- the issued lines are tied to the later payments already in, the oldest payment first. A line is tied only when one payment pays all of it.
create function app.use_later_money(p_booking uuid, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare f record; l record; v_left bigint; v_open bigint; v_here integer; v_n integer := 0;
begin
  for f in select * from app.later_money_free(p_booking) x where x.free_cents > 0 and x.status = 'succeeded' order by x.paid_at, x.payment_id loop
    v_left := least(f.free_cents, app.later_money_spare(p_booking)); v_here := 0;
    for l in select li.id from booking_line_items li left join payments p on p.id = li.payment_id join fee_types ft on ft.code = li.charge_type
              where li.booking_id = p_booking and li.stage <> 'booking' and li.statement_id is not null and li.voided_at is null and li.charged_to_renter
                and li.amount_cents > 0 and (li.payment_id is null or p.status in ('failed', 'cancelled'))
              order by li.created_at, ft.sort_order, li.id loop
      v_open := app.line_open_cents(l.id);
      continue when v_open <= 0 or v_open > v_left;
      update booking_line_items set payment_id = f.payment_id where id = l.id;
      v_left := v_left - v_open; v_here := v_here + 1;
    end loop;
    if v_here > 0 then perform app.later_payment_applied(f.payment_id, p_now); end if;
    v_n := v_n + v_here;
  end loop;
  perform app.later_lines_closed(p_booking, p_now);
  return v_n;
end $$;

create or replace function app.booking_balance_open(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (case when o.cents <= 0 then 0 else greatest(0, o.cents - app.later_money_spare(p_booking)) end)::bigint from (select app.later_lines_open(p_booking) as cents offset 0) o
$$;

-- the rental's own money leaves out what the later charges take (one rule for both, so no money counts twice). A goodwill refund of a part was
-- paid money too, as it is for every other payment; a later payment given back whole is not.
select pg_temp.patch_fn(f, substr(d, i, j - i), E'           + app.later_money_taken(p_booking)   -- 7922\n',
    $o$ and later = 0 and not (post and not tied)), 0)$o$, $n$ and later = 0 and not (post and all_cents >= amount_cents)), 0)$n$)
  from (select f, d, position('           + least(coalesce((select sum(net) from pay where post and not apart' in d) as i, position('           -- a refund larger than the payment it names' in d) as j
          from (select f, pg_get_functiondef(f) as d from pg_temp.layer('booking_rental_paid_cents%', 'what the renter paid toward the booking itself') f) x) y;

select pg_temp.patch_fn(pg_temp.layer('settle_deposit%', 'what is owed: issued lines with no payment yet, less what the Deposit already covered'), $o$  v_open bigint;
$o$, $n$  v_open bigint;
  v_spare bigint;
  v_paid bigint;
$n$);
do $$
declare
  v_settle regprocedure := pg_temp.layer('settle_deposit%', 'what is owed: issued lines with no payment yet, less what the Deposit already covered');
  v_due constant text := $t$select coalesce(sum(x.open_cents), 0) into v_due from ($t$;
  d text; i integer; j integer; f regprocedure; n integer := 0;
begin
  -- the three places that worked out what is due the same way ask one function
  foreach f in array array[v_settle, pg_temp.layer('deposit_guard_facts%', v_due), pg_temp.layer('deposit_preview%', v_due)] loop
    d := pg_get_functiondef(f); i := position(v_due in d); j := position('where x.open_cents > 0;' in substr(d, i));
    if i = 0 or j = 0 then raise exception '7922: the amount due is not where it was in %', f; end if;
    execute left(d, i - 1) || case when f = v_settle then 'perform app.use_later_money(p_booking, p_now);   -- 7922: paid before the statement went out' || chr(10) || '  v_spare := app.later_money_spare(p_booking);' || chr(10) || '  ' else '' end
      || 'v_due := app.booking_statement_due(p_booking);' || substr(d, i + j - 1 + length('where x.open_cents > 0;'));
    n := n + 1;
  end loop;
end $$;
select pg_temp.patch_fn(pg_temp.layer('settle_deposit%', 'v_spare := app.later_money_spare'), $o$    if v_open > 0 and v_card_pay is not null then
      update booking_statements set charged_to_card_cents = charged_to_card_cents + v_open where id = li.statement_id;
    end if;
    update booking_line_items set payment_id = case when v_open > 0 then v_card_pay else v_dep_pay end where id = li.id;$o$,
  $n$    v_paid := least(v_open, v_spare);   -- 7922: paid before, never charged again. Such a line stays open beside that money
    v_spare := v_spare - v_paid;
    if v_open > v_paid and v_card_pay is not null then
      update booking_statements set charged_to_card_cents = charged_to_card_cents + v_open - v_paid where id = li.statement_id;
    end if;
    update booking_line_items set payment_id = case when v_open > v_paid then v_card_pay when v_open = 0 then v_dep_pay end where id = li.id;$n$);

-- charges already paid leave the deposit as it is: a card hold is not captured for nothing
select pg_temp.patch_fn(pg_temp.layer('settle_deposit%', 'a toll, ticket or damage charged after the return: the deposit pays it'), $o$  if v_apply_only then
$o$, $n$  if v_apply_only and v_remaining > 0 and (f ->> 'due_cents')::bigint = 0 then   -- 7922
    if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin settles a Deposit' using errcode = '42501'; end if;
    perform 1 from bookings where id = p_booking for update;
    perform app.use_later_money(p_booking, p_now);
    perform app.compute_booking_split(p_booking);
    return jsonb_build_object('booking_id', p_booking, 'deposit_id', d.id, 'status', 'settled', 'charges_due_cents', 0, 'deposit_available_cents', f -> 'available_cents', 'applied_cents', 0,
      'held_back_cents', d.held_back_cents, 'released_cents', 0, 'charged_to_card_cents', 0, 'release_due_on', d.release_due_on, 'booking_closed', false, 'server_actions', '[]'::jsonb,
      'blockers', coalesce(f -> 'blockers', '[]'::jsonb), 'apply_only', true, 'balance_open_cents', app.booking_balance_open(p_booking));
  end if;
  if v_apply_only then
$n$);

-- the staff's "later" part and the trip's check-in charges: money already in is not asked for again
select pg_temp.patch_fn(pg_temp.layer('booking_part_open%', $t$if p_covers = 'later' then$t$), $o$    return greatest(v_due - coalesce($o$, $n$    return least(app.booking_statement_due(p_booking), greatest(v_due - coalesce($n$,
  $o$where l2.payment_id = m.payment_id)), 0), 0);$o$, $n$where l2.payment_id = m.payment_id)), 0), 0));   -- 7922$n$);
select pg_temp.patch_fn(pg_temp.layer('ended_trip_money%', $t$'owed_cents'$t$), $o$    'owed_cents', coalesce(($o$, $n$    'owed_cents', greatest(0, coalesce(($n$,
  $o$and l.charged_to_renter and l.stage = 'check_in'), 0),$o$, $n$and l.charged_to_renter and l.stage = 'check_in'), 0) - app.later_money_spare(b.id)),$n$);

select pg_temp.patch_fn(f, substr(d, i, j - i), E'  perform app.later_payment_applied(p_payment, p_now);   -- 7922\n')
  from (select f, d, position('  -- claim money received from the renter goes on the claim' in d) as i, position('  if p.booking_id is not null then' in d) as j
          from (select f, pg_get_functiondef(f) as d from pg_temp.layer('post_rental_payment_result%', 'claim money received from the renter goes') f) x) y;

-- a refund of one of two payments for the same charge: the charge moves to the payment that stays, so nothing looks unpaid or paid twice
create function app.refund_moves_lines() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p payments; l record; v_to uuid; v_over bigint;
begin
  if tg_op = 'UPDATE' and old.status = new.status then return null; end if;
  -- a refund that is not going out after all: the money covers the charges again
  if new.status not in ('pending_approval', 'approved', 'processing', 'paid') then
    if tg_op = 'UPDATE' then perform app.later_lines_closed(new.booking_id, now()); end if;
    return null;
  end if;
  -- money that paid charges is going back: their statement is open again
  if app.booking_balance_open(new.booking_id) > 0 then
    update booking_statements s set paid_at = null where s.booking_id = new.booking_id and s.paid_at is not null
       and exists (select 1 from booking_line_items o where o.statement_id = s.id and o.payment_id is null and o.voided_at is null and o.charged_to_renter and app.line_open_cents(o.id) > 0);
  end if;
  -- the claim's ledger only grows: when that money has really gone back, a person takes it into account before the claim is settled
  if new.status = 'paid' and app.booking_balance_open(new.booking_id) > 0 then
    for l in select c.id, c.claim_number, e.amount_cents, b.booking_number, b.renter_id from claim_ledger_entries e join claims c on c.id = e.claim_id join booking_line_items o on o.id = e.line_item_id join bookings b on b.id = o.booking_id
              where o.booking_id = new.booking_id and o.payment_id is null and o.voided_at is null and e.description = 'Paid by the renter, from money already in' loop
      perform app.raise_task(p_type => 'deposit_money_review', p_title => format('Claim %s counts %s that went back to the renter of %s', l.claim_number, app.fmt_money(l.amount_cents), l.booking_number),
        p_detail => 'The charge was covered by money already on the booking, and that money was refunded. The renter owes the charge again. Take it into account before the claim is settled.',
        p_booking => new.booking_id, p_renter => l.renter_id, p_related_table => 'claims', p_related_id => l.id, p_dedupe => 'deposit_money_review:claim:' || l.id || ':' || new.id);
    end loop;
  end if;
  select * into p from payments where id = new.payment_id and purpose = 'post_rental' and kind = 'charge' and status = 'succeeded';
  if p.id is null then return null; end if;
  select coalesce(sum(app.line_card_part(x.id)), 0) + coalesce((select sum(f.amount_cents) from refunds f where f.payment_id = p.id and f.status in ('pending_approval', 'approved', 'processing', 'paid')), 0) - p.amount_cents
    into v_over from booking_line_items x where x.payment_id = p.id;
  for l in select x.id, app.line_card_part(x.id) as cents from booking_line_items x where x.payment_id = p.id and x.stage <> 'booking' and x.voided_at is null order by x.created_at, x.id loop
    exit when v_over <= 0;
    select f.payment_id into v_to from app.later_money_free(p.booking_id) f where f.payment_id <> p.id and f.status = 'succeeded' and f.free_cents >= l.cents order by f.paid_at, f.payment_id limit 1;
    continue when v_to is null or l.cents <= 0;
    update booking_line_items set payment_id = v_to where id = l.id;
    v_over := v_over - l.cents;
  end loop;
  return null;
end $$;
create trigger refunds_moves_lines after insert or update of status on refunds for each row execute function app.refund_moves_lines();

-- ---------------------------------------------------------------- a booking paid more than it was billed
-- everything the renter paid, less the booking's price, the later charges (on a statement or not yet) and the refunds given or on their way
create function app.booking_over_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.booking_type::text = 'owner' or b.status::text not in ('confirmed', 'on_rent', 'returned', 'closed') then 0 else greatest(0,
           app.rental_paid_over(b.id) + coalesce((select sum(f.free_cents) from app.later_money_free(b.id) f), 0) - app.later_lines_open(b.id)) end::bigint
    from bookings b where b.id = p_booking
$$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note)
values ('booking_overpaid', 'finance', 'A booking is paid more than it was billed', 'high', 'business_days', 1,
        'REQ-1517: the payments come to more than the bill. Later charges use that money first. Closes by itself once the two agree.',
        'person', 'Money: a person decides if it is given back or billed. It closes by itself when the payments and the bill agree');

create function app.overpaid_todo(p_booking uuid, p_over bigint) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_key text := 'booking_overpaid:' || p_booking || ':' || p_over;
begin
  select * into b from bookings where id = p_booking;
  update tasks set status = 'done', completed_at = now(), completion_note = 'The amount changed: see the newer To do'
   where booking_id = p_booking and task_type = 'booking_overpaid' and status in ('open', 'in_progress', 'waiting') and dedupe_key <> v_key;
  -- one To do for one amount: a person who closed it is not asked again
  if exists (select 1 from tasks where dedupe_key = v_key and status <> 'cancelled') then return; end if;
  perform app.raise_task(p_type => 'booking_overpaid', p_title => format('Booking %s: paid %s more than it was billed', b.booking_number, app.fmt_money(p_over)),
    p_detail => 'Open Money on the booking and compare the payments with the charges. Charged twice: prepare the refund (an Admin approves it). A charge nobody added: add it. A later charge uses this money first, so the card is not charged for it. No message went to the renter.',
    p_booking => b.id, p_renter => b.renter_id, p_dedupe => v_key);
end $$;

-- a card charge with no answer for more than a day holds the automatic ones: a person is told, and again a week later while it stays so
create function app.charge_no_answer_todo(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record;
begin
  for r in select p.id, p.created_at, p.amount_cents, b.booking_number, b.renter_id from payments p join bookings b on b.id = p.booking_id
            where p.booking_id = p_booking and p.purpose = 'post_rental' and p.kind = 'charge' and p.status in ('pending', 'requires_action') and p.created_at < now() - interval '1 day'
              and not exists (select 1 from tasks t where t.related_id = p.id and t.task_type = 'deposit_money_review' and t.status in ('open', 'in_progress', 'waiting'))
              and not exists (select 1 from tasks t where t.dedupe_key = 'deposit_money_review:payment:' || p.id || ':' || floor(extract(epoch from now() - p.created_at) / 604800)) loop
    perform app.raise_task(p_type => 'deposit_money_review', p_title => format('Booking %s: a card charge of %s has had no answer for more than a day', r.booking_number, app.fmt_money(r.amount_cents)),
      p_detail => 'Look in Airwallex if it went through, and record the result on the booking (Money). Nothing else is charged by itself until then.',
      p_booking => p_booking, p_renter => r.renter_id, p_related_table => 'payments', p_related_id => r.id,
      p_dedupe => 'deposit_money_review:payment:' || r.id || ':' || floor(extract(epoch from now() - r.created_at) / 604800));
  end loop;
end $$;

-- hourly, with the charge job: the last 45 days of payments, each at least an hour old (an extension or a fee may still be on its way in)
create function app.overpaid_watch(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select b.id, app.booking_over_cents(b.id) as over from bookings b
            where not b.is_test and not coalesce(b.is_placeholder, false) and b.booking_type::text <> 'owner' and b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')
              and exists (select 1 from payments p where p.booking_id = b.id and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit' and p.created_at > p_now - interval '45 days')
              and not exists (select 1 from payments p where p.booking_id = b.id and p.status = 'succeeded' and p.created_at > p_now - interval '1 hour') loop
    if r.over >= 100 then perform app.overpaid_todo(r.id, r.over); n := n + 1; end if;
  end loop;
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'The payments and the bill agree.'
   where t.task_type = 'booking_overpaid' and t.status in ('open', 'in_progress', 'waiting') and app.booking_over_cents(t.booking_id) < 100;
  -- the charges without an answer that hold money back, and the To dos of those that have one now
  for r in select distinct p.booking_id as id from payments p join bookings b on b.id = p.booking_id
            where not b.is_test and p.purpose = 'post_rental' and p.kind = 'charge' and p.status in ('pending', 'requires_action') and p.created_at < now() - interval '1 day' loop
    if app.later_lines_open(r.id) > 0 or exists (select 1 from payments p where p.booking_id = r.id and p.status = 'pending' and p.server_action is not null) then
      perform app.charge_no_answer_todo(r.id);
    end if;
  end loop;
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'The charge has an answer now.'
    from payments p where p.id = t.related_id and t.related_table = 'payments' and t.task_type in ('deposit_money_review', 'deposit_money_stuck') and t.status in ('open', 'in_progress', 'waiting')
     and p.purpose = 'post_rental' and p.status not in ('pending', 'requires_action');
  return n;
end $$;
select pg_temp.patch_fn(pg_temp.layer('job_recover_charges%', 'perform app.ticket_watch(p_now)'), $o$    begin perform app.ticket_watch(p_now);$o$,
  $n$    begin perform app.overpaid_watch(p_now); exception when others then raise warning 'overpaid watch: %', sqlerrm; end;   -- 7922
    begin perform app.ticket_watch(p_now);$n$);

-- ---------------------------------------------------------------- right before an automatic charge
-- what may be charged now for this waiting payment: go (still owed), wait (a person or the renter is paying at this moment) or stop
create function app.auto_charge_check(p_payment uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare p payments; v_owed bigint;
begin
  select * into p from payments where id = p_payment;
  if p.server_action = 'deposit_charge' then
    return jsonb_build_object('next', case when exists (select 1 from deposits d where d.booking_id = p.booking_id and d.status not in ('pending', 'failed'))
      or exists (select 1 from bookings b where b.id = p.booking_id and b.deposit_waived_at is not null) then 'stop' else 'go' end);
  end if;
  -- a person's own charge with no answer yet may still take the money, however long ago it was
  if exists (select 1 from payments x where x.booking_id = p.booking_id and x.id <> p.id and x.purpose = 'post_rental' and x.kind = 'charge' and x.status in ('pending', 'requires_action') and x.server_action is null)
     or exists (select 1 from payment_requests q where q.booking_id = p.booking_id and q.kind = 'charge' and q.covers = 'later' and q.status = 'open' and q.capturing_at > now() - interval '10 minutes') then
    return jsonb_build_object('next', 'wait');
  end if;
  -- the lines open now, and the ones tied to this payment as if it were not there, less the money already in
  v_owed := greatest(0, coalesce((select sum(case when l.payment_id = p.id then app.line_card_part(l.id) else app.line_open_cents(l.id) end) from booking_line_items l
                                   where l.booking_id = p.booking_id and l.stage <> 'booking' and l.statement_id is not null and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0), 0)
                     - app.later_money_spare(p.booking_id, p.id));
  return jsonb_build_object('next', case when v_owed < p.amount_cents then 'stop' else 'go' end, 'owed_cents', v_owed);
end $$;

-- a charge that is not needed: ended, and its lines go to the money that paid them. What is then still open is followed up with the right amount.
create function app.auto_charge_drop(p_payment uuid, p_check jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p payments; b bookings; l record;
begin
  select * into p from payments where id = p_payment;
  select * into b from bookings where id = p.booking_id;
  update payments set status = 'cancelled', processed_at = now(), server_last_error = case when (p_check ->> 'old')::boolean then 'Not charged: too old' else 'Not charged: already paid' end where id = p.id and status = 'pending';
  if not found then return; end if;
  for l in select id, statement_id from booking_line_items where payment_id = p.id loop
    update booking_statements set charged_to_card_cents = greatest(0, charged_to_card_cents - app.line_card_part(l.id)) where id = l.statement_id;
    update booking_line_items set payment_id = null where id = l.id;
  end loop;
  perform app.use_later_money(p.booking_id);
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    format('The automatic charge of %s to the saved card was not made: %s', app.fmt_money(p.amount_cents), case when p.server_action = 'deposit_charge' then 'the deposit is already taken or waived' when (p_check ->> 'old')::boolean then 'the bank has no such charge. What is still owed is collected as a new charge' else 'the renter already paid' end),
    null, 'system', jsonb_build_object('payment_id', p.id) || p_check);
end $$;

do $$
declare
  a regprocedure := pg_temp.layer('server_money_action%', 'older than the automatic limit: never run by itself');
  f regprocedure := pg_temp.layer('server_money_action_finish%', 'a balance charge pays the open lines, oldest first');
  b regprocedure := pg_temp.layer('server_balance_next%', 'a balance older than the automatic limit when first seen');
begin
  perform pg_temp.patch_fn(a, $o$  v_skip boolean := false;
begin$o$, $n$  v_skip boolean := false;
  v_check jsonb;
  v_lookup boolean := false;
  v_asked boolean := false;
  v_old boolean := false;
begin
  perform 1 from bookings where id = (select booking_id from payments where id = p_payment) for update;   -- 7922: the booking first, then the payment$n$);
  -- a charge asked for with no answer is looked up until it has one, however old; past the limit it is never charged, only looked up
  perform pg_temp.patch_fn(a, $o$deposit_auto_max_age_days) then return null; end if;$o$, $n$deposit_auto_max_age_days) then
    if p.status <> 'pending' or p.server_action not in ('charge_card', 'balance_charge') or p.server_asked_at is null then return null; end if;
    v_old := true;   -- 7922
  end if;$n$);
  perform pg_temp.patch_fn(a, $o$  select * into b from bookings where id = p.booking_id;$o$, $n$  -- 7922: an automatic charge checks what is still owed right before it runs. Asked before with no answer: the processor is asked first
  -- whether that one went through (lookup_only), and only then is it ended.
  if p.status = 'pending' and p.server_action in ('charge_card', 'balance_charge', 'deposit_charge') then
    v_check := app.auto_charge_check(p.id);
    if v_check ->> 'next' = 'wait' then
      return jsonb_build_object('payment_id', p.id, 'action', p.server_action, 'status', 'waiting', 'amount_cents', p.amount_cents, 'booking_id', p.booking_id);
    end if;
    if v_check ->> 'next' = 'stop' then
      v_lookup := p.server_asked_at is not null;
      if not v_lookup then perform app.auto_charge_drop(p.id, v_check); end if;
    else
      v_asked := p.server_asked_at is not null;
      update payments set server_asked_at = now() where id = p.id;
    end if;
    select * into p from payments where id = p.id;
  end if;
  select * into b from bookings where id = p.booking_id;$n$);
  perform pg_temp.patch_fn(a, $o$'skip_processor', v_skip,$o$, $n$'skip_processor', v_skip,
    -- asked before, and the card is gone since: that ask may have taken the money
    'lookup_only', v_lookup or v_old or (v_asked and v_card ->> 'method_id' is null),$n$);

  perform pg_temp.patch_fn(f, $o$  select * into x from payments where id = p_payment for update;$o$, $n$  perform 1 from bookings where id = (select booking_id from payments where id = p_payment) for update;   -- 7922: the same order as the ask
  select * into x from payments where id = p_payment for update;$n$);
  perform pg_temp.patch_fn(f, $o$  if x.status <> 'pending' then return$o$, $n$  -- 7922: a charge ended here that went through after all is recorded: money is never left out of the books
  if x.status <> 'pending' and not (v_ok and x.status = 'cancelled' and x.server_action in ('charge_card', 'balance_charge')) then return$n$);
  perform pg_temp.patch_fn(f, $o$  -- refused
$o$, $n$  if x.server_action in ('charge_card', 'balance_charge', 'deposit_charge') then   -- 7922
    if coalesce((p ->> 'not_made')::boolean, false) then
      v_next := app.auto_charge_check(x.id);
      if x.server_action <> 'deposit_charge' and x.created_at < now() - make_interval(days => (app.settings()).deposit_auto_max_age_days) then v_next := v_next || '{"next": "stop", "old": true}'; end if;
      -- owed again: nothing was taken, so the next run starts as if it was never asked
      if v_next ->> 'next' = 'stop' then perform app.auto_charge_drop(x.id, v_next); else update payments set server_asked_at = null where id = x.id; end if;
      return jsonb_build_object('ok', true, 'payment_id', x.id);
    end if;
    if coalesce((p ->> 'unclear')::boolean, false) then
      -- no answer is not a refusal: it waits, and the same key asks again: every 5 minutes, and every 6 hours after 5 times. A person is told.
      if x.server_attempts + 1 >= 5 then
        perform app.raise_task(p_type => 'deposit_money_stuck', p_title => format('Booking %s: the card charge of %s has no clear answer', b.booking_number, app.fmt_money(x.amount_cents)),
          p_detail => coalesce('The last answer: ' || v_err || '. ', '') || 'The site asks again every 6 hours about this same charge and starts no other one. Look in Airwallex if it went through. Do not charge the card again or send a pay link while this is open: take the money another way and record it, and the site ends this charge.',
          p_booking => b.id, p_renter => b.renter_id, p_related_table => 'payments', p_related_id => x.id, p_dedupe => 'deposit_money_stuck:' || x.id);
      end if;
      return jsonb_build_object('ok', false, 'payment_id', x.id);
    end if;
  end if;

  -- refused
$n$);

  -- the follow-up of a balance starts nothing beside a charge with no answer, a person's or its own, however old (a second one followed after 14 days)
  perform pg_temp.patch_fn(b, $o$p.status = 'pending' and p.server_action is not null
              and p.created_at >= now() - make_interval(days => s.deposit_auto_max_age_days)) then$o$, $n$p.status in ('pending', 'requires_action')
              and ((p.purpose = 'post_rental' and p.kind = 'charge') or (p.status = 'pending' and p.server_action is not null
                   and p.created_at >= now() - make_interval(days => s.deposit_auto_max_age_days)))) then   -- 7922
    perform app.charge_no_answer_todo(b.id);$n$);
  perform pg_temp.patch_fn(pg_temp.layer('server_deposit_guard_sweep%', 'a money step left pending longer than the automatic limit'), $o$and p.server_attempts < 5
$o$, $n$and (p.server_attempts < 5 or (p.server_action in ('charge_card', 'balance_charge', 'deposit_charge') and p.server_attempted_at < now() - interval '6 hours'))   -- 7922
$n$,
    $o$                             and p.created_at >= now() - make_interval(days => s.deposit_auto_max_age_days)
                             and coalesce(p.server_attempted_at$o$, $n$                             and (p.created_at >= now() - make_interval(days => s.deposit_auto_max_age_days) or (p.server_action in ('charge_card', 'balance_charge') and p.server_asked_at is not null))
                             and coalesce(p.server_attempted_at$n$);
end $$;

-- a pay link staff sent before the statement: once the same charge is billed and paid another way, or is being charged, the link takes nothing
create function app.payreq_paid_since(q payment_requests) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select q.kind = 'charge' and q.covers = 'later' and q.status = 'open' and not app.payreq_later_checked(q) and (
    exists (select 1 from payments p where p.booking_id = q.booking_id and p.purpose = 'post_rental' and p.status = 'pending' and p.server_action is not null)
    or (app.booking_balance_open(q.booking_id) < q.amount_cents
        and q.amount_cents <= (select coalesce(sum(l.amount_cents + l.hst_cents), 0) from booking_line_items l join booking_statements s on s.id = l.statement_id
                                where l.booking_id = q.booking_id and s.issued_at > q.created_at and l.voided_at is null and l.charged_to_renter and l.amount_cents > 0)))
$$;
select pg_temp.patch_fn(pg_temp.layer('server_payreq_still_owed%', 'This car is no longer held for this link'), $o$  v := $o$, $n$  if q.id is not null and app.payreq_paid_since(q) then   -- 7922
    return jsonb_build_object('ok', false, 'owed_cents', app.booking_balance_open(q.booking_id), 'message', 'This charge is already paid or is being charged to your card on file: nothing was charged now. Your booking page shows what is owed.');
  end if;
  v := $n$);
select pg_temp.patch_fn(pg_temp.layer('server_payreq_still_owed%', 'This car is no longer held for this link'), $o$  if b.status = 'pending_payment' and coalesce((v ->> 'ok')::boolean, false) then$o$,
  $n$  if (b.status = 'pending_payment' or (q.kind = 'charge' and q.covers = 'later' and q.status = 'open')) and coalesce((v ->> 'ok')::boolean, false) then   -- 7922: an automatic charge waits for it$n$);

-- server only
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('line_card_part', 'later_lines_open', 'later_money_taken', 'rental_paid_over', 'later_money_free', 'later_money_spare', 'booking_statement_due', 'later_payment_applied', 'use_later_money', 'refund_moves_lines',
                                                      'booking_over_cents', 'overpaid_todo', 'overpaid_watch', 'auto_charge_check', 'auto_charge_drop', 'payreq_paid_since', 'later_lines_closed', 'charge_no_answer_todo') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
