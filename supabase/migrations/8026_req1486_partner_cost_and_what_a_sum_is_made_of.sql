-- 8026 (REQ-1486, REQ-1401, REQ-1404).
-- 1. REQ-1486 ("the finance agent should be able to handle deposits and bank disputes."): the To do "write down what we pay the partner" came back
--    each time, because no tool could write it. set_partner_cost is the booking page's own action, preview then confirm. It pays nobody: it is a
--    company expense that the profit is counted with. Of the agents only Finance may use it, with where the figure comes from, and never over a
--    figure a person wrote.
-- 2. REQ-1401 and REQ-1404 (every renter who owes gets the amount and its breakdown): the pay page behind each link lists what the sum is made
--    of, what was paid and what is open, and the agents read the same lines. Shown only when the lines add up to what is open.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8026: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. what we pay a partner ------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'set_partner_cost' then '{"call":"ops_do","name":"partner_cost_set","target":"booking_partner_cost"}'::jsonb$n$);
-- the preview shows the charge to the renter, the partner's listed rate, and the cost and profit before and after
select pg_temp.patch_fn('app.api_target(text,jsonb)'::regprocedure, $o$  return app.api_target_$o$,
  $n$  if p_target = 'booking_partner_cost' then
    return (select app.booking_partner_money(b.id) || jsonb_build_object('booking_number', b.booking_number) from bookings b where b.booking_number = upper(btrim(p ->> 'booking')) or b.id::text = p ->> 'booking');
  end if;
  return app.api_target_$n$);
select pg_temp.patch_fn('app.partner_cost_set(uuid,jsonb)'::regprocedure,
  $o$where id = nullif(p ->> 'booking', '')::uuid or booking_number = nullif(p ->> 'booking_number', '') limit 1 for update;$o$,
  $n$where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(nullif(p ->> 'booking', ''), p ->> 'booking_number'))) limit 1 for update;$n$);
select pg_temp.patch_fn('app.partner_cost_set(uuid,jsonb)'::regprocedure, $o$  select p2.* into pr from partners p2 join$o$,
  $n$  -- 8026: an agent writes only what a record shows
  if exists (select 1 from agent_roles r where r.user_id = p_by) then
    if not exists (select 1 from agent_roles r where r.user_id = p_by and r.role = 'finance') then raise exception 'Only the Finance agent writes the partner cost' using errcode = '42501'; end if;
    if v_cost = 0 then raise exception 'An agent does not write that a partner car cost nothing. Ask a person' using errcode = '23514'; end if;
    if char_length(coalesce(v_note, '')) < 15 then raise exception 'note: where the figure comes from (the partner''s invoice or message with its date, or who of us said it)' using errcode = '22023'; end if;
    if b.partner_cost_cents is not null and not exists (select 1 from agent_roles r where r.user_id = b.partner_cost_set_by) then
      raise exception 'A person already wrote the partner cost of %: it stays. Ask a person if it is wrong', b.booking_number using errcode = '23514';
    end if;
    -- the same cost may be in the books already, as an expense or a filed invoice of this car that no booking holds
    if exists (select 1 from company_expenses e where e.vehicle_id = b.vehicle_id and e.voided_at is null and not exists (select 1 from bookings o where o.partner_cost_expense_id = e.id)
                 and (e.category = 'partner_rental_cost' or e.amount_cents = v_cost or e.description ~* ('\m' || b.booking_number || '\M'))
                 and (e.description ~* ('\m' || b.booking_number || '\M') or e.expense_on between app.local_date(b.pickup_at) - 31 and app.local_date(b.return_at) + 92)) then
      raise exception 'An expense for this car is in the books already and may be this same cost: writing it again would count it twice. Ask a person which one stays' using errcode = '23514';
    end if;
    if v_cost >= coalesce((app.booking_partner_money(b.id) ->> 'charge_cents')::bigint, 0) then
      raise exception 'That is not less than what the renter pays for %, before HST: check the figure, then ask a person', b.booking_number using errcode = '23514';
    end if;
  end if;
  select p2.* into pr from partners p2 join$n$);

-- 2. what a sum is made of ------------------------------------------------------------------------------------------------------------------
-- p_part: later (charges after the rental) or balance (the rental and its fees). p_ask: the sum that is asked for now, when it is a part of it.
-- Null when it can't be shown truthfully: an insurer pays, more is asked than is open, or the lines do not add up.
create function app.owed_lines(p_booking uuid, p_part text, p_ask bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_rows jsonb; v_sum bigint; v_open bigint; v_dep bigint := 0; v_due bigint;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.bill_to <> 'renter' or b.insurer_id is not null or b.insurer_claim_number is not null then return null; end if;
  -- each line as it was billed; of the charges after the rental those that still have something open
  select coalesce(jsonb_agg(jsonb_build_object('label', left(coalesce(nullif(l.description, ''), f.label, replace(l.charge_type, '_', ' ')), 120), 'cents', l.amount_cents + l.hst_cents) order by l.created_at, l.charge_type, l.id), '[]'::jsonb),
         sum(l.amount_cents + l.hst_cents),
         case when p_part = 'later' then coalesce(sum((select sum(e.amount_cents) from deposit_events e left join payments px on px.id = e.payment_id
                                                        where e.line_item_id = l.id and e.kind = 'applied' and (px.id is null or px.status not in ('failed', 'cancelled')))), 0) else 0 end
    into v_rows, v_sum, v_dep
    from booking_line_items l left join fee_types f on f.code = l.charge_type
   where l.booking_id = b.id and l.voided_at is null and l.charged_to_renter
     and case when p_part = 'later' then l.stage <> 'booking' and l.statement_id is not null and l.amount_cents > 0 and app.line_open_cents(l.id) > 0 else l.stage = 'booking' end;
  if p_part = 'later' then
    v_open := app.booking_balance_open(b.id);
  else
    v_open := app.booking_amount_owed(b.id);
    v_due := coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents);
    if v_due is distinct from v_sum then
      v_rows := jsonb_build_array(jsonb_build_object('label', 'The rental and its fees, with HST', 'cents', v_due)); v_sum := v_due;
    end if;
  end if;
  if v_sum is null or v_open <= 0 or v_open > v_sum - v_dep or p_ask > v_open then return null; end if;
  return v_rows || case when v_dep > 0 then jsonb_build_array(jsonb_build_object('label', 'Paid from your deposit', 'cents', -v_dep)) else '[]'::jsonb end
                || case when v_sum - v_dep > v_open then jsonb_build_array(jsonb_build_object('label', 'Paid already', 'cents', v_open - v_sum + v_dep)) else '[]'::jsonb end
                || jsonb_build_array(jsonb_build_object('label', 'Still open', 'cents', v_open, 'total', true))
                || case when p_ask < v_open then jsonb_build_array(jsonb_build_object('label', 'This payment', 'cents', p_ask, 'total', true)) else '[]'::jsonb end;
end $$;

select pg_temp.patch_fn('public.server_payreq_facts(text)'::regprocedure, $o$'reason', q.reason, 'status',$o$,
  $n$'reason', q.reason, 'lines', case when q.kind = 'charge' and q.status = 'open' and q.covers in ('rental', 'fees', 'balance', 'later')
             then app.owed_lines(b.id, case when q.covers = 'later' then 'later' else 'balance' end, q.amount_cents) end, 'status',$n$);

-- the same lines for the agents, in words
create function app.owed_words(p_booking uuid, p_part text) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select string_agg(concat(x ->> 'label', ' ', app.fmt_money((x ->> 'cents')::bigint)), '; ' order by i) from jsonb_array_elements(app.owed_lines(p_booking, p_part)) with ordinality q(x, i)
$$;
select pg_temp.patch_fn('app.convo_owes(text,timestamptz)'::regprocedure, $o$'one_link_at_most_cents', o.pay_max,$o$,
  $n$'one_link_at_most_cents', o.pay_max,
             'rental_made_of', case when o.rental_cents > 0 then app.owed_words(b.id, 'balance') end, 'later_made_of', case when o.later_cents > 0 then app.owed_words(b.id, 'later') end,$n$);
select pg_temp.patch_fn('app.agent_collect(timestamptz)'::regprocedure, $o$coalesce(' (' || (o ->> 'later_for') || ')', '') || '.', '')), E'\n')$o$,
  $n$coalesce(' (' || (o ->> 'later_for') || ')', '') || '.', '')) || coalesce(E'\n  The rental is made of: ' || (o ->> 'rental_made_of'), '') || coalesce(E'\n  After the rental: ' || (o ->> 'later_made_of'), ''), E'\n')$n$);

do $$ declare f regprocedure; begin
  foreach f in array array['app.owed_lines(uuid,text,bigint)', 'app.owed_words(uuid,text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
