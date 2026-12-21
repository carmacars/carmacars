-- 6230 (REQ-795, hotfix Dec 6): the sections train 3 added to every path (6000: r782-*, 6070: r795-*) held staff who had already
-- finished their path (a Field person at 24/24 was held again): for Field, customer service, Fleet and Finance every section
-- opens the portal. A section added to a path is required for people who have not finished it and is passed by itself for
-- everyone who had finished the rest of their path before it was added (grandfathered). No applied migration is edited:
-- academy_passed is wrapped (renamed _pre6230).
--   1. academy_grandfathered (user, section): the sections a person does not need to pass.
--   2. The people who have passed every other section of their paths today get every r782-* and r795-* section of their paths.
--   3. app.academy_passed is also true for a grandfathered pair. The lessons and quiz stay open and a pass still counts.
-- New hires and people partway through their path get no row: they take the sections.
set local check_function_bodies = off;

create table if not exists academy_grandfathered (
  user_id    uuid not null references users (id) on delete cascade,
  section_id uuid not null references academy_sections (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, section_id)
);
comment on table academy_grandfathered is 'REQ-795 (6230): sections a person need not pass because they had finished the rest of their path before the section was added.';
create index if not exists academy_grandfathered_section on academy_grandfathered (section_id);
alter table academy_grandfathered enable row level security;
create trigger audit_academy_grandfathered after insert or update or delete on academy_grandfathered for each row execute function app.audit_row();
revoke all on academy_grandfathered from public, anon, authenticated;
grant all on academy_grandfathered to service_role;
create policy admin_all on academy_grandfathered for all to authenticated using (app.is_admin()) with check (app.is_admin());

insert into academy_grandfathered (user_id, section_id)
select u.user_id, ns.id
  from (select sp.user_id from staff_profiles sp) u
  join academy_sections ns on ns.slug like 'r782-%' or ns.slug like 'r795-%'
 where exists (select 1 from academy_path_sections p where p.section_id = ns.id and p.path_code = any (app.academy_paths_of(u.user_id)))
   and not exists (
     select 1 from academy_path_sections ps join academy_sections s on s.id = ps.section_id
      where ps.path_code = any (app.academy_paths_of(u.user_id))
        and s.slug not like 'r782-%' and s.slug not like 'r795-%'
        and not (ps.path_code in ('sales_in_person', 'sales_remote')
                 and exists (select 1 from staff_profiles sp where sp.user_id = u.user_id and sp.sales_opt_in_at is not null))
        and not app.academy_passed(u.user_id, ps.section_id))
on conflict do nothing;

alter function app.academy_passed(uuid, uuid) rename to academy_passed_pre6230;
create function app.academy_passed(p_user uuid, p_section uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.academy_passed_pre6230(p_user, p_section)
      or exists (select 1 from academy_grandfathered g where g.user_id = p_user and g.section_id = p_section)
$$;
revoke all on function app.academy_passed(uuid, uuid) from public, anon, authenticated;
do $$ declare g text; begin
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.academy_passed_pre6230(uuid, uuid)', 'execute') then execute format('grant execute on function app.academy_passed(uuid, uuid) to %I', g); end if;
  end loop;
end $$;
