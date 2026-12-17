-- REQ-837 (Dec 7): the connector's staff_onboarding_status answered all 35 staff, 9 of them test accounts ("Verify ..."), and timed out
-- under database load (REQ-829 / 6212 made the counts cheaper). Like the other list tools it now hides test staff unless include_test is true,
-- which also cuts the per-person work. Admin > Hiring and Admin > Staff are unchanged: only the connector's answer is filtered.
-- No applied migration is edited: api_read is patched from its own definition.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'REQ-837: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_read(uuid, text, jsonb)'::regprocedure,
  $o$'people', app.staff_onboarding_list(p_by, '{}'::jsonb),$o$,
  $n$'people', (select coalesce(jsonb_agg(x order by o), '[]'::jsonb)
                   from jsonb_array_elements(app.staff_onboarding_list(p_by, '{}'::jsonb)) with ordinality t(x, o)
                  where coalesce((a ->> 'include_test')::boolean, false) or not app.staff_is_test((x ->> 'user_id')::uuid)),$n$);
