-- 7608 REQ-1317: the public pages say how a renter can really pay and when the deposit is really taken.
--
-- 1. site_facts also sends the deposit's timing and hour, whether cards are on, and what a debit card or an e-Transfer means
--    for the deposit (Program settings), so the site's words follow the settings (web/src/lib/pay-words.ts).
-- 2. The editable site copy still said "a credit card in your own name" (Sign and pay takes a credit card, a debit card or an
--    e-Transfer since 6715, REQ-1107), "about 1 hour before pickup" (the hold is on pickup day, REQ-412) and that a longer
--    rental's deposit is charged (it is a hold, 7418). Each old sentence is replaced where it still stands word for word; a
--    sentence an Admin has rewritten is left alone. The old sentences are as 7577 left them. Website copy only: no booking, price, agreement or message changes.
create or replace function app.site_facts_live()
returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.site_facts_live_pre1108() || jsonb_build_object('unreturned', app.unreturned_schedule())
    || (select jsonb_build_object('deposit_timing', s.deposit_timing, 'deposit_auto_hour', s.deposit_auto_hour, 'card_payments', app.card_payments_on(),
                                  'debit_deposit_multiplier', coalesce(s.debit_deposit_multiplier, 2),
                                  'offline_deposit_multiplier', case when coalesce(s.offline_deposit_double, true) then coalesce(s.offline_deposit_multiplier, 2) else 1 end,
                                  'debit_deposit_fee_bps', coalesce(s.debit_deposit_fee_bps, 0))
          from app.settings() s)
$$;
revoke all on function app.site_facts_live() from public;

create function pg_temp.say(p_block text, p_old text, p_new text) returns void language plpgsql as $$
begin
  update site_content_blocks
     set body = replace(body, p_old, p_new),
         data = replace(data::text, trim(both '"' from to_jsonb(p_old)::text), trim(both '"' from to_jsonb(p_new)::text))::jsonb
   where block_key = p_block
     and (position(p_old in coalesce(body, '')) > 0 or position(trim(both '"' from to_jsonb(p_old)::text) in data::text) > 0);
end $$;

do $$
begin
  -- the five steps (home, how it works), shorter too (REQ-1342)
  perform pg_temp.say('home.how_steps', 'Pick the car, your dates and times, and where you want it: at our location, at the car owner’s location, delivered to an address or at the airport. Any time of day, with at least {{notice}}’ notice. No card and no payment at this point.',
    'Pick the car, your dates and where you want it: at our location, at your door or at the airport. Any time of day, with at least {{notice}}’ notice. No card and no payment.');
  perform pg_temp.say('home.how_steps', 'A person checks the car’s calendar and your details, then sends the full price with fees and HST. If something has to change, such as the pickup time or the car, we say what and why. That price is an offer, open for {{offerHours}} hours. It does not hold the car.',
    'A person checks the calendar and your details, then sends the full price with fees and HST. The price is an offer, open for {{offerHours}} hours. It does not hold the car.');
  perform pg_temp.say('home.how_steps', 'Sign the rental agreement online and pay through our checkout with a card in your name. The car is booked once the payment goes through, and not before. If someone else pays for the same car and dates first, we tell you and offer another car or other dates.',
    'Sign the rental agreement online and pay by credit card, debit card or e-Transfer, in your own name. The car is booked once we have your payment. If someone else pays for it first, we offer another car or other dates.');
  perform pg_temp.say('home.how_steps', 'Bring your original licence and the card you paid with. The deposit is taken about {{depLead}} before pickup, and we photograph the car together.',
    'Bring your original licence and, if you paid by card, that card. The deposit is taken on the morning of pickup day, and we photograph the car together.');
  -- requirements
  update site_content_blocks set data = replace(data::text, '"label": "Card"', '"label": "Payment"')::jsonb where block_key = 'home.requirements' and data::text like '%"label": "Card"%';
  perform pg_temp.say('home.requirements', 'A credit card in your own name, or a debit card with a higher deposit. It pays for the booking and stays on file for the rental.',
    'Credit card, debit card or e-Transfer, in your own name. The deposit is lowest with a credit card, and debit adds a fee. A card stays on file for the rental.');
  perform pg_temp.say('home.requirements', 'Taken about {{depLead}} before pickup, never when you book.', 'Taken on the morning of pickup day, never when you send a request.');
  -- questions
  perform pg_temp.say('home.faq', 'About {{depLead}} before pickup. It is a hold on your card, not a charge, renewed on your card before it lapses on a longer rental.',
    'On the morning of pickup day. It is a hold on your card, not a charge, renewed on your card before it lapses on a longer rental.');
  perform pg_temp.say('home.faq', 'About {{depLead}} before pickup. For rentals of {{holdDays}} days or less it is a hold on your card. For longer rentals it is charged and refunded.',
    'On the morning of pickup day. It is a hold on your card, not a charge, renewed on your card before it lapses on a longer rental.');
  perform pg_temp.say('faq.payment', 'Through our online checkout, with a credit card in the renter’s own name. A debit card or an e-Transfer works too, with a higher deposit. That card stays on file for the rental.',
    'By credit card, debit card or e-Transfer, in the renter’s own name. You choose when you sign and pay, and the page shows the deposit for each one: it is lowest with a credit card, and a debit card adds a fee. If you use your credit card’s rental coverage, you pay with that credit card. A card you pay with stays on file for the rental.');
  perform pg_temp.say('faq.payment', 'About {{depLead}} before pickup. For rentals of {{holdDays}} days or less it is a hold on your card. For longer rentals it is charged and later refunded.',
    'On the morning of pickup day, never when you send a request. On a card it is a hold, not a charge, renewed before it lapses on a longer rental.');
  perform pg_temp.say('faq.delivery', 'Your original licence and the physical card you paid with. We hand the car only to the renter, in person.',
    'Your original licence and, if you paid by card, the physical card. We hand the car only to the renter, in person.');
  -- the cancellation policy page (a summary of the agreement)
  perform pg_temp.say('legal.cancellation', 'Taken about 1 hour before pickup. Any Deposit', 'Taken on pickup day. Any Deposit');
  perform pg_temp.say('legal.cancellation', 'To the card you paid with, within 10 business days after cancellation.', 'To the card you paid with, or by e-Transfer if you paid by e-Transfer, within 10 business days after cancellation.');
end $$;
