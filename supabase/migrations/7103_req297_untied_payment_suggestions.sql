-- REQ-297 (Nov 23 to 24: "Idk which booking each of them belongs to tbh. U need to try ur best to figure it out" / "Can't u
-- match emails") and REQ-580 (Dec 3: pair every Airwallex charge to a booking).
-- Before: the To do "Airwallex payment of $X is on no booking: pair it" (5730) gave the payment id and the card's brand and
-- last 4 only. Finance had to search every booking by hand.
-- Now: the To do also names the cardholder and up to three bookings it most likely belongs to, best first:
--   1. same card: a booking of the renter whose saved card has the same card fingerprint (payment_method_secrets);
--   2. same name and amount: a live booking whose renter's name matches the cardholder (app.card_name_matches, the tolerant
--      name rule of 2912) and that still owes exactly that amount on the rental and fees (app.booking_owed_cents) or the
--      deposit (app.deposit_state owed_cents).
-- It only suggests: Finance still pairs the payment with the connector (airwallex_record_paid, preview then confirm), which
-- checks the amount. Nothing is recorded, charged or refunded here. The connector's airwallex_find_payments shows the same
-- suggestions (public.server_airwallex_suggest). No applied migration is edited.
set local check_function_bodies = off;

create or replace function app.airwallex_untied_suggest(p_fingerprint text, p_card_name text, p_amount bigint) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('booking_number', x.booking_number, 'why', x.why) order by x.rank, x.pickup_at desc), '[]'::jsonb)
    from (select z.* from (
      select distinct on (y.booking_number) y.* from (
        select b.booking_number, b.pickup_at, 1 as rank, 'the same card is saved for this renter' as why
          from payment_method_secrets s
          join payment_methods pm on pm.id = s.payment_method_id
          join bookings b on b.renter_id = pm.renter_id
         where nullif(p_fingerprint, '') is not null and s.fingerprint = p_fingerprint
           and b.status::text in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')
        union all
        select b.booking_number, b.pickup_at, 2, 'the renter''s name matches the cardholder and the booking owes this amount'
          from bookings b join renters r on r.id = b.renter_id
         where nullif(btrim(coalesce(p_card_name, '')), '') is not null and coalesce(p_amount, 0) > 0
           and b.status::text in ('pending_payment', 'confirmed', 'on_rent', 'returned')
           and b.pickup_at > now() - interval '120 days'
           and app.card_name_matches(p_card_name, r.legal_name)
           and (app.booking_owed_cents(b.id) = p_amount or coalesce((app.deposit_state(b.id) ->> 'owed_cents')::bigint, 0) = p_amount)
      ) y order by y.booking_number, y.rank
    ) z order by z.rank, z.pickup_at desc limit 3
  ) x
$$;
revoke all on function app.airwallex_untied_suggest(text, text, bigint) from public, anon, authenticated;
grant execute on function app.airwallex_untied_suggest(text, text, bigint) to service_role;

create or replace function public.server_airwallex_suggest(p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.airwallex_untied_suggest(p ->> 'fingerprint', p ->> 'card_name', nullif(p ->> 'amount_cents', '')::bigint)
$$;
revoke all on function public.server_airwallex_suggest(jsonb) from public, anon, authenticated;
grant execute on function public.server_airwallex_suggest(jsonb) to service_role;

-- 5730's body, with the cardholder and the suggestions in the To do
create or replace function public.server_airwallex_untied(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_intent text := nullif(p ->> 'intent_id', '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  b bookings;
  v_task uuid;
  v_sugg jsonb;
begin
  if v_intent is null then return jsonb_build_object('ignored', 'no payment id'); end if;
  if (app.stripe_payment_of(v_intent, null)).id is not null then return jsonb_build_object('intent', v_intent, 'already_recorded', true); end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking_id', '');
  v_sugg := case when b.id is null then app.airwallex_untied_suggest(p ->> 'fingerprint', p ->> 'card_name', v_amount) else '[]'::jsonb end;
  v_task := app.raise_task(p_type => 'airwallex_untied',
    p_title => format('Airwallex payment of %s is on no booking%s: pair it', app.fmt_money(coalesce(v_amount, 0)), coalesce(' (' || nullif(p ->> 'title', '') || ')', '')),
    p_detail => concat_ws(' ', format('Airwallex payment %s%s%s.', v_intent, coalesce(', ' || nullif(p ->> 'card', ''), ''), coalesce(', cardholder ' || nullif(btrim(p ->> 'card_name'), ''), '')),
                case when b.id is not null then format('Its link was for booking %s, but it was not recorded: %s.', b.booking_number, coalesce(nullif(p ->> 'why', ''), 'see the connector')) end,
                case when jsonb_array_length(v_sugg) > 0 then 'Likely booking: ' || (select string_agg(s ->> 'booking_number' || ' (' || (s ->> 'why') || ')', '; ') from jsonb_array_elements(v_sugg) s) || '.' end,
                'Record it on its booking with the connector (airwallex_record_paid) or explain it.'),
    p_booking => b.id, p_dedupe => 'airwallex_untied:' || v_intent);
  return jsonb_build_object('intent', v_intent, 'task', v_task, 'suggestions', v_sugg);
end $$;
revoke all on function public.server_airwallex_untied(jsonb) from public, anon, authenticated;
grant execute on function public.server_airwallex_untied(jsonb) to service_role;
