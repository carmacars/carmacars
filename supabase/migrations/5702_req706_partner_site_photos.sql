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
update partners set site_url = 'https://www.saugacityrentals.ca', site_kind = 'static' where lower(business_name) = 'sauga city rentals' and site_kind is null;

-- Sauga City's photos: the file of each car on its fleet page (the page names /images/<car>.jpg)
insert into partner_photo_sources (vehicle_id, url)
select v.id, 'https://www.saugacityrentals.ca/images/' || m.file
  from (values ('Lamborghini Urus', 'urus.jpg'), ('Lamborghini Huracan STO', 'huracan-sto.jpg'), ('GMC Yukon', 'yukon.jpg'),
               ('Audi A6', 'a6.jpg'), ('Porsche Boxster', 'boxster.jpg')) m(sheet, file)
  join vehicles v on lower(v.partner_sheet_name) = lower(m.sheet)
  join partners p on p.id = v.partner_id and lower(p.business_name) = 'sauga city rentals'
on conflict do nothing;
