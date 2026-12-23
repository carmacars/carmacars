-- 7421 (REQ-795, REQ-1277): a new academy section never takes the portal from staff who had finished.
--
-- 7393 added r1277-check-the-records to every path without the rows of 6230, so staff who had finished counted as not
-- onboarded again: their portal closed and a field job could not be given to them (Dec 23).
--   1. app.academy_grandfather(slug): the rule of 6230 in one place. An approved person who has passed every other section
--      of their paths does not need it. Everyone else takes it. The lesson and quiz stay open.
--   2. It runs for r1277-check-the-records, and onboarding is worked out again for everyone.
-- scripts/check-migrations.mjs refuses a later migration that adds a section to a path without this call.
create function app.academy_grandfather(p_slug text) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_section academy_sections;
  n integer;
begin
  select * into v_section from academy_sections where slug = p_slug;
  if v_section.id is null then raise exception 'No academy section %', p_slug using errcode = 'P0002'; end if;
  insert into academy_grandfathered (user_id, section_id)
  select sp.user_id, v_section.id
    from staff_profiles sp
   where sp.onboarding_approved_at is not null
     and exists (select 1 from academy_path_sections p where p.section_id = v_section.id and p.path_code = any (app.academy_paths_of(sp.user_id)))
     and not exists (
       select 1 from academy_path_sections ps
        where ps.path_code = any (app.academy_paths_of(sp.user_id)) and ps.section_id <> v_section.id
          and not (ps.path_code in ('sales_in_person', 'sales_remote') and sp.sales_opt_in_at is not null)
          and not app.academy_passed(sp.user_id, ps.section_id))
  on conflict do nothing;
  get diagnostics n = row_count;
  perform app.staff_onboarding_refresh_all();
  return n;
end $$;
revoke all on function app.academy_grandfather(text) from public, anon, authenticated;
grant execute on function app.academy_grandfather(text) to service_role;
comment on function app.academy_grandfather(text) is 'REQ-795 (7421): call it in the migration that adds a section to a path. Approved staff who passed every other section do not need it.';

select app.academy_grandfather('r1277-check-the-records');
