-- REQ-1299: Send an offer from a lead. The offer form opens with the lead's name, email and mobile. Sales sees that mobile masked
-- ("(647) xxx-xx13"), so the form sends the masked text and the lead: the server puts the lead's own number in before the offer
-- is priced or made. The number itself never goes to the screen. A masked mobile that no record explains is refused in words.
-- app.staff_offer_preview calls this function, so the price preview works the same way.
create or replace function app.staff_offer_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_mobile text := p #>> '{renter,mobile}';
begin
  -- the lead's own rules hold for an offer sent from it: claimed first, a call tried first (the price preview is a draft)
  if nullif(p ->> 'lead', '') is not null and not coalesce((p ->> 'draft')::boolean, false) then
    perform app.lead_claim_guard(p_by, (p ->> 'lead')::uuid);
    perform app.contact_call_guard(p_by, (p ->> 'lead')::uuid, null, (select l.phone from leads l where l.id = (p ->> 'lead')::uuid));
  end if;
  if position(chr(8226) in coalesce(v_mobile, '')) > 0 then
    if nullif(p ->> 'lead', '') is null then raise exception 'Type the full mobile number' using errcode = '22023'; end if;
    perform app.sl_lead_for(p_by, (p ->> 'lead')::uuid);
    p := jsonb_set(p, '{renter,mobile}', to_jsonb(app.phone_unmask_for(p_by, jsonb_build_object('masked', v_mobile, 'lead', p ->> 'lead'))));
  end if;
  p := p - 'lead';
  -- 6400 (REQ-870): only a person the site has no record of (no renter id, no renter with that email or mobile) skips the call rule
  if nullif(p ->> 'renter_id', '') is null
     and not exists (select 1 from renters r
                      where (nullif(btrim(p #>> '{renter,email}'), '') is not null and lower(r.email) = lower(btrim(p #>> '{renter,email}')))
                         or (app.phone_e164(p #>> '{renter,mobile}') is not null and app.phone_e164(r.mobile) = app.phone_e164(p #>> '{renter,mobile}'))) then
    perform set_config('app.skip_call_gate', 'on', true);
  end if;
  v := app.staff_offer_create_pre5770(p_by, p);
  perform set_config('app.skip_call_gate', '', true);
  return v;
end $$;
revoke all on function app.staff_offer_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_offer_create(uuid, jsonb) to service_role;
