-- 7456 (REQ-1302): a salesperson's read of an insurance replacement carries no amounts in its history either.
-- 7110 (REQ-114) set the rule: "a salesperson's read of a rental or the list carries no invoice, no payments and no
-- amounts". The history lines kept them ("Payment of $500.00 by cheque", "Invoice INS-5001 version 2 sent: $988.75"), and
-- 7363 added the booking's invoice number for everyone. Both are left out for a person who may not read insurer invoices.
-- The daily rate the insurer authorized (booking.authorized_daily_rate_cents) and the amounts written in the adjuster's emails
-- (7363) are left out the same way.
-- The function of 7363 is replaced with the same signature, so its grants stay.
set local check_function_bodies = off;

create or replace function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  c_amount constant text := '\$\s?\d[\d,.]*|\d[\d,.]*\s?\$';
  x jsonb := app.insurer_rental_json_pre7363(p_user, p);
begin
  if not app.insurer_invoices_may(p_user) then
    x := (x #- '{booking,authorized_daily_rate_cents}') || jsonb_build_object('adjuster_emails', (
      select coalesce(jsonb_agg(e.value || jsonb_build_object('subject', regexp_replace(e.value ->> 'subject', c_amount, '[amount]', 'g'),
               'excerpt', regexp_replace(e.value ->> 'excerpt', c_amount, '[amount]', 'g')) order by e.ordinality), '[]'::jsonb)
        from jsonb_array_elements(coalesce(x -> 'adjuster_emails', '[]'::jsonb)) with ordinality e));
    return x || jsonb_build_object('history', (select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb)
      from jsonb_array_elements(coalesce(x -> 'history', '[]'::jsonb)) with ordinality e where coalesce(e.value ->> 'note', '') !~ c_amount));
  end if;
  return x || jsonb_build_object('booking_invoice_number', (select b.insurer_invoice_number from bookings b where b.id = (x #>> '{booking,id}')::uuid));
end $$;
