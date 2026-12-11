-- 6444 (REQ-912; owner Dec 7 2026): "The search doesn't show everything, like for example owners."
-- Admin > Search (app.admin_search, 0054, 0079) listed only owners of kind 'program' and matched only the legal name, email,
-- corporation name and phone. Now:
--   * Owners: every kind (program, partner, company), also by first and last name, by the name of an application's number, and
--     the kind is shown when it is not a program owner.
--   * New groups: Leads (name, email, phone, what they wrote), Staff (name, email), Investors (name, email, phone) and
--     Applications (OA-number). Each links to its own page.
-- app.admin_search is wrapped: the older groups (bookings, cars, partners, renters) are the earlier function's, unchanged.
-- SCHEMA_MARKER 6444.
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

alter function app.admin_search(uuid, text) rename to admin_search_pre6444;
create function app.admin_search(p_admin uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.admin_search_pre6444(p_admin, p_q);
  q text := btrim(coalesce(p_q, ''));
  l text;
  d text;
  v_groups jsonb;
begin
  if length(q) < 2 then return v; end if;
  l := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  d := nullif(regexp_replace(q, '\D', '', 'g'), '');
  select coalesce(jsonb_agg(g), '[]'::jsonb) into v_groups from jsonb_array_elements(v -> 'groups') g where g ->> 'key' <> 'owners';
  v_groups := jsonb_build_array(
    jsonb_build_object('key', 'owners', 'label', 'Owners', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', o.legal_name, 'sub', concat_ws(' · ', o.email, o.phone, o.status, case when o.kind <> 'program' then o.kind end), 'href', '/admin/owners/' || o.id) x
          from owners o
         where lower(o.legal_name) like l or lower(concat_ws(' ', o.first_name, o.last_name)) like l or lower(coalesce(o.email, '')) like l
            or lower(coalesce(o.corporation_name, '')) like l or regexp_replace(coalesce(o.phone, ''), '\D', '', 'g') like '%' || d || '%'
         order by o.created_at desc limit 8) s), '[]'::jsonb)))
    || v_groups
    || jsonb_build_array(
    jsonb_build_object('key', 'applications', 'label', 'Owner applications', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', a.application_number, 'sub', concat_ws(' · ', o.legal_name, a.status), 'href', '/admin/applications/' || a.id) x
          from owner_applications a join owners o on o.id = a.owner_id
         where lower(a.application_number) like l
         order by a.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'leads', 'label', 'Leads', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(nullif(x.name, ''), x.email, x.phone, 'Lead'), 'sub', concat_ws(' · ', x.email, x.phone, x.kind, x.status), 'href', '/admin/sales-leads/' || x.id) x
          from leads x
         where x.status <> 'spam' and (lower(coalesce(x.name, '')) like l or lower(coalesce(x.email, '')) like l or lower(coalesce(x.message, '')) like l
                                       or regexp_replace(coalesce(x.phone, ''), '\D', '', 'g') like '%' || d || '%')
         order by x.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'staff', 'label', 'Staff', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', u.full_name, 'sub', concat_ws(' · ', u.email, u.status), 'href', '/admin/staff/' || u.id || '/scorecard') x
          from users u join staff_profiles sp on sp.user_id = u.id
         where lower(u.full_name) like l or lower(u.email) like l
         order by u.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'investors', 'label', 'Investors', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', i.legal_name, 'sub', concat_ws(' · ', i.email, i.phone, i.status), 'href', '/admin/investors/' || i.id) x
          from investors i
         where lower(i.legal_name) like l or lower(coalesce(i.email, '')) like l or regexp_replace(coalesce(i.phone, ''), '\D', '', 'g') like '%' || d || '%'
         order by i.created_at desc limit 8) s), '[]'::jsonb)));
  return jsonb_build_object('q', q, 'groups', v_groups);
end $$;
select pg_temp.copy_grants('app.admin_search(uuid, text)'::regprocedure, 'app.admin_search_pre6444(uuid, text)'::regprocedure);
revoke all on function app.admin_search_pre6444(uuid, text) from public, anon, authenticated;
grant execute on function app.admin_search_pre6444(uuid, text) to service_role;
