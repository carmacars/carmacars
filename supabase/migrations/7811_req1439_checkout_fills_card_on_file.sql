-- SCHEMA_MARKER 7811
-- REQ-1439: checkout does not make a renter type again what we already have. The bank of the coverage card comes from
-- the card they picked when they asked for the car, its last four digits from their saved credit card, and the licence
-- number from the photo they uploaded. Filled into the form only: the renter still sees it and saves it.
alter function public.renter_prefill(uuid, uuid) set schema app;
alter function app.renter_prefill(uuid, uuid) rename to renter_prefill_pre7811;

create function public.renter_prefill(p_booking uuid, p_by uuid) returns jsonb
    language plpgsql stable security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
declare
  r jsonb := app.renter_prefill_pre7811(p_booking, p_by);  -- refuses anyone but the renter of the booking
  b bookings;
  v_issuer text;
  v_last4 text;
begin
  select * into b from bookings where id = p_booking;
  select c.issuer into v_issuer from card_rental_coverage c where c.id = b.coverage_card_id;
  -- this booking's card on file, else the renter's only saved credit card: with two, we do not guess which one
  select case when count(distinct pm.card_last4) filter (where pm.id = b.card_on_file_id) = 1 then max(pm.card_last4) filter (where pm.id = b.card_on_file_id)
              when count(distinct pm.card_last4) = 1 then max(pm.card_last4) end
    into v_last4
    from payment_methods pm
   where pm.renter_id = b.renter_id and pm.status = 'active' and coalesce(pm.is_credit, pm.funding = 'credit') and pm.card_last4 ~ '^[0-9]{4}$'
     and (pm.exp_year is null or make_date(pm.exp_year, coalesce(pm.exp_month, 12), 1) >= date_trunc('month', app.today()));
  -- the card picked for this booking replaces one kept from an older booking, so a bank and digits are never mixed
  if v_issuer is not null and not exists (select 1 from coverage_proofs cp where cp.booking_id = b.id and cp.status <> 'rejected'
                                            and coalesce(nullif(btrim(cp.card_issuer), ''), nullif(btrim(cp.card_last4), '')) is not null) then
    r := r - 'card_issuer' - 'card_last4';
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'card_issuer', v_issuer,
    'card_last4', case when v_issuer is not null or not (r ? 'card_issuer') then v_last4 end,
    'licence_number', (select l.licence_number from licence_reads l
                         join booking_drivers bd on bd.driver_id = l.driver_id and bd.booking_id = l.booking_id and bd.role = 'renter'
                        where l.booking_id = b.id and l.quality = 'ok' and nullif(btrim(l.licence_number), '') is not null
                        order by l.created_at desc limit 1)
  )) || r;  -- what the renter already saved wins
end $$;
revoke all on function public.renter_prefill(uuid, uuid) from public, anon, authenticated;
grant execute on function public.renter_prefill(uuid, uuid) to service_role;
