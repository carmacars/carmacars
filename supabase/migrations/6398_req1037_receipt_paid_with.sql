-- 6398 (REQ-1037, coordinator from "Record every rental", Dec 12 2026): a receipt shows how the payment was actually made.
-- Receipt R-33DA4CA3 (CC-10131) said "Card: Visa ending 3753" for an Interac e-Transfer: the payload took the card on
-- file whenever the payment row had no card (coalesce(pay.card_last4, v ->> 'card_last4') in ntf_payload_base). Now
-- renter_payment_receipt and renter_booking_confirmed carry paid_with from the payment itself (its method; the card
-- only for a card payment), and the two emails print "Paid with" instead of "Card". The same fallback put "a hold on
-- this card" on the confirmation for an e-Transfer deposit and "on the card ending <card on file>" on rental started:
-- both now use app.deposit_line, which names the deposit's own method (and the hold's own card).

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- How a payment was made, in the renter's words. A card payment names the card; anything else never does.
create function app.payment_paid_with(p payments) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p.id is null then null
    when p.method = 'card' or (p.method is null and p.card_last4 is not null)
      then coalesce(initcap(p.card_brand) || ' ending ' || p.card_last4, 'Card ending ' || p.card_last4, initcap(p.card_brand), 'Card')
    when p.method = 'e_transfer' then 'Interac e-Transfer'
    when p.method = 'cash' then 'Cash'
    when p.method = 'cheque' then 'Cheque'
    when p.method = 'bank_transfer' then 'Bank transfer'
    when p.method = 'pre_authorized_debit' then 'Bank debit'
    when p.method = 'insurer' then 'Paid by your insurer'
    else 'Recorded by our team' end
$$;

-- The deposit as it really is: taken (cash, e-Transfer, a hold or a charge on the card that paid it, carried over),
-- waived, or still to come by the method the booking chose. p_amount: the amount to take, for a deposit not taken yet.
create function app.deposit_line(p_booking uuid, p_amount text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  dep deposits;
  card text;
begin
  select * into b from bookings where id = p_booking;
  select * into dep from deposits where booking_id = p_booking and status not in ('pending', 'failed') order by created_at desc limit 1;
  if dep.id is null then
    if b.deposit_waived_at is not null then return 'Waived'; end if;
    if p_amount is null then return 'Not taken'; end if;
    if p_amount in ('$0.00', '$0') then return 'None'; end if;
    return p_amount || case b.deposit_pay_method when 'cash' then ' in cash at pickup'
                                                 when 'e_transfer' then ' by e-Transfer before pickup'
                                                 else ', a hold on your card on the day of pickup' end;
  end if;
  if dep.method = 'offline' then
    return app.fmt_money(dep.amount_cents) || case dep.paid_method when 'cash' then ' paid in cash' else ' paid by e-Transfer' end;
  end if;
  if dep.method = 'carried_over' then return app.fmt_money(dep.amount_cents) || ' carried over from your last rental'; end if;
  select coalesce(initcap(p.card_brand) || ' ending ' || p.card_last4, 'card ending ' || p.card_last4) into card
    from payments p where p.id = dep.hold_payment_id;
  return app.fmt_money(dep.amount_cents) || case dep.method when 'card_hold' then ' held' else ' charged' end
         || coalesce(' on the ' || card, ' on your card');
end $$;

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre6398;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.ntf_payload_pre6398(p_code, p_event, p_to);
  pay payments;
  v_booking uuid;
begin
  if p_code not in ('renter_payment_receipt', 'renter_booking_confirmed', 'renter_rental_started') then return x; end if;
  if p_code = 'renter_rental_started' then
    v_booking := coalesce(app.event_booking(p_event), case when p_event.entity = 'booking' then p_event.entity_id end);
    return x || jsonb_build_object('deposit_line', app.deposit_line(v_booking, null));
  end if;
  if p_code = 'renter_payment_receipt' then
    select * into pay from payments where id = p_event.entity_id;
  else
    -- the same payment the confirmation's receipt number comes from (ntf_payload_base)
    v_booking := coalesce(app.event_booking(p_event), case when p_event.entity = 'booking' then p_event.entity_id end);
    select * into pay from payments where booking_id = v_booking and purpose = 'booking_total' and kind in ('charge', 'capture')
       and status = 'succeeded' order by processed_at desc nulls last, created_at desc limit 1;
    -- the amount from the booking: the catalogue's variables no longer carry deposit_amount, so the payload has none
    x := x || jsonb_build_object('deposit_line', app.deposit_line(v_booking, (select app.fmt_money(coalesce(b.deposit_cents, 0)) from bookings b where b.id = v_booking)));
    if pay.id is null then
      select * into pay from payments where booking_id = v_booking and kind in ('charge', 'capture') and status = 'succeeded'
       order by processed_at desc nulls last, created_at desc limit 1;
    end if;
  end if;
  x := x || jsonb_build_object('paid_with', coalesce(app.payment_paid_with(pay), 'Recorded by our team'));
  -- never the card on file for a payment that was not made by card
  if pay.id is not null and not (pay.method = 'card' or (pay.method is null and pay.card_last4 is not null)) then
    x := x - 'card_brand' - 'card_last4';
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre6398(text, app_events, jsonb)'::regprocedure);

revoke all on function app.deposit_line(uuid, text) from public, anon, authenticated;
grant execute on function app.deposit_line(uuid, text) to service_role;
revoke all on function app.payment_paid_with(payments) from public, anon, authenticated;
grant execute on function app.payment_paid_with(payments) to service_role;
revoke all on function app.ntf_payload_pre6398(text, app_events, jsonb) from public, anon, authenticated;
grant execute on function app.ntf_payload_pre6398(text, app_events, jsonb) to service_role;

-- CATALOGUE 6398 START (generated by supabase/seed/6398_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('renter_payment_receipt', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Receipt: {{amount}} paid, booking {{booking_number}}', '{{payment_reason}}. Paid with {{paid_with}}.', 'Immediate', 'A renter payment of kind charge or capture succeeds, except the payment that confirms a booking (renter_booking_confirmed carries that receipt). Covers extensions, accepted changes, extra charges paid by link and retried payments.', null, '/account/bookings/{{booking_number}}', '[{"name":"amount","type":"string"},{"name":"booking_number","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"paid_with","type":"string"},{"name":"payment_date","type":"string"},{"name":"payment_reason","type":"string"},{"name":"receipt_lines","type":"list","fields":["label","amount"]},{"name":"receipt_number","type":"string"},{"name":"receipt_url","type":"url"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/renter_payment_receipt.html', 'templates/renter_payment_receipt.txt'),
  ('renter_booking_confirmed', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <bookings@carmacars.ca>', 'bookings@carmacars.ca', 'Confirmed: {{vehicle_name}}, {{pickup_date}}', 'Booking {{booking_number}}. {{amount_paid}} paid. Next: licence and coverage check.', 'Immediate', 'Booking status changes from pending_payment to confirmed (the offer was approved, the agreement signed, the booking total paid and the car still free for the dates).', null, '/account/bookings/{{booking_number}}/verify', '[{"name":"amount_paid","type":"string"},{"name":"booking_number","type":"string"},{"name":"calendar_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"deposit_line","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"is_non_refundable","type":"boolean"},{"name":"km_allowance","type":"string"},{"name":"line_items","type":"list","fields":["label","amount"]},{"name":"needed_line","type":"string"},{"name":"needs_verification","type":"boolean"},{"name":"non_refundable_percent","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"overage_rate","type":"string"},{"name":"paid_with","type":"string"},{"name":"pickup_date","type":"string"},{"name":"pickup_place","type":"string"},{"name":"pickup_time","type":"string"},{"name":"receipt_number","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"return_date","type":"string"},{"name":"return_place","type":"string"},{"name":"return_time","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_image_url","type":"url"},{"name":"vehicle_name","type":"string"},{"name":"verify_by","type":"string"},{"name":"wallet_url","type":"url"}]'::jsonb, 'templates/renter_booking_confirmed.html', 'templates/renter_booking_confirmed.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6398 END
