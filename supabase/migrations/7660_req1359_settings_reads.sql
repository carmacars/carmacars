-- REQ-1359: the settings a program reads say "set" or "not set" for a key, an account number or a licence number, never the value.
-- Admin > Settings shows and changes them as before; the connector's set_setting already refuses these keys.
create or replace function app.setting_value_hidden(p_key text) returns boolean
language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_key, '') ~* '(^|_)(token|secret|password|passwd|credentials?|private_key|api_key|signing_key|access_key|account_number|transit_number|institution_number|licence_number)$'
$$;

-- the same answer with those values replaced, at every depth (a section may hold rows, a row may hold an object)
create or replace function app.settings_without_values(p jsonb) returns jsonb
language plpgsql immutable set search_path = app, pg_temp as $$
begin
  if jsonb_typeof(p) = 'object' then
    return (select coalesce(jsonb_object_agg(e.key, case when app.setting_value_hidden(e.key)
                       then to_jsonb(case when e.value = 'null'::jsonb or e.value = '""'::jsonb then 'not set' else 'set' end)
                     else app.settings_without_values(e.value) end), '{}'::jsonb) from jsonb_each(p) e);
  elsif jsonb_typeof(p) = 'array' then
    return (select coalesce(jsonb_agg(app.settings_without_values(e.value) order by e.n), '[]'::jsonb) from jsonb_array_elements(p) with ordinality e(value, n));
  end if;
  return p;
end $$;
revoke all on function app.setting_value_hidden(text), app.settings_without_values(jsonb) from public, anon, authenticated;
grant execute on function app.setting_value_hidden(text), app.settings_without_values(jsonb) to service_role;

do $$
declare
  d text := pg_get_functiondef('app.api_call_pre1156(text, text, jsonb, text)'::regprocedure);
  v_old constant text := 'v_out := app.door(k.user_id, ''aal2'', ''admin_read'', ''settings'', ''{}''::jsonb);';
begin
  if position(v_old in d) = 0 then raise exception '7660: the text to change was not found'; end if;
  execute replace(d, v_old, 'v_out := app.settings_without_values(app.door(k.user_id, ''aal2'', ''admin_read'', ''settings'', ''{}''::jsonb));');
end $$;
