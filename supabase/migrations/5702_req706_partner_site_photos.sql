-- 5702: partner websites feed cars and photos (REQ-706, the owner, Dec 4 3:31 PM: "Include all of their collections. and use their photos").
--   A partner row may name its website (site_url) and how to read it (site_kind):
--     'shopify'  01 Motors' store: the server reads /products.json and the collections once a day, adds the cars not on file (same add
--                path as the price sheet, app.partner_fleet_import_0093) and copies each car's photos into the public bucket.
--     'static'   a site with no feed (Sauga City Rentals): staff-listed photo addresses (partner_photo_sources) are copied the same way.
--   A partner car's photos are copied only while it has no photo of its own (the rule of the CRM link, 0147), and each address once
--   (partner_crm_photos.url_hash). The job is the CRM job: server_jobs_due 'crm' is true while a site is due. Nothing here is public:
--   every function is for the server only.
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
  add column if not exists site_url text check (site_url ~ '^https://[^[:space:]]+$'),
  add column if not exists site_kind text check (site_kind in ('shopify', 'static')),
  add column if not exists site_synced_at timestamptz;
comment on column partners.site_url is '5702: the partner''s website; its cars and photos are read from it when site_kind is set';
comment on column partners.site_kind is '5702: shopify (read its products.json) or static (the photo addresses staff list in partner_photo_sources)';
comment on column partners.site_synced_at is '5702: when the website was last read to the end; the job reads it again a day later';

create table partner_photo_sources (
  vehicle_id uuid not null references vehicles (id) on delete cascade,
  url        text not null check (url ~ '^https://[^[:space:]]+$'),
  created_at timestamptz not null default now(),
  primary key (vehicle_id, url)
);
comment on table partner_photo_sources is '5702: photo addresses of a partner car on a site with no feed (site_kind static); the server copies them into the public bucket';
alter table partner_photo_sources enable row level security;
create policy admin_all on partner_photo_sources for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on partner_photo_sources from anon;
create trigger audit_partner_photo_sources after insert or update or delete on partner_photo_sources for each row execute function app.audit_row();

-- ---------------------------------------------------------------- the server's functions
create function public.server_partner_sites_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.business_name, 'site_url', p.site_url, 'kind', p.site_kind)
                            order by p.site_synced_at nulls first), '[]'::jsonb)
    from partners p
   where p.site_kind is not null and p.site_url is not null and p.status <> 'ended'
     and (p.site_synced_at is null or p.site_synced_at < now() - interval '1 day')
$$;

create function public.server_partner_site_vehicles(p_partner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'sheet', v.partner_sheet_name, 'name', app.vehicle_name(v.id))), '[]'::jsonb)
    from vehicles v where v.partner_id = p_partner and v.supply_type = 'partner' and v.retired_at is null
$$;

-- p: {partner, cars: [the rows partner_fleet_import_0093 takes]}. A car already on file (by sheet name) is kept. Returns [{sheet, id}].
create function public.server_partner_site_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners;
begin
  select * into pr from partners where id = (p ->> 'partner')::uuid and site_kind is not null;
  if pr.id is null then raise exception 'Not a partner with a website' using errcode = '22023'; end if;
  perform app.partner_fleet_import_0093(jsonb_build_object('partner', jsonb_build_object('business_name', pr.business_name), 'cars', coalesce(p -> 'cars', '[]'::jsonb)));
  update partner_rates r set source = 'The partner''s website ' || pr.site_url || ' (migration 5702)'
    from vehicles v
   where v.id = r.vehicle_id and v.partner_id = pr.id and r.source like '%migration 0093%' and v.created_at > now() - interval '5 minutes'
     and lower(v.partner_sheet_name) in (select lower(c ->> 'sheet') from jsonb_array_elements(coalesce(p -> 'cars', '[]'::jsonb)) c);
  return coalesce((select jsonb_agg(jsonb_build_object('sheet', v.partner_sheet_name, 'id', v.id))
                     from vehicles v where v.partner_id = pr.id
                      and lower(v.partner_sheet_name) in (select lower(c ->> 'sheet') from jsonb_array_elements(coalesce(p -> 'cars', '[]'::jsonb)) c)), '[]'::jsonb);
end $$;

-- p: [{vehicle_id, urls}] from the site (may be empty). Adds the staff-listed addresses, and returns [{vehicle_id, urls}] still to copy: only a
-- partner car with no photo of its own, only addresses not copied before, at most 8 a car, in the order given.
create function public.server_partner_photo_todo(p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with given as (
    select (e ->> 'vehicle_id')::uuid as vid, u.url, u.n::bigint as n
      from jsonb_array_elements(coalesce(p, '[]'::jsonb)) e, jsonb_array_elements_text(e -> 'urls') with ordinality u(url, n)
     where u.url ~ '^https://[^[:space:]]+$'),
  listed as (select s.vehicle_id as vid, s.url, 1000 + row_number() over (order by s.created_at, s.url) as n from partner_photo_sources s),
  every as (select vid, url, min(n) as n from (select * from given union all select * from listed) a group by vid, url),
  todo as (
    select e.vid, e.url, e.n, row_number() over (partition by e.vid order by e.n) as k
      from every e join vehicles v on v.id = e.vid and v.supply_type = 'partner' and v.retired_at is null
     where not exists (select 1 from vehicle_photos ph where ph.vehicle_id = e.vid and ph.replaced_at is null and ph.status <> 'rejected'
                          and not exists (select 1 from partner_crm_photos x where x.photo_id = ph.id))
       and not exists (select 1 from partner_crm_photos x where x.vehicle_id = e.vid and x.url_hash = md5(e.url)))
  select coalesce(jsonb_agg(jsonb_build_object('vehicle_id', t.vid, 'urls', t.urls)), '[]'::jsonb)
    from (select vid, jsonb_agg(url order by n) as urls from todo where k <= 8 group by vid) t
$$;

create function public.server_partner_site_done(p_partner uuid) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update partners set site_synced_at = now() where id = p_partner and site_kind is not null
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('server_partner_sites_due', 'server_partner_site_vehicles', 'server_partner_site_add', 'server_partner_photo_todo', 'server_partner_site_done') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- the CRM job also runs while a website is due
alter function app.server_jobs_due() rename to server_jobs_due_pre5702;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre5702();
begin
  if coalesce((v ->> 'crm')::boolean, false) then return v; end if;
  return v || jsonb_build_object('crm', jsonb_array_length(public.server_partner_sites_due()) > 0);
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre5702()'::regprocedure);

-- ---------------------------------------------------------------- the two partners
update partners set site_url = 'https://01motorsgta.ca', site_kind = 'shopify' where lower(business_name) = '01 motors' and site_kind is null;
update partners set site_url = 'https://saugacityrentals.com', site_kind = 'static' where lower(business_name) = 'sauga city rentals' and site_kind is null;

-- Sauga City's photos: every photo on each car's page (its public car-images storage, read Dec 5 2026), on the car on file the site car is (5701)
insert into partner_photo_sources (vehicle_id, url)
select m.vehicle_id, 'https://uvjvaayrunjybgrvixss.supabase.co/storage/v1/object/public/car-images/' || x.file
  from (values
('GLE 63', '403a2999-8534-451f-92ca-dae928a3f6c7.jpeg'),
('GLE 63', 'f36e2fac-5fad-4be1-81eb-6c2b1aaf42f7.jpeg'),
('GLE 63', 'df9b59b2-3632-42a1-a82a-87310d70e08d.jpeg'),
('Porsche turbo s', '56d04266-ddce-402a-9628-9b26ab3fec09.jpeg'),
('Porsche turbo s', 'cae2ff7d-fbb7-4f6d-a05e-6355d55e46eb.jpeg'),
('Porsche turbo s', '86cf8436-b0de-4cdb-90da-a7092b941909.jpeg'),
('Audi R8', '810b6747-a50d-4155-b8ee-a454c1f2e4e2.jpeg'),
('Audi R8', '927c7f80-a4e0-4cad-8068-87703cba74aa.jpeg'),
('Audi R8', '7ff7bd11-b243-40aa-9686-2a0f05ed4217.jpeg'),
('Audi R8', '9fba1d3e-4a42-477d-ab2d-c16ecb26c591.jpeg'),
('Audi R8', '16012243-1b8d-4bcf-be67-c9c393e11d5b.jpeg'),
('Audi R8', 'ebc3df1a-1857-47de-8aea-35f28dd8ccf3.jpeg'),
('Audi R8', '689f79ac-bd64-45c4-997f-a993b96772c5.jpeg'),
('Audi R8', 'a343e637-d7fb-4ba5-8354-1784a95620dd.jpeg'),
('BMW X4', 'f80921d9-d56f-444e-bf16-b6d4343a8f41.jpeg'),
('BMW X4', '83e56b9d-5218-4860-901c-78aa1f6a7f51.jpeg'),
('BMW X4', 'c5dc9355-1214-43e0-980d-8d2d316f40a5.jpeg'),
('BMW X4', 'eacad801-42e7-47c2-93d6-d51d5b96b063.jpeg'),
('BMW X4', '6a7cbae7-86ee-4a16-8aba-18c4091df938.jpeg'),
('BMW X4', '2f0ca7d5-e217-4a00-bc6d-b7df0d185447.jpeg'),
('BMW X4', 'cb66e12b-c645-4a9a-929d-5314372e8db6.jpeg'),
('Gwagon', '955fe8b3-3b66-4747-9c85-9f37f4ee0586.jpg'),
('Gwagon', 'b94999e6-278f-4d27-8008-88569f87116e.jpg'),
('Gwagon', 'ecc121ee-3ac6-4c0b-a474-53339bd785e7.jpg'),
('Gwagon', '66226f7e-ce14-44d9-a53d-6f4ca843ed62.jpg'),
('Gwagon', '2f0b8e2b-80ca-4d21-847b-b4de095bbd96.jpg'),
('Gwagon', 'eb5baa2a-723a-4424-9cd3-e1a0e6a2b84a.jpg'),
('Gwagon', '94baa360-5c27-484c-b4af-18d709780022.jpg'),
('Gwagon', 'cc428689-ab95-44c7-b712-27fa3dee7c86.jpg'),
('Lamborghini Urus', 'f55c3305-093b-485f-bf17-67a76836b347.jpeg'),
('Lamborghini Urus', '28963fd7-352d-42b5-86c1-9d290a2bf254.jpeg'),
('Lamborghini Urus', '8362819a-c9b2-4b9e-855a-f75e3b5fb4a0.jpeg'),
('Lamborghini Urus', 'b11b5afd-7c0b-4ed4-86fa-6d5102c0e019.jpeg'),
('Lamborghini Urus', '52284193-98ff-4ae3-839f-14ce864eef2f.jpeg'),
('Lamborghini Urus', '8f6a31ef-44d5-46ed-b69f-16854d17f379.jpeg'),
('Lamborghini Urus', '7a799736-220d-4355-8398-c7fcd5dee54c.jpeg'),
('Audi R8 V10 (2017)', '7ad4b94f-bdcc-4c32-951e-11ee6c5c2658.webp'),
('Audi R8 V10 (2017)', 'd7b25159-fdef-46de-943c-a26421195ab7.webp'),
('Audi R8 V10 (2017)', '3c43b5dc-4fee-4069-8b1e-ed1f30714a65.webp'),
('Audi R8 V10 (2017)', '6f41bc26-847b-47a2-ae9d-90cca305bd8b.webp'),
('Audi R8 V10 (2017)', '4032713f-cb16-49da-99c6-50ffb21da809.webp'),
('Audi R8 V10 (2017)', 'd2555964-0d7e-437f-b82b-053b1c0c27e5.webp'),
('Audi R8 V10 (2017)', '27022cac-5a44-4da0-8771-c1ecc8952c12.webp'),
('Audi R8 V10 (2017)', '1f763a91-9308-41fc-9370-32fa8f4f7688.webp'),
('Audi R8 V10 (2017)', 'f2c41e36-7e98-447b-ac2e-fb9153f69a18.webp'),
('Audi R8 V10 (2017)', 'c3e7ca76-2c25-4ea2-925e-dc14a9459697.webp'),
('Audi R8 V10 (2017)', '6d8e35e4-f56a-4910-b253-3dfcdf8bbecf.webp'),
('Audi R8 V10 (2017)', '69516ecf-9154-45ea-b586-94d2e3ffd1ce.webp'),
('Rolls-Royce Phantom', '2b56ae36-3532-4b09-a304-6fad781632f0.webp'),
('Rolls-Royce Phantom', '3d87adf8-7cbb-449c-8bc9-a432389a41c5.webp'),
('Rolls-Royce Phantom', '8b27e1b3-2f44-4ae9-9e06-5b22c312bc02.webp'),
('Rolls-Royce Phantom', '102fe7b7-ecc1-4005-ba86-15c1fec0ab48.webp'),
('Rolls-Royce Phantom', 'f8095426-bcef-4f18-8966-2b3570ad509f.webp'),
('Rolls-Royce Phantom', 'b0cf4016-5289-4c4d-8cb5-988fe7bff077.webp'),
('Rolls-Royce Phantom', '57486cb8-1910-4311-bdf7-6cc9ce36dbfb.webp'),
('Rolls-Royce Phantom', '0f50e2d1-ee66-4a17-adb0-092d74648215.webp'),
('Rolls-Royce Phantom', '0c1daab0-b29d-44af-98fe-5f346cd64dfd.webp'),
('Rolls-Royce Phantom', 'fcab903e-7ed3-476c-b2cb-e773d959a8e6.webp'),
('Rolls-Royce Phantom', '977eb7da-a61e-491b-9ec9-5fd68403e284.webp'),
('Rolls-Royce Culling Black Badge', '80127aaf-51f3-4a0d-8c26-ae8b87ea3b0b.webp'),
('Rolls-Royce Culling Black Badge', '0d86a7f4-5f52-4897-9521-79c70615ee40.webp'),
('Rolls-Royce Culling Black Badge', 'e3173c57-8a29-4835-a421-c7f0d076014c.webp'),
('Rolls-Royce Culling Black Badge', '96065fb0-5760-43c4-a6f7-492a949590ef.webp'),
('Rolls-Royce Culling Black Badge', '789c4ab8-5a0a-45f7-935e-d15d759c4c6f.webp'),
('Rolls-Royce Culling Black Badge', 'ae415f64-82dd-4960-9b2a-3de1eaf63d89.webp'),
('Rolls-Royce Culling Black Badge', '2d497eb6-ec46-48d3-9e15-de581b060543.webp'),
('Rolls-Royce Culling Black Badge', '20578f98-2d1c-443b-9b94-c4529a68d490.webp'),
('Rolls-Royce Culling Black Badge', '925e7452-8909-42a5-965a-a2f9aa3636f0.webp'),
('Rolls-Royce Culling Black Badge', '05e78174-bf22-4f68-86d4-332b0b237369.webp'),
('Lamborghini Urus (Grey)', '26cda810-1db5-41ae-bc1f-4de08581c5ea.webp'),
('Lamborghini Urus (Grey)', 'b4a621e3-a266-40ca-97f6-b18e94fda80e.webp'),
('Lamborghini Urus (Grey)', '6a1f56ee-e181-41ad-982e-d927ac1163e3.webp'),
('Lamborghini Urus (Grey)', 'cb8f87ad-9966-43b4-847a-f40351d69f01.webp'),
('Lamborghini Urus (Grey)', '373cacb0-3cd4-41ae-a671-e7b5e38972a7.webp'),
('Lamborghini Urus (Grey)', 'd0add519-281e-456d-ba6e-47c38698427e.webp'),
('Lamborghini Urus (Grey)', 'd23b87eb-9733-41bf-819e-642125520c20.webp'),
('Lamborghini Urus (White)', '842f0720-2435-42ca-8c15-c00834ad7644.webp'),
('Lamborghini Urus (White)', '0ed42fb2-afc4-4ce9-90d1-f54e61eeca31.webp'),
('Lamborghini Urus (White)', 'b28ee280-8ef7-4249-be98-92b4dab0a47a.webp'),
('Lamborghini Urus (White)', '113a6e05-791a-426a-b19a-3f8a6e8994f4.webp'),
('Lamborghini Urus (White)', '3a287205-2a9d-41f4-9a4b-97adea6b7682.webp'),
('Lamborghini Urus (White)', 'd49cac04-bc2d-4e41-ab4e-07fe2f88665a.webp'),
('Lamborghini Urus (White)', '2bff9b0b-08d4-4c79-8005-da732f51e3c1.webp'),
('Lamborghini Urus (White)', 'bdf2db19-7048-49d0-ae8f-757cfcd02332.webp'),
('Lamborghini Urus (White)', '38c672b2-80fc-4fdf-a296-95642b400fe9.webp'),
('Lamborghini Urus (White)', '47073a4d-ed97-442a-b34d-5d22eec5167c.webp'),
('Lamborghini Urus (White)', 'ac391a71-4a49-4bff-bebd-b2558348b595.webp'),
('Lamborghini Urus (Black)', '927f1d56-13c7-40fd-aac9-1faea7615f93.webp'),
('Lamborghini Urus (Black)', 'ecbc99f3-2f8f-4134-834a-2e236f6e0bad.webp'),
('Lamborghini Urus (Black)', '50424c8f-9079-4cda-8ba5-19ff4ede753e.webp'),
('Lamborghini Urus (Black)', '15740259-6f6a-47e7-9cb5-d8548e5be336.webp'),
('Lamborghini Urus (Black)', 'dcb5bb28-767e-443c-8096-f08ed94fed9c.webp'),
('Lamborghini Urus (Black)', 'bfafcd37-9dcc-4eb4-8625-7a3380ec67d8.webp'),
('Lamborghini Urus (Black)', 'fcb15f17-1d49-473f-9415-e1d59e469362.webp'),
('Lamborghini Urus (Black)', '2a0e0272-f6c2-40c9-bbb5-36dfa7ebb860.webp'),
('Lamborghini Urus (Black)', '98e63118-7214-4572-8ac0-f3dbabf1df33.webp'),
('Lamborghini Urus (Black)', '293e44f0-60b9-4e93-8e97-de0c4df3dcb5.webp'),
('Lamborghini Urus (Black)', '2c3dc9b3-cc6c-435c-8e65-67a6198fdad8.webp'),
('Lamborghini Urus (Black)', 'd614ec69-4b5a-428a-8396-d66201cc5f4a.webp'),
('Lamborghini Urus (Green)', 'a73b428c-5ccf-4d44-979a-9e6aa55a4419.webp'),
('Lamborghini Urus Performante', '2118bbc1-92a9-4078-844d-8fcaaefb12fd.webp'),
('Lamborghini Urus Performante', '34bd2fcb-af21-4f06-8f80-318bf7c039c6.webp'),
('Lamborghini Urus Performante', '47f572ae-6ecf-4e84-8454-d0485a517fe8.webp'),
('Lamborghini Urus Performante', '02465c50-1dcd-4c7b-93b6-9210ba75b180.webp'),
('Lamborghini Urus Performante', '1029dd1f-908c-44f6-87fc-9d55d12c2d5c.webp'),
('Lamborghini Urus Performante', '2985dede-7ba5-4bd8-aeb6-0e0b66db53e7.webp'),
('Lamborghini Urus Performante', '9832b2e1-cdd5-4836-ac08-2e8300ff9280.webp'),
('Lamborghini Urus Performante', 'c20e3cd3-fefb-4d89-9735-6089d6956979.webp'),
('Lamborghini Urus Performante', '0555b693-2a31-4a32-9e7e-39d4fab8269b.webp'),
('Lamborghini Urus Performante', '880add06-41d6-4042-87d1-4241697cdb64.webp'),
('Lamborghini Urus Performante', '421c2528-1991-4efa-90b4-c73ffbd7ccd1.webp'),
('BMW M4 Competition', 'a386e815-48f7-4043-b720-4b16b5a2a064.webp'),
('BMW M4 Competition', '8e7e123a-3a85-42dc-ba22-815e7b196cc5.webp'),
('BMW M4 Competition', '04e8508c-09d9-4a8e-8ec1-0328d8ac437a.webp'),
('BMW M4 Competition', 'ed785aab-690b-479c-86ab-6dfa6e0871bb.webp'),
('BMW M4 Competition', '2e77a0ce-4ec2-4f44-9096-06139e169ab3.webp'),
('BMW M4 Competition', '1cbbeb47-28f5-4752-8d06-8babd8c44298.webp'),
('BMW M4 Competition', '8d4e6938-8ed7-4396-b97d-0232b052132d.webp'),
('BMW M4 Competition', '54d7fbca-555d-4de3-a988-001d2166819b.webp'),
('Porsche Taycan Turbo', '3c1487c9-9785-4cfc-a883-15bc5f9d5ebb.webp'),
('Porsche Taycan Turbo', '2bd3c176-766c-4d84-972d-7eddf8c03ae6.webp'),
('Porsche Taycan Turbo', '867096a9-9df6-4cb0-a47b-b620ce954b24.webp'),
('Porsche Taycan Turbo', '115e7f4e-1e2b-4f92-9e74-82edb8404885.webp'),
('Porsche Taycan Turbo', 'ac3a3639-531d-41df-b47c-ef6613342ae7.webp'),
('Porsche Taycan Turbo', '1ff90591-5d8f-4561-973a-0b3af0c15da4.webp'),
('Porsche Taycan Turbo', 'e88dce66-c1f3-4b53-8aa0-128ba98d4d91.webp'),
('Porsche Taycan Turbo', '7c696d6a-7bbc-4712-b816-3827fb27291c.webp'),
('Porsche Taycan Turbo', '35eb26f4-d165-439c-81cc-154b49c8f68f.webp'),
('Porsche Taycan Turbo', 'f885e79b-e92a-4328-bc36-07b7434c500e.webp'),
('Porsche Taycan Turbo', 'dcff6a52-8529-419e-8db9-e3ba09580596.webp'),
('Porsche Taycan Turbo', 'e335b721-bfab-4100-903f-0c6bde53b15c.webp'),
('Range Rover Sport', 'de4f4840-9718-4976-8055-8ef2df439d86.webp'),
('McLaren 720S (Orange)', '4ccfc036-47cc-4123-80c8-8b40e818a652.jpeg'),
('McLaren 720S (Orange)', 'ee69b78d-cdec-40b9-bcc4-130274666e2c.webp'),
('McLaren 720S (Orange)', '831a2aee-3035-4f9f-bb5b-b05971372aaf.jpeg'),
('McLaren 720S (Orange)', '33b93251-0932-4bb0-b7e2-3679d8ed4173.jpeg'),
('McLaren 720S (Orange)', '8e8f4931-049a-462b-ba51-6a881ab6bf3c.jpeg'),
('McLaren 720S (Orange)', 'c48db022-f4c7-4794-804a-7e061e1a80f3.jpeg'),
('McLaren 720S (Orange)', 'cdbeb917-09ee-443f-9b8c-2a3e71cf2edd.jpeg'),
('Cadillac Escalade (2026)', '7fae7cef-d295-4c6d-b5ae-7c3fd97664a1.webp'),
('Cadillac Escalade (2026)', '8450a391-2e60-4b71-be73-88ba227769d7.webp'),
('Cadillac Escalade (2026)', '48b4e067-79db-4870-ae68-8dd3e34811ef.webp'),
('Cadillac Escalade (2026)', 'a2756360-f38f-4003-b18f-9e0402ecdb1a.webp'),
('Cadillac Escalade (2026)', '1f39ae9a-bd93-4aed-a870-1885f630b67a.webp'),
('Cadillac Escalade (2026)', '8fb7dc7e-9dd8-4f30-aeb1-b17e3c5d8cc6.webp'),
('Cadillac Escalade (2026)', 'f1d968d6-608e-41d2-affa-f9731445ae6a.webp'),
('Chevrolet Corvette Z06', '384b325b-1978-44bd-9691-6c9122bbc577.webp'),
('Chevrolet Corvette Z06', '2d508cc8-f7eb-4fd5-b5de-d735e8acc3ab.webp'),
('Chevrolet Corvette Z06', '13db36e5-96a5-45c7-afd8-706148a4a59e.webp'),
('Chevrolet Corvette Z06', '3f84461c-bdd1-469f-bc31-c5a4de6e2bdd.webp'),
('Chevrolet Corvette Z06', 'b11813f2-3045-4e73-8d4b-57ce3e4a7c64.webp'),
('Chevrolet Corvette Z06', '755be394-6b69-497f-bb4f-5d66a5bf25da.webp'),
('Chevrolet Corvette Z06', 'ecea8782-80da-446a-bfd2-0e2954d4d2fb.webp'),
('Range Rover LWB (Black Gloss)', '9569357d-def8-43c0-b65f-b6996e3ab9a7.webp'),
('Range Rover LWB (Black Gloss)', 'd51357a9-b93c-4266-b7db-dfd90e3f3e1e.webp'),
('Range Rover LWB (Black Gloss)', '18652770-acba-4a34-9072-a52269381bb3.webp'),
('Range Rover LWB (Black Gloss)', '79bd6ac3-1c43-47c6-97ef-ba18a2ae92d9.webp'),
('Range Rover LWB (Black Gloss)', 'f6de5f73-7bcb-40c5-9208-d266cf85278e.webp'),
('Range Rover LWB (Black Gloss)', '606063aa-e311-4b12-bb5d-3f484a244ac9.webp'),
('Range Rover LWB (Black Gloss)', 'ae2a36df-7145-4388-a558-6c74413c8c39.webp'),
('Range Rover LWB (Black Gloss)', 'c0351478-608d-467d-a262-a2ef35f3f9b3.webp'),
('Range Rover LWB (Black Gloss)', '1630c46e-40f9-4e08-a377-74d44b8d469f.webp'),
('Range Rover LWB (Black Gloss)', 'fbfc3f13-ad04-467d-92e4-79f856dd1ec1.webp'),
('Range Rover LWB (Black Gloss)', '05639e79-f6b4-417a-ade7-4cc252579f56.webp'),
('Lamborghini Huracan Evo', '424a3fae-4e62-4dcb-b6ab-ff705cc0846a.webp'),
('Lamborghini Huracan Evo', '4b33de55-a0c7-4ac5-8c4f-2311e44cb6a1.webp'),
('Lamborghini Huracan Evo', '22a55908-d78f-44fd-b5c7-b8bcc80c6212.webp'),
('Lamborghini Huracan Evo', '8db53da9-ad86-4e07-957a-8eed0840d466.webp'),
('Lamborghini Huracan Evo', '469efa9e-0fdd-474b-aa83-ce775066b30e.webp'),
('Lamborghini Huracan Evo', 'b6b87985-628b-4181-afad-768b25ef2068.webp'),
('Lamborghini Huracan Evo', '7910e84b-d40b-46ff-8774-4c72b143f49f.webp'),
('McLaren 570S (Blue)', '6a6383c0-8b6d-4de2-b83c-2884ed9dbf41.webp'),
('McLaren 570S (Blue)', '349698b6-7144-4155-b9d3-6178620724ec.webp'),
('McLaren 570S (Blue)', '24548465-e6a3-448c-9e53-7e6190aeedf0.webp'),
('McLaren 570S (Blue)', '53a74bcc-1451-49b2-b896-4f45848963bc.webp'),
('Porsche 911 GT3RS', '09fb3005-bdb5-49c4-bb15-fc849518944f.webp'),
('Porsche 911 GT3RS', '2e6c6c50-f62e-4838-9dda-b55ec0510375.webp'),
('Porsche 911 GT3RS', '9a5dbdcf-e215-4d6d-b020-1ef43fac0c2e.webp'),
('Porsche 911 GT3RS', '7042fd61-f709-459e-a273-9e8b78a0f236.webp'),
('Porsche 911 GT3RS', '6c4cb8ee-2cb8-463a-bbb9-877f1e3f6166.webp'),
('Porsche 911 GT3RS', 'db18fbff-ec77-4b50-8f30-6cd8bc8dfc46.webp'),
('Porsche 911 GT3RS', '78637137-c351-4046-886e-29368ea32941.webp'),
('C8 corvette convertible', 'ecf8c7fb-6b87-450b-a0aa-c4b5a4fb8f76.jpeg'),
('C8 corvette convertible', '51079805-71fe-4036-8f19-7012fd9a7bcf.jpeg'),
('C8 corvette convertible', 'de6cc049-258b-4e53-b749-7785ebf5a140.jpeg'),
('C8 corvette convertible', '9933084b-3214-4835-9b49-b3593c11feb1.jpeg'),
('C8 corvette convertible', 'a2449701-d215-4ea0-a29b-4448a6089170.jpeg'),
('C8 corvette convertible', '7710f22c-9490-4056-8141-5ec780a6f4dd.jpeg'),
('C8 corvette convertible', 'fc9a8817-923d-4447-b684-378df27bfb0c.jpeg'),
('sprinter', 'ba2a5283-0fbc-4fe7-8244-aad89ab64968.JPG'),
('sprinter', 'c53f868d-595c-408c-9110-10b4d9428a58.JPG'),
('sprinter', '95cd71e2-3ec5-4e50-b14d-e0e56f78df8d.JPG'),
('sprinter', '7a65e9d6-1a5f-4c88-bb37-8493f8a965c2.JPG'),
('sprinter', '600976a1-dba7-4837-b818-a0d8348fa63f.JPG'),
('sprinter', 'dab68a6e-623d-4dba-b3ec-bffa287facfb.JPG'),
('sprinter', 'ff0471c0-b9a6-433c-9a03-84ae89b9b2ab.JPG'),
('Suburban Premier', '93621c63-3b73-4193-8f5c-1202e2a7ff32.JPG'),
('Suburban Premier', 'c13ae7ec-bd9a-439f-849b-8d998004767f.JPG'),
('Suburban Premier', '65092a08-13de-497e-a8a3-22f73bc0a460.JPG'),
('Suburban Premier', 'aad1e00c-87ce-438c-b6e7-2c062a7a9465.JPG'),
('Suburban Premier', 'a4eafcbe-80e9-4c77-9b73-085df196e03a.JPG'),
('Suburban Premier', 'd0d08941-c7eb-497c-b74d-4751263fe3a5.JPG'),
('Suburban Premier', '0194b9c5-8591-4c39-b767-4c77a95989b1.JPG'),
('Mercedes benz S63 convertible', '1f8eba0a-e0f4-4fcc-b80f-426756f46034.JPG'),
('Mercedes benz S63 convertible', 'd5bd80dc-9e06-42e9-a2d3-0f44269dfcbe.JPG'),
('Mercedes benz S63 convertible', 'ad080a68-9d42-49e4-929e-9ac9a1aabf7f.JPG'),
('Mercedes benz S63 convertible', 'bc6b3f71-1ae7-49b4-9bd6-3d9f7fcd9b8a.JPG'),
('Mercedes benz S63 convertible', '4f088581-92af-4b7d-9dfb-590fd206741f.JPG'),
('Mercedes benz S63 convertible', '3b2e3c1a-73a9-48d1-86cb-41828ee6f27c.JPG'),
('Mercedes benz S63 convertible', '67d49e30-8f44-4ca1-9ea0-c36c4b25992a.JPG'),
('Mercedes benz S63 convertible', '658fba77-c7bc-4b2a-8111-71c7e148ec74.JPG'),
('Mercedes benz S63 convertible', 'c4d4b0e6-a517-4fd3-93c2-36f3ed94a3b2.JPG'),
('maybach', '2da0e16a-1f9d-4c9a-826b-5fb9508a5b72.jpg'),
('maybach', '49b5e524-f136-4b5c-aa2d-e1940353bca4.jpg'),
('maybach', 'ace2bc87-8e35-4d51-af1e-6301672c7a46.jpg'),
('maybach', '6c0c9ab1-2df8-4a85-be3c-c65f4fcbd59b.jpg'),
('maybach', '598ec0f3-2a02-40b8-81c0-1301a96b80e6.jpg')) x(sheet, file)
  join partner_site_cars m on lower(m.sheet) = lower(x.sheet)
  join partners p on p.id = m.partner_id and lower(p.business_name) = 'sauga city rentals'
on conflict do nothing;
