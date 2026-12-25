-- 7607 REQ-1310: the emails' price lines say how long the rental is.
--
-- A renter's request and offer emails listed "Rental charge (daily, weekend, weekly or monthly rate)", the name of the fee
-- type. The line now reads "Rental charge, 3 days" for the booking's own rental charge, and "Rental charge" on an
-- extension. A line that no longer holds the whole rental charge (a change of booking left it beside a difference line)
-- says no days: the booking's days are not what that amount paid for. Only the words in emails change: the stored line, the agreement and every amount stay as they are.
create or replace function app.ntf_lines(p_booking uuid, p_stage text default null, p_statement uuid default null, p_payment uuid default null, p_extension uuid default null)
returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with l as (
    select li.*, regexp_replace(coalesce(nullif(li.description, ''), f.label, initcap(replace(li.charge_type, '_', ' '))),
                   ' \(daily, weekend, weekly or monthly rate\)$',
                   case when li.extension_id is null and li.stage = 'booking' and b.billable_days > 0
                          and li.amount_cents = b.rental_charge_cents
                          and not exists (select 1 from booking_line_items e where e.booking_id = b.id and e.extension_id is not null and e.voided_at is null)
                        then ', ' || b.billable_days || case when b.billable_days = 1 then ' day' else ' days' end else '' end) as label
      from booking_line_items li join bookings b on b.id = li.booking_id left join fee_types f on f.code = li.charge_type
     where li.booking_id = p_booking and li.voided_at is null and li.charged_to_renter
       and (p_stage is null or li.stage::text = p_stage)
       and (p_statement is null or li.statement_id = p_statement)
       and (p_payment is null or li.payment_id = p_payment)
       and (p_extension is null or li.extension_id = p_extension))
  select coalesce(jsonb_agg(x.item order by x.ord, x.created_at), '[]'::jsonb)
    from (select jsonb_build_object('label', l.label, 'amount', app.fmt_money(l.amount_cents)) as item, 0 as ord, l.created_at from l
          union all
          select jsonb_build_object('label', 'HST (' || app.fmt_pct((select b.hst_bps from bookings b where b.id = p_booking)) || ')',
                                    'amount', app.fmt_money(sum(l.hst_cents))), 1, max(l.created_at)
            from l having sum(l.hst_cents) <> 0) x
$$;
