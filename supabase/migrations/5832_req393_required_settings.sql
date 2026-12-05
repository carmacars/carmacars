-- REQ-393 (5832): every setting the site cannot run without is filled in, or the Admin Settings page lists it.
--   1. app.required_settings(): the list of required Program settings, each with a label, the page that holds it and
--      whether it is filled in. The list is data in one place; a test reads every row.
--   2. app.site_setup_problems() (the "Setup checklist" at the top of Admin > Settings and on Admin > Today) also lists
--      each required setting that is empty, with a link to the page that holds it.
--   3. The e-Transfer address the owner gave (rent@carmacars.ca) is filled in where it is empty. No other value is
--      invented: the privacy officer, the company contact details and the signing officer are listed until the owner
--      or an Admin types them.
-- Nothing here is a new setting: each key is an existing Program setting an Admin edits on the Settings page.

update program_settings set e_transfer_email = 'rent@carmacars.ca' where nullif(btrim(e_transfer_email), '') is null;
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create function app.required_settings()
returns table (setting_key text, label text, href text, is_set boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select to_jsonb(app.settings()) as j),
  need (setting_key, label, href) as (values
    ('company_legal_name',       'The company''s legal name', '/admin/settings/program'),
    ('company_address',          'The company''s mailing address', '/admin/settings/program'),
    ('company_email',            'The company email', '/admin/settings/program'),
    ('company_phone',            'The company phone', '/admin/settings/program'),
    ('company_hst_number',       'The HST number', '/admin/settings/program'),
    ('privacy_officer_name',     'The privacy officer''s name', '/admin/settings/program'),
    ('privacy_officer_email',    'The privacy officer''s email', '/admin/settings/program'),
    ('signing_officer_name',     'The signing officer''s name', '/admin/settings/program'),
    ('signing_officer_title',    'The signing officer''s title', '/admin/settings/program'),
    ('e_transfer_email',         'The e-Transfer address renters pay to', '/admin/settings/program'),
    ('bs_billing_name',          'The name insurer invoices are issued as', '/admin/settings/program'),
    ('delivery_origin_address',  'The delivery origin and pickup address', '/admin/settings/airports'),
    ('company_latitude',         'The delivery origin''s latitude', '/admin/settings/airports'),
    ('company_longitude',        'The delivery origin''s longitude', '/admin/settings/airports'))
  select n.setting_key, n.label, n.href, nullif(btrim(coalesce(s.j ->> n.setting_key, '')), '') is not null
    from need n cross join s order by n.setting_key
$$;

alter function app.site_setup_problems() rename to site_setup_problems_pre5832;
create function app.site_setup_problems() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with old as (select coalesce(app.site_setup_problems_pre5832(), '[]'::jsonb) as j)
  select old.j || coalesce((
    select jsonb_agg(jsonb_build_object('field', r.setting_key, 'blocks', null, 'href', r.href,
             'message', format('%s is empty. Type it in Settings (a required setting)', r.label)) order by r.setting_key)
      from app.required_settings() r
     where not r.is_set
       -- a setting the earlier checklist already names (the HST number, for one) is listed once
       and not exists (select 1 from jsonb_array_elements(old.j) x where x ->> 'field' = r.setting_key)), '[]'::jsonb)
    from old
$$;

-- grants: the new wrapper takes the old one's, and the list is for the server only
do $$
declare g text;
begin
  execute 'revoke all on function app.site_setup_problems() from public';
  execute 'revoke all on function app.required_settings() from public';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    execute format('revoke all on function app.site_setup_problems() from %I', g);
    execute format('revoke all on function app.required_settings() from %I', g);
    if has_function_privilege(g, 'app.site_setup_problems_pre5832()', 'execute') then execute format('grant execute on function app.site_setup_problems() to %I', g); end if;
  end loop;
  execute 'grant execute on function app.required_settings() to service_role';
end $$;
