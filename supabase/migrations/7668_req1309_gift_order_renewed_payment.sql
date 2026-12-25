-- REQ-1309: a gift card order whose card form timed out gets a renewed payment (the old one is cancelled at the processor first).
-- The order refused it ("not waiting for payment") until a day had passed. While it waits for payment it now takes the newest one;
-- a payment that is not the order's is still refused, and given back, by app.gift_order_paid.
create or replace function app.gift_order_intent(p_id uuid, p_intent text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update gift_cards set stripe_intent_id = p_intent where id = p_id and status = 'pending_payment';
  if not found and not exists (select 1 from gift_cards where id = p_id and stripe_intent_id = p_intent) then
    raise exception 'This gift card order is not waiting for payment' using errcode = '23514';
  end if;
end $$;
