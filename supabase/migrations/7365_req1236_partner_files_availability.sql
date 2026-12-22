-- 7365 (REQ-1236, Abbas Dec 16): "Partners need to be able to upload their rental agreements as well as a list of VINs, and they have to be
-- asked how they keep track of their vehicle availability, so that we can integrate with that very easily."
-- A partner sends, in its portal: its rental agreement files (PDF, JPEG or PNG, kept as documents of kind partner_agreement), a VIN list (pasted or a
-- CSV or text file read by the website into a clean list), and how it keeps track of availability (one choice and where to find it). Admin sees the
-- three on the partner's page. Wrapped, never edited in place: partner_desk, partner_detail, server_partner_portal.
set local check_function_bodies = off;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter table partners
  add column if not exists availability_method text check (availability_method in ('calendar', 'spreadsheet', 'fleet_software', 'phone', 'email', 'none')),
  add column if not exists availability_detail text check (availability_detail is null or char_length(availability_detail) <= 500),
  add column if not exists availability_updated_at timestamptz;
comment on column partners.availability_method is '7365 (REQ-1236): how the partner keeps track of its cars'' availability (an online calendar, a spreadsheet, fleet software, we ask by phone or email, or it does not)';

create table if not exists partner_files (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references partners (id) on delete cascade,
  kind        text not null check (kind in ('agreement', 'vin_list')),
  title       text check (title is null or char_length(title) <= 200),
  document_id uuid references documents (id),
  vins        text[] not null default '{}' check (cardinality(vins) <= 1000),
  added_by    uuid references users (id),
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (kind <> 'agreement' or document_id is not null),
  check (kind <> 'vin_list' or cardinality(vins) > 0)
);
create index if not exists partner_files_partner on partner_files (partner_id, created_at desc);
create index if not exists partner_files_document on partner_files (document_id);
comment on table partner_files is '7365 (REQ-1236): what a partner sent: its rental agreement files and its VIN lists (the newest live VIN list is the partner''s current list)';
alter table partner_files enable row level security;
revoke all on partner_files from public, anon, authenticated;
grant all on partner_files to service_role;
create policy admin_all on partner_files for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_partner_files after insert or update or delete on partner_files for each row execute function app.audit_row();

create function app.partner_file_row(x partner_files) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'document_id', x.document_id, 'vin_count', cardinality(x.vins),
    'vins', case when x.kind = 'vin_list' then to_jsonb(x.vins) end, 'created_at', x.created_at,
    'matched', case when x.kind = 'vin_list' then (select count(*) from vehicles v where v.partner_id = x.partner_id and upper(v.vin) = any (x.vins)) end)
$$;

create function app.partner_files_of(p_partner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(app.partner_file_row(f) order by f.created_at desc), '[]'::jsonb) from partner_files f where f.partner_id = p_partner and f.removed_at is null
$$;

-- p: kind agreement (title, document {path, sha256, mime}) or vin_list (vins: list of text). A new VIN list replaces the one before it.
create function app.partner_file_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  v_kind text := p ->> 'kind';
  v_doc uuid;
  v_vins text[];
  v_bad text[];
  x partner_files;
begin
  if v_kind = 'agreement' then
    if nullif(p #>> '{document,path}', '') is null or lower(coalesce(p #>> '{document,sha256}', '')) !~ '^[0-9a-f]{64}$' or (p #>> '{document,path}') !~ ('^partners/' || pr.id || '/') then
      raise exception 'The file did not upload: choose it again' using errcode = '22023';
    end if;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, owner_id, uploaded_by)
    values ('partner_agreement'::document_kind, 'Rental agreement, ' || pr.business_name, 'documents', p #>> '{document,path}',
            coalesce(nullif(p #>> '{document,mime}', ''), 'application/pdf'), lower(p #>> '{document,sha256}'), pr.owner_id, p_by)
    returning id into v_doc;
    insert into partner_files (partner_id, kind, title, document_id, added_by)
    values (pr.id, 'agreement', left(nullif(btrim(coalesce(p ->> 'title', '')), ''), 200), v_doc, p_by) returning * into x;
  elsif v_kind = 'vin_list' then
    select coalesce(array_agg(distinct upper(btrim(e))), '{}') into v_vins from jsonb_array_elements_text(coalesce(p -> 'vins', '[]'::jsonb)) e where btrim(e) <> '';
    select array_agg(e) into v_bad from unnest(v_vins) e where e !~ '^[A-HJ-NPR-Z0-9]{17}$';
    if cardinality(v_vins) = 0 then raise exception 'Add at least one VIN' using errcode = '22023'; end if;
    if v_bad is not null then raise exception 'Not a VIN (17 letters and digits, no I, O or Q): %', array_to_string(v_bad[1:5], ', ') using errcode = '22023'; end if;
    if cardinality(v_vins) > 1000 then raise exception 'Send at most 1000 VINs at a time' using errcode = '22023'; end if;
    update partner_files set removed_at = now() where partner_id = pr.id and kind = 'vin_list' and removed_at is null;
    insert into partner_files (partner_id, kind, title, vins, added_by) values (pr.id, 'vin_list', left(nullif(btrim(coalesce(p ->> 'title', '')), ''), 200), v_vins, p_by) returning * into x;
  else
    raise exception 'Choose the rental agreement or the VIN list' using errcode = '22023';
  end if;
  perform app.partner_notify_admins('partner_policy_sent', format('%s sent %s', pr.business_name, case v_kind when 'agreement' then 'a rental agreement' else 'its VIN list' end),
    'Open the partner''s page to read it.', '/admin/partners/' || pr.id, 'partner_file', x.id, 'partner-file:' || x.id);
  return app.partner_file_row(x);
end $$;

create function app.partner_file_remove(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pr partners := app.partner_assert(p_by);
begin
  update partner_files set removed_at = now() where id = nullif(p ->> 'id', '')::uuid and partner_id = pr.id and removed_at is null;
  if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('removed', true);
end $$;

create function app.partner_availability_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  v_method text := nullif(btrim(coalesce(p ->> 'method', '')), '');
  v_detail text := nullif(btrim(coalesce(p ->> 'detail', '')), '');
begin
  if v_method is null or v_method not in ('calendar', 'spreadsheet', 'fleet_software', 'phone', 'email', 'none') then raise exception 'Choose how you keep track of availability' using errcode = '22023'; end if;
  if v_method in ('calendar', 'spreadsheet', 'fleet_software') and v_detail is null then raise exception 'Say where we find it: the link, or the name of the software' using errcode = '22023'; end if;
  if char_length(coalesce(v_detail, '')) > 500 then raise exception 'Keep it under 500 characters' using errcode = '22023'; end if;
  update partners set availability_method = v_method, availability_detail = v_detail, availability_updated_at = now() where id = pr.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_availability_save', 'partners', pr.id::text, jsonb_build_object('method', v_method, 'detail', v_detail));
  return jsonb_build_object('method', v_method, 'detail', v_detail);
end $$;

create function app.partner_availability_of(p_partner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('method', availability_method, 'detail', availability_detail, 'updated_at', availability_updated_at) from partners where id = p_partner
$$;

alter function app.partner_desk(uuid) rename to partner_desk_pre7365;
create function app.partner_desk(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d jsonb := app.partner_desk_pre7365(p_by);
begin
  return d || jsonb_build_object('files', app.partner_files_of((d -> 'partner' ->> 'id')::uuid), 'availability_method', app.partner_availability_of((d -> 'partner' ->> 'id')::uuid));
end $$;
select pg_temp.copy_grants('app.partner_desk(uuid)'::regprocedure, 'app.partner_desk_pre7365(uuid)'::regprocedure);

alter function app.partner_detail(uuid, uuid) rename to partner_detail_pre7365;
create function app.partner_detail(p_by uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d jsonb := app.partner_detail_pre7365(p_by, p_id);
begin
  if d is null then return d; end if;
  return d || jsonb_build_object('files', app.partner_files_of(p_id), 'availability_method', app.partner_availability_of(p_id));
end $$;
select pg_temp.copy_grants('app.partner_detail(uuid, uuid)'::regprocedure, 'app.partner_detail_pre7365(uuid, uuid)'::regprocedure);

alter function public.server_partner_portal(uuid, text, jsonb) rename to server_partner_portal_pre7365;
create function public.server_partner_portal(p_by uuid, p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return case p_action
    when 'file_save' then app.partner_file_save(p_by, coalesce(p, '{}'::jsonb))
    when 'file_remove' then app.partner_file_remove(p_by, coalesce(p, '{}'::jsonb))
    when 'availability' then app.partner_availability_save(p_by, coalesce(p, '{}'::jsonb))
    else public.server_partner_portal_pre7365(p_by, p_action, p) end;
end $$;
select pg_temp.copy_grants('public.server_partner_portal(uuid, text, jsonb)'::regprocedure, 'public.server_partner_portal_pre7365(uuid, text, jsonb)'::regprocedure);

do $$ declare f regprocedure; begin
  foreach f in array array['app.partner_file_row(partner_files)', 'app.partner_files_of(uuid)', 'app.partner_file_save(uuid, jsonb)', 'app.partner_file_remove(uuid, jsonb)',
    'app.partner_availability_save(uuid, jsonb)', 'app.partner_availability_of(uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
-- GUIDES 7365 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('owner', 'for-partner-rental-companies', 'chapter', 'documents-and-forms', 'A partner rental company uses this same portal. CarmaCars rents out your cars, keeps its commission and pays you the rest each month.

## Your partner portal

1. Home shows your partner number, our commission and your cars. CarmaCars adds your cars once we agree which ones join.
2. Cars shows each car and, on its Bookings tab, its rentals. There are no program fees, so Money has no Invoices tab.
3. Statements and Payouts: a statement for each month and the payment of your share.

## Sign the partner agreement

Press **Check and sign** on Home, or open **Documents** > **Partner agreement**.

1. Check the key values at the top: who signs, your address, our commission, your insurance and your cars. The agreement is filled in from your partner record; open it to read it in full.
2. Something wrong? Tell us before you sign and we fix it.
3. Press **Sign**. Type your full name, as on your ID, and draw your signature in the box. CarmaCars countersigns at once and the signed copy is in Documents.

## Partner desk

**Partner desk** in the menu holds your cars and prices, availability, rules and insurance, and the agreements to sign.

1. Invited by a link? Open it, check your company name, enter your name, phone and sign-in email and press **Register**. We email a sign-in link: open it and choose a password. The link works once and expires.
2. Press **Add a car**: the plate or VIN, the year, make, model and your price a day. Many cars? Upload a spreadsheet (CSV) with the columns plate, vin, year, make, model, colour, daily, three_day, weekly and press **Add the cars from the file**. We review each car, fill in the rest and add the photos with you.
3. **Cars and prices**: press **Ask for a new price** on a car, enter it and press **Send to CarmaCars**. We approve or decline it and email you. You see your own rate, never what the renter pays. **Withdraw the request** cancels it while it waits.
4. **Availability**: choose the car and the days, then **Block these days**. **Free these days** removes your own block. A day with a booking cannot be blocked: call us.
5. **Rules and insurance**: send each policy with its certificate (**Send the policy**). We verify it and warn you before it ends. Your rules for renters show on the renter''s page only for your cars.
6. **Agreements**: when a renter signs your rental agreement you get an email. Press **Read the agreement**, then **Sign**: initial, tick the consents and draw your signature. You see your own cars'' bookings only, never the renter''s documents.

> Tip: Your insurance covers your cars. We remind you before it expires: send us the new certificate and we record the new expiry.

> Good to know: Every agreement is signed on screen, with the e-signature. A copy signed on paper is not accepted.
', 'For partner rental companies', 'The partner desk, the partner agreement, statements and payouts.',
  'A partner rental company uses this same portal. CarmaCars rents out your cars, keeps its commission and pays you the rest each month.

## Your partner portal

1. Home shows your partner number, our commission and your cars. CarmaCars adds your cars once we agree which ones join.
2. Cars shows each car and, on its Bookings tab, its rentals. There are no program fees, so Money has no Invoices tab.
3. Statements and Payouts: a statement for each month and the payment of your share.

## Sign the partner agreement

Press **Check and sign** on Home, or open **Documents** > **Partner agreement**.

1. Check the key values at the top: who signs, your address, our commission, your insurance and your cars. The agreement is filled in from your partner record; open it to read it in full.
2. Something wrong? Tell us before you sign and we fix it.
3. Press **Sign**. Type your full name, as on your ID, and draw your signature in the box. CarmaCars countersigns at once and the signed copy is in Documents.

## Partner desk

**Partner desk** in the menu holds your cars and prices, availability, rules and insurance, and the agreements to sign.

1. Invited by a link? Open it, check your company name, enter your name, phone and sign-in email and press **Register**. We email a sign-in link: open it and choose a password. The link works once and expires.
2. Press **Add a car**: the plate or VIN, the year, make, model and your price a day. Many cars? Upload a spreadsheet (CSV) with the columns plate, vin, year, make, model, colour, daily, three_day, weekly and press **Add the cars from the file**. We review each car, fill in the rest and add the photos with you.
3. **Cars and prices**: press **Ask for a new price** on a car, enter it and press **Send to CarmaCars**. We approve or decline it and email you. You see your own rate, never what the renter pays. **Withdraw the request** cancels it while it waits.
4. **Availability**: choose the car and the days, then **Block these days**. **Free these days** removes your own block. A day with a booking cannot be blocked: call us.
5. **Rules and insurance**: send each policy with its certificate (**Send the policy**). We verify it and warn you before it ends. Your rules for renters show on the renter''s page only for your cars.
6. **Files and availability**: say how you keep track of which cars are free (a calendar link, a spreadsheet, your fleet software, a phone number or an email) and press **Save**. Paste your VINs, or choose a CSV or text file, and press **Save the list**; a new list replaces the old one. Send your own rental agreement with **Send the agreement**. We see all three on your partner page.
7. **Agreements**: when a renter signs your rental agreement you get an email. Press **Read the agreement**, then **Sign**: initial, tick the consents and draw your signature. You see your own cars'' bookings only, never the renter''s documents.

> Tip: Your insurance covers your cars. We remind you before it expires: send us the new certificate and we record the new expiry.

> Good to know: Every agreement is signed on screen, with the e-signature. A copy signed on paper is not accepted.
',
  '<p class="gd-p">A partner rental company uses this same portal. CarmaCars rents out your cars, keeps its commission and pays you the rest each month.</p><section class="gd-task" id="for-partner-rental-companies-your-partner-portal" data-gd-task><h2 class="gd-h2">Your partner portal</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Home shows your partner number, our commission and your cars. CarmaCars adds your cars once we agree which ones join.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Cars shows each car and, on its Bookings tab, its rentals. There are no program fees, so Money has no Invoices tab.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Statements and Payouts: a statement for each month and the payment of your share.</div></li></ol></div></section><section class="gd-task" id="for-partner-rental-companies-sign-the-partner-agreement" data-gd-task><h2 class="gd-h2">Sign the partner agreement</h2><p class="gd-p">Press <b class="gd-ui">Check and sign</b> on Home, or open <b class="gd-ui">Documents</b> &gt; <b class="gd-ui">Partner agreement</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Check the key values at the top: who signs, your address, our commission, your insurance and your cars. The agreement is filled in from your partner record; open it to read it in full.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Something wrong? Tell us before you sign and we fix it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Sign</b>. Type your full name, as on your ID, and draw your signature in the box. CarmaCars countersigns at once and the signed copy is in Documents.</div></li></ol></div></section><section class="gd-task" id="for-partner-rental-companies-partner-desk" data-gd-task><h2 class="gd-h2">Partner desk</h2><p class="gd-p"><b class="gd-ui">Partner desk</b> in the menu holds your cars and prices, availability, rules and insurance, and the agreements to sign.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Invited by a link? Open it, check your company name, enter your name, phone and sign-in email and press <b class="gd-ui">Register</b>. We email a sign-in link: open it and choose a password. The link works once and expires.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Add a car</b>: the plate or VIN, the year, make, model and your price a day. Many cars? Upload a spreadsheet (CSV) with the columns plate, vin, year, make, model, colour, daily, three_day, weekly and press <b class="gd-ui">Add the cars from the file</b>. We review each car, fill in the rest and add the photos with you.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Cars and prices</b>: press <b class="gd-ui">Ask for a new price</b> on a car, enter it and press <b class="gd-ui">Send to CarmaCars</b>. We approve or decline it and email you. You see your own rate, never what the renter pays. <b class="gd-ui">Withdraw the request</b> cancels it while it waits.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Availability</b>: choose the car and the days, then <b class="gd-ui">Block these days</b>. <b class="gd-ui">Free these days</b> removes your own block. A day with a booking cannot be blocked: call us.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Rules and insurance</b>: send each policy with its certificate (<b class="gd-ui">Send the policy</b>). We verify it and warn you before it ends. Your rules for renters show on the renter&#39;s page only for your cars.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Files and availability</b>: say how you keep track of which cars are free (a calendar link, a spreadsheet, your fleet software, a phone number or an email) and press <b class="gd-ui">Save</b>. Paste your VINs, or choose a CSV or text file, and press <b class="gd-ui">Save the list</b>; a new list replaces the old one. Send your own rental agreement with <b class="gd-ui">Send the agreement</b>. We see all three on your partner page.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Agreements</b>: when a renter signs your rental agreement you get an email. Press <b class="gd-ui">Read the agreement</b>, then <b class="gd-ui">Sign</b>: initial, tick the consents and draw your signature. You see your own cars&#39; bookings only, never the renter&#39;s documents.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Your insurance covers your cars. We remind you before it expires: send us the new certificate and we record the new expiry.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Every agreement is signed on screen, with the e-signature. A copy signed on paper is not accepted.</div></aside></section>');
-- GUIDES 7365 END
