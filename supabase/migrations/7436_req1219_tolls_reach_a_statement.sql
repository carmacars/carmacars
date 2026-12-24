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
    for r in select bk.id, bk.booking_number, bk.renter_id, array_agg(distinct li.toll_ticket_id) as ids, min(tt.kind) as kind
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

    -- 4. the return charges (km, fuel, late return, cleaning, keys), a day after the return
$n$);

select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$'charged_from', case when app.booking_balance_open(b.id) > 0 then 'pay_link' else 'deposit' end)$o$,
  $n$'charged_from', app.statement_paid_from(v_stmt))$n$);

-- ================================================================ 2. the email: plain words, and what is still to pay
create function app.charge_kind_words(p_kind text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_kind when 'toll_invoice' then 'Toll' when 'camera_offence' then 'Camera ticket' when 'parking' then 'Parking ticket' when 'mileage' then 'Extra km'
                     when 'tow' then 'Tow' when 'return' then 'Return' else initcap(replace(coalesce(nullif(p_kind, ''), 'charge'), '_', ' ')) end
$$;
revoke all on function app.charge_kind_words(text) from public, anon, authenticated;
grant execute on function app.charge_kind_words(text) to service_role;

select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$when 'ticket' then 'Ticket' else initcap(coalesce(p ->> 'charge_kind', 'Charge')) end,$o$,
  $n$when 'ticket' then 'Ticket' else app.charge_kind_words(p ->> 'charge_kind') end,$n$);
select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$      'charge_summary', initcap(coalesce(p ->> 'charge_kind', 'charge')) || ' charged after your rental',$o$,
  $n$      'charge_summary', app.charge_kind_words(p ->> 'charge_kind') || ' charged after your rental',
      'charge_payment_note', case when p ->> 'charged_from' is distinct from 'deposit' and app.booking_balance_open(v_booking) > 0
                                  then app.fmt_money(app.booking_balance_open(v_booking)) || ' is still to pay for the charges after your rental. We send you a secure link to pay it.'
                                  when p ->> 'charged_from' = 'deposit' then app.fmt_money(bs.charges_cents + bs.hst_cents) || ' was taken from your deposit on ' || app.fmt_date(bs.issued_at) || '.'
                                  else app.fmt_money(bs.charges_cents + bs.hst_cents) || ' is charged to your card on file.' end,$n$);
update notification_catalogue set variables = variables || '[{"name":"charge_payment_note","type":"string"}]'::jsonb
 where code = 'renter_extra_charge' and not variables @> '[{"name":"charge_payment_note"}]'::jsonb;
