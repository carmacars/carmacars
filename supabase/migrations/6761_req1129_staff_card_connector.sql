-- 6761 (REQ-1129): the connector for field staff cards. list_staff_cards (read) shows who has a card, whether it is on and why;
-- staff_card_switch (write, preview then confirm) switches a card on for a time, freezes it, or closes it, exactly as the Admin page
-- does (app.staff_card_do, 6760). One api_call layer, the same shape as 6520's. SCHEMA_MARKER 6761.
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

-- the live card of a person given by id, email or name
create function app.staff_card_find(p_person text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select c.id from staff_cards c join users u on u.id = c.user_id
   where c.state <> 'closed' and (u.id::text = p_person or lower(u.email) = lower(btrim(p_person)) or lower(u.full_name) = lower(btrim(p_person)))
   order by c.created_at desc limit 1
$$;
revoke all on function app.staff_card_find(text) from public, anon, authenticated;
grant execute on function app.staff_card_find(text) to service_role;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6761;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_plan jsonb;
  v_result jsonb;
  v_id uuid;
  v_act text;
  c staff_cards;
begin
  if p_tool not in ('list_staff_cards', 'staff_card_switch') then return app.api_call_pre6761(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, case when p_tool = 'list_staff_cards' then 'admin:read' else 'admin:write' end, p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if p_tool = 'list_staff_cards' then
      v_result := app.staff_cards_list(k.user_id, '{}'::jsonb);
    else
      v_id := app.staff_card_find(v_args ->> 'person');
      if v_id is null then raise exception 'That person has no live field staff card' using errcode = 'P0002'; end if;
      v_act := case when coalesce((v_args ->> 'close')::boolean, false) then 'close' when coalesce((v_args ->> 'on')::boolean, false) then 'on' else 'off' end;
      select * into c from staff_cards where id = v_id;
      if not v_confirm then
        v_plan := jsonb_build_object('person', (select coalesce(full_name, email) from users where id = c.user_id), 'before', jsonb_build_object('state', c.state, 'is_on', c.is_on),
          'will_do', case v_act when 'on' then format('Switch the card on for %s minutes with a spend limit of %s (it freezes again by itself). Airwallex changes within a minute.',
                                  least(coalesce((v_args ->> 'minutes')::integer, 240), 1440), app.fmt_money(coalesce(nullif((v_args ->> 'limit_cents')::integer, 0), (app.settings()).field_cards_limit_cents)))
                              when 'off' then 'Freeze the card now and cancel any manual switch-on. It still switches on by itself when the person is on a job.'
                              else 'Close the card for good. It cannot be opened again.' end);
        insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, v_plan, null) returning * into pv;
        v_result := v_plan || jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes',
          'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
      else
        select * into pv from api_previews where id = nullif(a ->> 'preview_id', '')::uuid for update;
        if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
        if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
        if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
        if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
        update api_previews set used_at = now() where id = pv.id;
        v_result := jsonb_build_object('done', true, 'result', app.staff_card_do(k.user_id, jsonb_build_object('act', v_act, 'id', v_id, 'minutes', v_args -> 'minutes', 'limit_cents', v_args -> 'limit_cents')));
      end if;
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when v_confirm or p_tool = 'list_staff_cards' then p_tool else p_tool || ':preview' end, coalesce(v_args ->> 'person', p_tool), v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre6761(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre6761(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.api_call_pre6761(text, text, jsonb, text) to service_role;
