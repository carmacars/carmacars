-- 6142: two reads that every Admin page pays for, with the same answers and less work (Dec 5 profile of /admin: the Admin To do
-- read took about 140 ms and Overview about 140 ms in the database; now about 105 and 90).
-- listing_basics_missing: ran once a car on the To do (91 times); it read the settings row (1,051 columns, 0.4 ms to read) before
--   it looked for a confirmed duplicate flag. Now the flag is looked for first, and the settings row is read only for a car that has one.
-- required_settings: turned the whole settings row into JSON (30 ms) to read 14 values. Now it reads the 14 values directly.
-- Both are the current definitions with that one change each; the proof is supabase/tests/99_req624_listing_key_read_only.sql.

create or replace function app.listing_basics_missing(p_vehicle uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $function$
declare
  v vehicles;
  g jsonb := '[]'::jsonb;
begin
  select * into v from vehicles where id = p_vehicle;
  if v.id is null then return jsonb_build_array(jsonb_build_object('code', 'missing', 'label', 'Car not found', 'action', 'None', 'who', 'carmacars')); end if;
  -- an example car publishes as any car (Show sample cars publishes them all; it is never published by itself)
  if v.retired_at is not null then
    g := g || jsonb_build_object('code', 'retired', 'label', 'Retired', 'action', 'Restore the car (the car > Retire or delete)', 'who', 'carmacars');
  end if;
  if v.status in ('exited', 'total_loss', 'declined') then
    g := g || jsonb_build_object('code', 'closed', 'label', 'Left the program (' || replace(v.status::text, '_', ' ') || ')', 'action', 'None: the car is no longer in the program', 'who', 'carmacars');
  elsif v.status in ('out_of_service', 'exit_notice') then
    g := g || jsonb_build_object('code', 'status', 'label', 'Out of service (' || replace(v.status::text, '_', ' ') || ')', 'action', 'Put the car back in service (the car > Change status)', 'who', 'carmacars');
  end if;
  if v.management_mode = 'turo_only' then
    g := g || jsonb_build_object('code', 'turo_only', 'label', 'Turo only', 'action', 'None: a Turo-only car is not listed on the website (change how it is managed to list it)', 'who', 'carmacars');
  end if;
  if v.year is null or nullif(btrim(v.make), '') is null or nullif(btrim(v.model), '') is null then
    g := g || jsonb_build_object('code', 'name', 'label', 'Year, make and model', 'action', 'Enter the year, make and model', 'who', 'carmacars');
  end if;
  if v.vin is null and nullif(btrim(v.plate), '') is null and v.supply_type <> 'partner' then
    g := g || jsonb_build_object('code', 'plate_or_vin', 'label', 'Plate or VIN', 'action', 'Enter the plate or the VIN', 'who', 'carmacars');
  end if;
  if not exists (select 1 from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now() and (rc.effective_to is null or rc.effective_to > now())) then
    g := g || jsonb_build_object('code', 'rates', 'label', 'no rates are set', 'action', 'Set the rates (the car > Rates), or press Publish now to use the default rates', 'who', 'carmacars');
  end if;
  if not v.bookings_enabled then
    g := g || jsonb_build_object('code', 'bookings_off', 'label', 'Bookings turned off', 'action', 'Turn bookings on for the car (the car > Edit details)', 'who', 'carmacars');
  end if;
  if v.management_mode = 'self_managed' and v.in_arrears then
    g := g || jsonb_build_object('code', 'arrears', 'label', 'Owner in arrears', 'action', 'Collect the overdue owner invoice', 'who', 'owner');
  end if;
  if exists (select 1 from listing_similarity_flags x where x.vehicle_id = v.id and x.status = 'confirmed' and x.blocking)
     and (app.settings()).listing_similarity_enabled then
    g := g || jsonb_build_object('code', 'duplicate', 'label', 'Staff confirmed it is a duplicate of another listing', 'action', 'Clear the decision under Cars > Similar cars if it is not', 'who', 'carmacars');
  end if;
  return g;
end $function$;

create or replace function app.required_settings()
 returns table(setting_key text, label text, href text, is_set boolean)
 language sql
 stable security definer
 set search_path to 'public', 'app', 'pg_temp'
as $function$
  with s as (select app.settings() as st)
  select n.setting_key, n.label, n.href, nullif(btrim(coalesce(n.v, '')), '') is not null
    from s cross join lateral (values
      ('company_legal_name',       'The company''s legal name', '/admin/settings/program', (s.st).company_legal_name::text),
      ('company_address',          'The company''s mailing address', '/admin/settings/program', (s.st).company_address::text),
      ('company_email',            'The company email', '/admin/settings/program', (s.st).company_email::text),
      ('company_phone',            'The company phone', '/admin/settings/program', (s.st).company_phone::text),
      ('company_hst_number',       'The HST number', '/admin/settings/program', (s.st).company_hst_number::text),
      ('privacy_officer_name',     'The privacy officer''s name', '/admin/settings/program', (s.st).privacy_officer_name::text),
      ('privacy_officer_email',    'The privacy officer''s email', '/admin/settings/program', (s.st).privacy_officer_email::text),
      ('signing_officer_name',     'The signing officer''s name', '/admin/settings/program', (s.st).signing_officer_name::text),
      ('signing_officer_title',    'The signing officer''s title', '/admin/settings/program', (s.st).signing_officer_title::text),
      ('e_transfer_email',         'The e-Transfer address renters pay to', '/admin/settings/program', (s.st).e_transfer_email::text),
      ('bs_billing_name',          'The name insurer invoices are issued as', '/admin/settings/program', (s.st).bs_billing_name::text),
      ('delivery_origin_address',  'The delivery origin and pickup address', '/admin/settings/airports', (s.st).delivery_origin_address::text),
      ('company_latitude',         'The delivery origin''s latitude', '/admin/settings/airports', (s.st).company_latitude::text),
      ('company_longitude',        'The delivery origin''s longitude', '/admin/settings/airports', (s.st).company_longitude::text)) n(setting_key, label, href, v)
   order by n.setting_key
$function$;
