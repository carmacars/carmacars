-- 7240 (REQ-1186): every car of the fleet has its registration on file, the fleet insurer gets it, the plate and VIN come from it.
-- Abbas, Dec 15 2026: "When a new car gets added to the fleet, then it should be required that an admin uploads the
-- registration for the car, which gets added to our database somewhere and also automatically emailed to the insurance
-- company. And also from this information, you can pull the license plate and you can pull the VIN."
-- What already existed: the permit reader fills the add-a-car forms from a photo (0290), the file is stored as the car's
-- ownership_permit document (0237, 5144), the plate feeds toll and ticket matching (vehicles.plate, 5212).
--   1. Registration needed: a car of ours (not a sample, a partner's car, retired or gone) with no ownership permit or new
--      registration document. One Fleet To do counts them and names the first ten; it updates whenever a car or such a
--      document changes and closes at zero. The add-a-car forms require the file (web, REQ-1186). Not a publish block:
--      0070 (Oct 21, "list cars with no roadblocks") keeps documents as warnings.
--   2. Filed: the permit's plate and VIN go on the car when the car has none (a plate or VIN already on another car of the
--      fleet is left for a person; the plate check of 5212 and the VIN rule apply), logged.
--   3. The fleet insurer: fleet_insurance_policies.new_car_email, set with the fleet policy (Admin > Cars > Incident
--      cards). Each registration filed on a car goes there by email as Blind Spot Car Rental (insurer_car_registration,
--      never naming CarmaCars), with a 7-day link to the file. No email on the policy: one Admin To do says to add it;
--      saving it sends every registration not sent yet and closes the To do. A new file on the same car sends again.
-- No applied migration is edited: functions are wrapped (_pre7240). SCHEMA_MARKER 7240.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
  execute format('revoke all on function %s from public, anon, authenticated', p_old);
  execute format('grant execute on function %s to service_role', p_old);
end $$;

-- ================================================================ 1. registration needed
create function app.registration_doc(p_vehicle uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d.id from documents d
   where d.vehicle_id = p_vehicle and d.kind::text in ('ownership_permit', 'new_registration') and d.removed_at is null and d.purged_at is null
   order by d.created_at desc limit 1
$$;

create function app.registration_needed(v vehicles) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select not coalesce(v.is_sample, false) and v.retired_at is null and v.status::text not in ('exited', 'total_loss', 'declined')
     and coalesce(v.supply_type, '') <> 'partner' and v.partner_id is null and app.registration_doc(v.id) is null
$$;

create function app.registration_task_sync() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  n integer;
  v_names text;
begin
  select count(*), string_agg(nm, ', ') filter (where rn <= 10) into n, v_names
    from (select app.vehicle_name(v.id) || coalesce(' (' || nullif(btrim(v.plate), '') || ')', '') nm, row_number() over (order by v.created_at) rn
            from vehicles v where app.registration_needed(v)) x;
  if n > 0 then
    perform app.raise_task(p_type => 'registration_needed', p_queue => 'fleet', p_dedupe => 'registration_needed',
      p_title => format('%s car%s without a registration on file', n, case when n = 1 then '' else 's' end),
      p_detail => format('Upload them all at once on Ownership documents: each permit is read for its VIN and plate, filed on its car and sent to the fleet insurer. %s%s',
                         v_names, case when n > 10 then format(' and %s more.', n - 10) else '.' end));
    update tasks set title = format('%s car%s without a registration on file', n, case when n = 1 then '' else 's' end),
           detail = format('Upload them all at once on Ownership documents: each permit is read for its VIN and plate, filed on its car and sent to the fleet insurer. %s%s',
                           v_names, case when n > 10 then format(' and %s more.', n - 10) else '.' end)
     where dedupe_key = 'registration_needed' and status in ('open', 'in_progress', 'waiting');
  else
    update tasks set status = 'done', completed_at = now(), completion_note = 'Every car has its registration on file'
     where dedupe_key = 'registration_needed' and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;

-- ================================================================ 3. the fleet insurer
alter table fleet_insurance_policies add column if not exists new_car_email text
  check (new_car_email is null or new_car_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
comment on column fleet_insurance_policies.new_car_email is 'REQ-1186 (7240): where each car''s registration goes when it is filed (the insurer or broker that adds cars to the policy). Sent as Blind Spot Car Rental.';

-- send one registration document to the insurer (null: nothing to send; the reason otherwise)
create function app.registration_to_insurer(p_doc uuid, p_by uuid default null) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d documents;
  v vehicles;
  pol fleet_insurance_policies;
begin
  select * into d from documents where id = p_doc;
  if d.id is null or d.vehicle_id is null or d.kind::text not in ('ownership_permit', 'new_registration') or d.removed_at is not null then return 'not a car registration'; end if;
  select * into v from vehicles where id = d.vehicle_id;
  if coalesce(v.is_sample, false) or v.partner_id is not null or coalesce(v.supply_type, '') = 'partner' then return 'not a car of the fleet'; end if;
  select * into pol from fleet_insurance_policies where is_current;
  if pol.id is null or pol.new_car_email is null then
    perform app.raise_task(p_type => 'registration_insurer_email', p_queue => 'admin', p_dedupe => 'registration_insurer_email', p_priority => 'high',
      p_title => 'Add the fleet insurer''s email for new cars',
      p_detail => 'A car''s registration is filed and waits to go to the insurer. Add the email on Cars > Incident cards (Change the policy, Email for new cars); every registration not sent yet goes then.');
    return 'no insurer email';
  end if;
  perform app.ntf_emit('insurer_car_registration', 'document', d.id, 'reg:' || d.id,
    jsonb_build_object('to_email', pol.new_car_email, 'vehicle_id', v.id, 'document_id', d.id, 'vehicle_name', app.vehicle_name(v.id),
                       'plate_text', coalesce(nullif(btrim(v.plate), ''), 'not on file yet'), 'vin', coalesce(nullif(btrim(v.vin), ''), 'not on file yet'),
                       'policy_number', pol.policy_number, 'named_insured', pol.named_insured));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'registration_to_insurer', 'vehicles', v.id::text, jsonb_build_object('document_id', d.id, 'to', pol.new_car_email, 'policy', pol.policy_number));
  return null;
end $$;

-- the registrations filed and never sent (after the insurer's email is added)
create function app.registration_send_pending(p_by uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  if not exists (select 1 from fleet_insurance_policies where is_current and new_car_email is not null) then return 0; end if;
  for r in select app.registration_doc(v.id) doc from vehicles v
            where app.registration_doc(v.id) is not null and not coalesce(v.is_sample, false) and v.partner_id is null and v.retired_at is null
              and v.status::text not in ('exited', 'total_loss', 'declined')
              and not exists (select 1 from notification_outbox o where o.code = 'insurer_car_registration' and o.entity_id = app.registration_doc(v.id)) loop
    if app.registration_to_insurer(r.doc, p_by) is null then n := n + 1; end if;
  end loop;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = format('The insurer''s email is set: %s registration%s sent', n, case when n = 1 then '' else 's' end)
   where dedupe_key = 'registration_insurer_email' and status in ('open', 'in_progress', 'waiting');
  return n;
end $$;

-- the policy keeps the email (the incident card's save, 0813, plus new_car_email)
alter function app.fleet_policy_save(uuid, jsonb) rename to fleet_policy_save_pre7240;
create function app.fleet_policy_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.fleet_policy_save_pre7240(p_by, p);
  v_email text := nullif(lower(btrim(coalesce(p ->> 'new_car_email', ''))), '');
  n integer;
begin
  if p ? 'new_car_email' then
    if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the insurer''s email for new cars as name@company.com' using errcode = '22023'; end if;
    update fleet_insurance_policies set new_car_email = v_email where id = (r ->> 'id')::uuid;
  end if;
  n := app.registration_send_pending(p_by);
  return r || jsonb_build_object('registrations_sent', n);
end $$;
select pg_temp.copy_grants('app.fleet_policy_save(uuid, jsonb)'::regprocedure, 'app.fleet_policy_save_pre7240(uuid, jsonb)'::regprocedure);

alter function app.incident_cards(uuid, jsonb) rename to incident_cards_pre7240;
create function app.incident_cards(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.incident_cards_pre7240(p_by, p);
begin
  if r -> 'policy' is not null and jsonb_typeof(r -> 'policy') = 'object' then
    r := jsonb_set(r, '{policy,new_car_email}', coalesce(to_jsonb((select new_car_email from fleet_insurance_policies where is_current)), 'null'::jsonb));
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.incident_cards(uuid, jsonb)'::regprocedure, 'app.incident_cards_pre7240(uuid, jsonb)'::regprocedure);

-- who receives it: the policy's email for new cars, as the insurer
-- Abbas Dec 18 ("maybe just implement like a mass registration upload tool"): the bulk permit upload (5144) lists the cars
-- still without a registration, so the To do opens one page where they are all uploaded at once
alter function app.permit_uploads_json(uuid) rename to permit_uploads_json_pre7240;
create function app.permit_uploads_json(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.permit_uploads_json_pre7240(p_by) || jsonb_build_object('missing',
    (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate, 'vin', v.vin) order by v.created_at), '[]'::jsonb)
       from vehicles v where app.registration_needed(v)))
$$;
select pg_temp.copy_grants('app.permit_uploads_json(uuid)'::regprocedure, 'app.permit_uploads_json_pre7240(uuid)'::regprocedure);

alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre7240;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_c.code = 'insurer_car_registration' then
    if nullif(btrim(coalesce(p_event.payload ->> 'to_email', '')), '') is null then return; end if;
    return query select 'insurer'::text, null::uuid, btrim(p_event.payload ->> 'to_email'), 'there'::text, null::uuid, null::uuid, true;
    return;
  end if;
  return query select * from app.notification_recipients_pre7240(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre7240(app_events, notification_catalogue)'::regprocedure);

-- the link in the email opens that registration file (7 days)
alter function app.outbox_file_refs(uuid) rename to outbox_file_refs_pre7240;
create function app.outbox_file_refs(p_outbox uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare o notification_outbox;
begin
  select * into o from notification_outbox where id = p_outbox;
  if o.code = 'insurer_car_registration' and o.entity_id is not null then
    return jsonb_build_object('supporting_document_url', jsonb_build_object('k', 'document', 'key', o.entity_id::text));
  end if;
  return app.outbox_file_refs_pre7240(p_outbox);
end $$;
select pg_temp.copy_grants('app.outbox_file_refs(uuid)'::regprocedure, 'app.outbox_file_refs_pre7240(uuid)'::regprocedure);

-- ================================================================ triggers: a registration filed, a car changed
create function app.registration_doc_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.kind::text in ('ownership_permit', 'new_registration') and new.vehicle_id is not null and new.removed_at is null
     and (tg_op = 'INSERT' or old.vehicle_id is distinct from new.vehicle_id) then
    perform app.registration_to_insurer(new.id, new.uploaded_by);
  end if;
  if new.kind::text in ('ownership_permit', 'new_registration') or (tg_op = 'UPDATE' and old.kind::text in ('ownership_permit', 'new_registration')) then
    perform app.registration_task_sync();
  end if;
  return null;
end $$;
create trigger documents_registration after insert or update of vehicle_id, kind, removed_at on documents
  for each row execute function app.registration_doc_trg();

create function app.registration_vehicle_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.registration_needed(new) or (tg_op = 'UPDATE' and app.registration_needed(old)) then perform app.registration_task_sync(); end if;
  return null;
end $$;
create trigger vehicles_registration after insert or update of status, retired_at, is_sample, supply_type, partner_id on vehicles
  for each row execute function app.registration_vehicle_trg();

-- ================================================================ 2. the plate and VIN from the permit
create function app.permit_fills_car() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  v_plate text := app.norm_plate(new.plate);
  v_vin text := nullif(upper(regexp_replace(coalesce(new.vin, ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_set jsonb := '{}'::jsonb;
begin
  if new.status <> 'filed' or new.vehicle_id is null or old.status = 'filed' then return null; end if;
  select * into v from vehicles where id = new.vehicle_id for update;
  if app.plate_missing(v.plate) and v_plate is not null and length(v_plate) between 2 and 8 and not app.plate_missing(v_plate)
     and not exists (select 1 from vehicles x where app.norm_plate(x.plate) = v_plate and x.id <> v.id and x.retired_at is null and x.status::text not in ('exited', 'total_loss', 'declined')) then
    update vehicles set plate = v_plate where id = v.id;
    v_set := v_set || jsonb_build_object('plate', v_plate);
  end if;
  if nullif(btrim(coalesce(v.vin, '')), '') is null and v_vin ~ '^[A-HJ-NPR-Z0-9]{17}$'
     and not exists (select 1 from vehicles x where upper(x.vin) = v_vin and x.id <> v.id) then
    update vehicles set vin = v_vin where id = v.id;
    v_set := v_set || jsonb_build_object('vin', v_vin);
  end if;
  if v_set <> '{}'::jsonb then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (new.filed_by, 'permit_fills_car', 'vehicles', v.id::text, jsonb_build_object('plate', v.plate, 'vin', v.vin), v_set);
  end if;
  return null;
end $$;
create trigger permit_uploads_fill_car after update of status on permit_uploads
  for each row execute function app.permit_fills_car();

-- ================================================================ the email
-- CATALOGUE 7240 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('insurer_car_registration', 'insurer', '{}'::text[], 'transactional', false, null, 'Blind Spot Car Rental <blindspotcarrental@carmacars.ca>', 'blindspotcarrental@carmacars.ca', 'Vehicle registration for policy {{policy_number}}: {{vehicle_name}}', 'Plate {{plate_text}}, VIN {{vin}}. Please add it to the policy.', 'Immediate, when the registration is filed on the car', 'REQ-1186 (7240): a car''s registration (ownership permit) is filed on a car of the fleet: it goes to the fleet insurer''s email for new cars (the fleet policy), with a 7-day link to the file.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"link_expiry","type":"string"},{"name":"named_insured","type":"string"},{"name":"plate_text","type":"string"},{"name":"policy_number","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"supporting_document_url","type":"url"},{"name":"vehicle_name","type":"string"},{"name":"vin","type":"string"}]'::jsonb, 'templates/insurer_car_registration.html', 'templates/insurer_car_registration.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7240 END
update notification_catalogue set emitted_by = 'app.registration_to_insurer (7240): a car''s registration is filed on a car of the fleet', no_text = true, hold_to_merge = false, priority = 2
 where code = 'insurer_car_registration';

-- the server's only (a new function is executable by PUBLIC until revoked)
do $$
declare f text;
begin
  foreach f in array array['app.permit_fills_car()', 'app.registration_doc(uuid)', 'app.registration_doc_trg()', 'app.registration_needed(vehicles)',
    'app.registration_send_pending(uuid)', 'app.registration_task_sync()', 'app.registration_to_insurer(uuid, uuid)', 'app.registration_vehicle_trg()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- the cars on file now
select app.registration_task_sync();
