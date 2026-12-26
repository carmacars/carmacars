-- REQ-1428: a refund is asked for once. On Dec 26 the Finance agent asked for a full refund again, after an Admin had sent
-- it the day before: nothing on the request looked at the refunds already there. The money itself was guarded only by the
-- card processor and by refund_issue_begin once the first refund is paid.
-- p_new: the request just made (its call is undone when this refuses); without it, one about to be prepared as a To do.
-- A refund with a gift card part is two rows (gift_split_of): they count as one.
create function app.refund_ask_check(p_booking uuid, p_amount bigint, p_new uuid default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_deposit boolean;
  v_new bigint := p_amount;
  v_before bigint;
  v_paid bigint;
begin
  if p_booking is null then return; end if;
  perform 1 from bookings where id = p_booking for no key update; -- two asked at the same moment: one after the other
  if p_new is not null then
    select sum(amount_cents) into v_new from refunds where p_new in (id, gift_split_of);
  end if;
  if exists (select 1 from refunds r where r.booking_id = p_booking and p_new is distinct from coalesce(r.gift_split_of, r.id)
               and r.status not in ('rejected', 'failed')
             group by coalesce(r.gift_split_of, r.id) having sum(r.amount_cents) = v_new and bool_or(r.status <> 'paid'))
     or (p_new is null and exists (select 1 from tasks t where t.task_type = 'api_prepared_money' and t.related_table = 'bookings' and t.related_id = p_booking
               and t.status in ('open', 'in_progress', 'waiting') and t.title like '%: refund of ' || app.fmt_money(v_new) || ' on %')) then
    raise exception 'A refund of % on this booking is already asked for and not finished: look at the refunds on its Money tab', app.fmt_money(v_new) using errcode = '23514';
  end if;
  -- a deposit and the rental are two purses: what was paid for one is no room for a second refund of the other
  v_deposit := coalesce((select x.purpose = 'deposit' from refunds r join payments x on x.id = r.payment_id where r.id = p_new), false);
  -- what was given back: the site's refunds, and the ones made in the processor's own dashboard (a payment line only)
  select coalesce(sum(r.amount_cents), 0) into v_before from refunds r left join payments o on o.id = r.payment_id
   where r.booking_id = p_booking and p_new is distinct from coalesce(r.gift_split_of, r.id) and r.status not in ('rejected', 'failed')
     and coalesce(o.purpose = 'deposit', false) = v_deposit;
  v_before := v_before + coalesce((select sum(x.amount_cents) from payments x where x.booking_id = p_booking and x.kind = 'refund' and x.status in ('pending', 'succeeded')
     and (x.purpose = 'deposit') = v_deposit and not exists (select 1 from refunds r where r.refund_payment_id = x.id)), 0);
  if v_before = 0 then return; end if;
  select coalesce(sum(x.amount_cents), 0) into v_paid from payments x
   where x.booking_id = p_booking and x.status = 'succeeded' and x.kind in ('charge', 'capture') and (x.purpose = 'deposit') = v_deposit;
  if v_paid > 0 and v_before + v_new > v_paid then
    raise exception 'This booking already has refunds of %, and % was paid: % is left to refund. Look at the refunds on its Money tab first',
      app.fmt_money(v_before), app.fmt_money(v_paid), app.fmt_money(greatest(v_paid - v_before, 0)) using errcode = '23514';
  end if;
end $$;
revoke all on function app.refund_ask_check(uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function app.refund_ask_check(uuid, bigint, uuid) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7799: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;
-- the payment a refund belongs to when nobody names one: the latest that is not a deposit (it was the latest of all, so a
-- rental's refund could be put on the deposit)
create function app.refund_payment_named(p jsonb) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when nullif(p ->> 'payment', '') is not null then p else coalesce((
    select p || jsonb_build_object('payment', x.id) from payments x join bookings b on b.id = x.booking_id
     where (b.id::text = p ->> 'booking' or b.booking_number = p ->> 'booking') and x.status = 'succeeded' and x.kind in ('charge', 'capture') and x.purpose <> 'deposit'
     order by x.created_at desc limit 1), p) end $$;
revoke all on function app.refund_payment_named(jsonb) from public, anon, authenticated;
grant execute on function app.refund_payment_named(jsonb) to service_role;

-- after the action's own role checks, so nobody else learns the amounts
select pg_temp.patch_fn('app.admin_do_pre0135(uuid,text,jsonb)'::regprocedure, $q$  v_out := app.admin_do_pre0079(p_admin, p_action, p);$q$,
  $q$  v_out := app.admin_do_pre0079(p_admin, p_action, app.refund_payment_named(p));
  perform app.refund_ask_check(r.booking_id, r.amount_cents, r.id) from refunds r where r.id = (v_out ->> 'id')::uuid;$q$);
select pg_temp.patch_fn('app.va_do_pre0169(uuid,text,jsonb)'::regprocedure, $q$  v_out := app.va_do_pre0079(p_user, p_action, p);$q$,
  $q$  v_out := app.va_do_pre0079(p_user, p_action, app.refund_payment_named(p));
  perform app.refund_ask_check(r.booking_id, r.amount_cents, r.id) from refunds r where r.id = (v_out ->> 'id')::uuid;$q$);
-- the agents' and the connector's other way to ask: an Admin To do
select pg_temp.patch_fn('app.api_call_pre1873(text,text,jsonb,text)'::regprocedure, $q$        if v_door ->> 'kind' = 'deposit_release' then perform$q$,
  $q$        if v_door ->> 'kind' = 'refund' then perform app.refund_ask_check(v_b.id, (v_door ->> 'amount_cents')::bigint); end if; -- 7799
        if v_door ->> 'kind' = 'deposit_release' then perform$q$);
