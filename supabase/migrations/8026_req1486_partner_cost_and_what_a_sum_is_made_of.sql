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
    -- the same cost may be in the books already, as an expense or a filed invoice that no booking holds
    perform pg_advisory_xact_lock(8026);
    if exists (select 1 from company_expenses e where e.voided_at is null and app.partner_cost_same(b.id, v_cost, e) and not exists (select 1 from bookings o where o.partner_cost_expense_id = e.id)) then
      raise exception 'An expense for this car is in the books already and may be this same cost: writing it again would count it twice. Ask a person which one stays' using errcode = '23514';
    end if;
    if v_cost >= coalesce((app.booking_partner_money(b.id) ->> 'charge_cents')::bigint, 0) then
      raise exception 'That is not less than what the renter pays for %, before HST: check the figure, then ask a person', b.booking_number using errcode = '23514';
    end if;
  end if;
  select p2.* into pr from partners p2 join$n$);

-- one cost is in the books once: may this expense be what we pay the partner for that booking? It names the booking (a tow or a
-- reward for that booking is another cost: its category says so), or it is of that car (or of no car) around those dates and is a partner cost,
-- names the partner, or is the same sum (with or without HST; of that car only)
create function app.partner_cost_same(p_booking uuid, p_cost bigint, e company_expenses) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select (e.description ~* ('\m' || b.booking_number || '\M') and (e.category in ('partner_rental_cost', 'other') or s.same))
      or ((e.vehicle_id = b.vehicle_id or e.vehicle_id is null) and e.expense_on between app.local_date(b.pickup_at) - 31 and app.local_date(b.return_at) + 92
          and (e.category = 'partner_rental_cost' or position(lower(p.business_name) in lower(e.description)) > 0
               or (e.vehicle_id = b.vehicle_id and s.same)))
    from bookings b join vehicles v on v.id = b.vehicle_id join partners p on p.id = v.partner_id
    cross join lateral (select e.amount_cents in (p_cost, round(p_cost * 1.13)) or e.amount_cents + coalesce(e.hst_cents, 0) in (p_cost, round(p_cost * 1.13)) as same) s
    where b.id = p_booking), false)
$$;
-- the booking whose written partner cost this expense may repeat
create function app.partner_cost_twin(e company_expenses) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.booking_number from bookings b join company_expenses w on w.id = b.partner_cost_expense_id and w.voided_at is null
   where w.id <> e.id and app.partner_cost_same(b.id, b.partner_cost_cents, e) order by b.pickup_at desc limit 1
$$;
-- the other order: the cost is on the booking, then the invoice is filed or the expense is added. An agent is refused. What files itself waits
-- for a person instead (below). A person may still file it: that is a decision.
create function app.company_expense_not_twice() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_twin text;
begin
  if new.voided_at is not null or coalesce(current_setting('app.partner_cost_writing', true), '') = 'on'
     or not exists (select 1 from agent_roles r where r.user_id = coalesce(auth.uid(), new.created_by)) then return new; end if;
  perform pg_advisory_xact_lock(8026);
  v_twin := app.partner_cost_twin(new);
  if v_twin is not null then
    raise exception 'What we pay the partner for % is in the books already, and this may be the same cost. Set the invoice aside with the reason "written on %", or ask a person when it is another cost', v_twin, v_twin using errcode = '23514';
  end if;
  return new;
end $$;
create trigger company_expenses_not_twice before insert or update of vehicle_id, amount_cents, hst_cents, category, description, expense_on, voided_at on company_expenses
  for each row execute function app.company_expense_not_twice();
select pg_temp.patch_fn('app.partner_cost_set(uuid,jsonb)'::regprocedure, $o$    insert into company_expenses (expense_on,$o$, $n$    perform set_config('app.partner_cost_writing', 'on', true);   -- 8026: this is the cost itself
    insert into company_expenses (expense_on,$n$);
select pg_temp.patch_fn('app.partner_cost_set(uuid,jsonb)'::regprocedure, $o$    returning id into v_exp;$o$, $n$    returning id into v_exp;
    perform set_config('app.partner_cost_writing', '', true);$n$);
-- the same question for a vendor invoice that is not in the books yet
create function app.vendor_invoice_twin(p_vehicle uuid, p_amount bigint, p_hst bigint, p_category text, p_on date, p_text text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.partner_cost_twin(jsonb_populate_record(null::company_expenses, jsonb_build_object('id', gen_random_uuid(), 'vehicle_id', p_vehicle, 'amount_cents', p_amount, 'hst_cents', p_hst,
    'category', p_category, 'expense_on', p_on, 'description', p_text)))
$$;
-- an invoice that comes in and would file itself waits in "Vendor invoices to sort" when it may be a cost written already, and the list says why
select pg_temp.patch_fn('app.vendor_invoice_take(uuid,jsonb,boolean)'::regprocedure, $o$  if (m ->> 'sure')::boolean and v_amount is not null and v_cat is not null then$o$,
  $n$  if (m ->> 'sure')::boolean and v_amount is not null and v_cat is not null
     and (ce.id is not null or app.vendor_invoice_twin((m ->> 'vehicle_id')::uuid, v_amount, v_hst, v_cat, v_on, concat_ws(' ', v_vendor, v_num, p ->> 'description', p ->> 'text')) is null) then$n$);
select pg_temp.patch_fn('app.vendor_invoice_take(uuid,jsonb,boolean)'::regprocedure, $o$        when (c ->> 'charge_owner')::boolean then format('Matched$o$,
  $n$        when ce.id is null and app.vendor_invoice_twin((m ->> 'vehicle_id')::uuid, v_amount, v_hst, v_cat, v_on, concat_ws(' ', v_vendor, v_num, p ->> 'description', p ->> 'text')) is not null
          then 'It may be a partner cost that is in the books already: it waits in Vendor invoices to sort for a person.'
        when (c ->> 'charge_owner')::boolean then format('Matched$n$);
select pg_temp.patch_fn('app.vendor_invoice_json(uuid)'::regprocedure, $o$'note', r.note,$o$,
  $n$'note', case when r.status = 'review' then coalesce((select 'May be in the books already, as what we pay the partner for ' || t || ': then set it aside' from app.vendor_invoice_twin(r.vehicle_id, r.amount_cents, r.hst_cents,
      r.category, r.invoice_on, concat_ws(' ', r.vendor, r.invoice_number, r.description, r.hints ->> 'text')) t where t is not null), r.note) else r.note end,$n$);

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
  foreach f in array array['app.owed_lines(uuid,text,bigint)', 'app.owed_words(uuid,text)', 'app.partner_cost_same(uuid,bigint,company_expenses)', 'app.partner_cost_twin(company_expenses)', 'app.vendor_invoice_twin(uuid,bigint,bigint,text,date,text)', 'app.company_expense_not_twice()']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
