-- REQ-1219 (Dec 24 2026): the first live run charged 33 tolls. One booking was billed from its deposit; three got the toll lines
-- and no bill, because their return never got a statement (charge_after_rental then waits for it, and the job's step for return
-- charges leaves tolls out). Nobody was told. Now the job issues that statement: the deposit first, the rest by the pay link.
-- An old return with other charges nobody billed still waits for Finance (its To do exists), never billed by surprise.
-- The email said "Toll_invoice" and "was taken from the pay link": plain words, and the truth when nothing was taken yet.
-- No applied migration is edited. SCHEMA_MARKER 7436.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7436: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- where the money of a statement came from: owed (the pay link), a card, or the deposit alone
create function app.statement_paid_from(p_statement uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.booking_balance_open(s.booking_id) > 0 then 'pay_link'
              when exists (select 1 from booking_line_items li join payments p on p.id = li.payment_id where li.statement_id = s.id and p.purpose <> 'deposit') then 'card_on_file'
              else 'deposit' end
    from booking_statements s where s.id = p_statement
$$;
revoke all on function app.statement_paid_from(uuid) from public, anon, authenticated;
grant execute on function app.statement_paid_from(uuid) to service_role;

-- ================================================================ 1. the job: a charged toll always gets on a statement
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$    -- 4. the return charges (km, fuel, late return, cleaning, keys), a day after the return
$o$,
  $n$    -- 3b (7436). tolls and tickets charged on a return that never got its statement: it is issued now, a day after the return
    for r in select bk.id, bk.booking_number, bk.renter_id, array_agg(distinct li.toll_ticket_id) as ids,
                    case when count(distinct tt.kind) = 1 then min(tt.kind::text) else 'tolls_tickets' end as kind
               from bookings bk join booking_line_items li on li.booking_id = bk.id join toll_tickets tt on tt.id = li.toll_ticket_id
              where bk.status in ('returned', 'closed') and bk.booking_type::text <> 'owner'
                and coalesce(bk.checked_in_at, bk.return_at) < p_now - interval '24 hours'
                and li.statement_id is null and li.voided_at is null and li.charged_to_renter and li.stage = 'after_return' and li.amount_cents > 0
                and li.evidence_status is distinct from 'needs_evidence'
                and not exists (select 1 from booking_statements st where st.booking_id = bk.id and st.kind = 'check_in')
                -- other charges waiting: step 4 bills them all together, or Finance decides on an old return
                and not exists (select 1 from booking_line_items o where o.booking_id = bk.id and o.statement_id is null and o.voided_at is null
                                   and o.charged_to_renter and o.toll_ticket_id is null and o.stage in ('check_in', 'after_return', 'on_decline') and o.amount_cents > 0)
              group by bk.id
    loop
      begin
        v_stmt := app.issue_booking_statement(r.id, null, p_now);
        v_res := app.settle_deposit(r.id, null, '{"mode": "apply_only"}'::jsonb, p_now);
        update toll_tickets set booking_statement_id = v_stmt, notified_at = p_now,
               charged_from = case app.statement_paid_from(v_stmt) when 'deposit' then 'deposit' else 'card_on_file' end
         where id = any (r.ids);
        perform app.emit_event('renter_extra_charge', 'booking_statement', v_stmt,
          jsonb_build_object('booking_id', r.id, 'booking_number', r.booking_number, 'renter_id', r.renter_id, 'charge_kind', r.kind, 'toll_ticket_ids', to_jsonb(r.ids),
                             'total_cents', (select charges_cents + hst_cents from booking_statements where id = v_stmt), 'statement_id', v_stmt,
                             'charged_from', app.statement_paid_from(v_stmt)),
          'renter_extra_charge:' || v_stmt || ':toll');
        update tasks set status = 'done', completed_at = now(), completion_note = 'Charged by itself.'
         where dedupe_key = 'recover_charge_failed:bill:' || r.id and status in ('open', 'in_progress', 'waiting');
      exception when others then
        n_toll_fail := n_toll_fail + 1;
        perform app.raise_task(p_type => 'recover_charge_failed',
            p_title => left(format('Booking %s: a toll or ticket was not billed by itself', r.booking_number), 200),
            p_detail => left('Reason: ' || sqlerrm || '. The charge is on the booking and no statement went out. Fix what the reason names; the job bills it within the hour.', 2000),
            p_booking => r.id, p_renter => r.renter_id, p_dedupe => 'recover_charge_failed:bill:' || r.id);
      end;
    end loop;

    -- the other charge is one step 4 never bills by itself (damage, added by hand, over 90 days): a person bills them together
    for r in select bk.id, bk.booking_number, bk.renter_id
               from bookings bk
              where bk.status in ('returned', 'closed') and bk.booking_type::text <> 'owner'
                and coalesce(bk.checked_in_at, bk.return_at) < p_now - interval '24 hours'
                and exists (select 1 from booking_line_items li where li.booking_id = bk.id and li.toll_ticket_id is not null and li.statement_id is null and li.voided_at is null
                               and li.charged_to_renter and li.stage = 'after_return' and li.amount_cents > 0 and li.evidence_status is distinct from 'needs_evidence')
                and not exists (select 1 from booking_statements st where st.booking_id = bk.id and st.kind = 'check_in')
                and exists (select 1 from booking_line_items o left join fee_types f on f.code = o.charge_type
                             where o.booking_id = bk.id and o.statement_id is null and o.voided_at is null and o.charged_to_renter and o.toll_ticket_id is null
                               and o.stage in ('check_in', 'after_return', 'on_decline') and o.amount_cents > 0
                               and (o.assessment_key is null or o.stage = 'on_decline' or f.family = 'damage' or coalesce(bk.checked_in_at, bk.return_at) < p_now - interval '90 days'))
                and not exists (select 1 from tasks k where k.dedupe_key = 'recover_charge_review:' || bk.id)
    loop
      perform app.raise_task(p_type => 'recover_charge_review',
          p_title => left(format('Booking %s: a toll waits with another charge nobody billed', r.booking_number), 200),
          p_detail => 'The toll is on the booking and no statement went out, because another charge on it needs a person. Bill them together (Money, Charge after the rental) or waive each with the reason.',
          p_booking => r.id, p_renter => r.renter_id, p_dedupe => 'recover_charge_review:' || r.id);
    end loop;

    -- 4. the return charges (km, fuel, late return, cleaning, keys), a day after the return
$n$);

select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$'charged_from', case when app.booking_balance_open(b.id) > 0 then 'pay_link' else 'deposit' end)$o$,
  $n$'charged_from', app.statement_paid_from(v_stmt))$n$);
-- tolls billed together with the return charges are marked billed too
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$          n_returns := n_returns + 1;$o$,
  $n$          update toll_tickets t set booking_statement_id = v_stmt, notified_at = coalesce(t.notified_at, p_now),
                 charged_from = case app.statement_paid_from(v_stmt) when 'deposit' then 'deposit' else 'card_on_file' end
           where t.booking_statement_id is null and exists (select 1 from booking_line_items li where li.toll_ticket_id = t.id and li.statement_id = v_stmt and li.voided_at is null);
          n_returns := n_returns + 1;$n$);

-- ================================================================ 2. the email: plain words, and what is still to pay
-- what a renter reads about the money, from the records (never from who called): deposit, card, and what is still to pay
create function app.charge_payment_note(p_booking uuid, p_lines uuid[]) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_total bigint; v_open bigint; v_dep bigint; v_paid bigint; v_card boolean; v_trying boolean; v_billed boolean;
begin
  select coalesce(sum(l.amount_cents + l.hst_cents), 0), coalesce(sum(app.line_open_cents(l.id)), 0), bool_or(l.statement_id is not null),
         bool_or(coalesce(p.purpose <> 'deposit' and p.method = 'card' and p.status in ('succeeded', 'pending', 'authorized', 'requires_action'), false)),
         bool_or(coalesce(p.purpose <> 'deposit' and p.method = 'card' and p.status in ('pending', 'requires_action'), false))
    into v_total, v_open, v_billed, v_card, v_trying
    from booking_line_items l left join payments p on p.id = l.payment_id where l.id = any (p_lines) and l.voided_at is null;
  if v_total <= 0 then return 'The charge is on your booking.'; end if;
  if v_billed then v_open := least(v_open, app.booking_balance_open(p_booking)); end if;
  select coalesce(sum(e.amount_cents), 0) into v_dep from deposit_events e left join payments px on px.id = e.payment_id
   where e.line_item_id = any (p_lines) and e.kind = 'applied' and (px.id is null or px.status not in ('failed', 'cancelled'));
  v_dep := least(v_dep, v_total - v_open);
  v_paid := v_total - v_open - v_dep;
  return concat_ws(' ',
    case when v_dep > 0 then app.fmt_money(v_dep) || ' was taken from your deposit.' end,
    case when v_paid > 0 then app.fmt_money(v_paid) || case when v_trying then ' will be charged to your card on file. If the card is declined, we send you a secure link to pay it.'
                                                         when v_card then ' was charged to your card on file.' else ' is paid.' end end,
    case when v_open > 0 then app.fmt_money(v_open) || ' is still to pay. We charge your card on file, or send you a secure link to pay it.' end);
end $$;
revoke all on function app.charge_payment_note(uuid, uuid[]) from public, anon, authenticated;
grant execute on function app.charge_payment_note(uuid, uuid[]) to service_role;

create function app.charge_kind_words(p_kind text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_kind when 'toll_invoice' then 'Toll' when 'camera_offence' then 'Camera ticket' when 'parking' then 'Parking ticket' when 'mileage' then 'Extra km'
                     when 'tolls_tickets' then 'Tolls and tickets' when 'tow' then 'Tow' when 'return' then 'Return' else initcap(replace(coalesce(nullif(p_kind, ''), 'charge'), '_', ' ')) end
$$;
revoke all on function app.charge_kind_words(text) from public, anon, authenticated;
grant execute on function app.charge_kind_words(text) to service_role;

select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$when 'ticket' then 'Ticket' else initcap(coalesce(p ->> 'charge_kind', 'Charge')) end,$o$,
  $n$when 'ticket' then 'Ticket' else app.charge_kind_words(p ->> 'charge_kind') end,$n$);
select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$      'charge_summary', initcap(coalesce(p ->> 'charge_kind', 'charge')) || ' charged after your rental',$o$,
  $n$      'charge_summary', app.charge_kind_words(p ->> 'charge_kind') || ' charged after your rental',
      'charge_payment_note', app.charge_payment_note(v_booking, case when p_event.entity = 'booking_line_item' then array[p_event.entity_id]
                               else array(select li.id from booking_line_items li where li.statement_id = p_event.entity_id) end),$n$);
update notification_catalogue set variables = variables || '[{"name":"charge_payment_note","type":"string"}]'::jsonb
 where code = 'renter_extra_charge' and not variables @> '[{"name":"charge_payment_note"}]'::jsonb;
