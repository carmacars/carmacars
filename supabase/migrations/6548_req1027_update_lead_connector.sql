-- 6548 (REQ-1027, Dec 12): the Admin connector can work a lead. update_lead {lead_id, note?, status?, reason?, handled?, assign_to?}:
--   note      a note logged on the lead (lead_contacts, channel note), as the Sales screen does;
--   status    contacted, qualified, closed or spam. closed and spam need a reason, end any claim and mark the lead handled.
--             The sales outcome (won/lost) is NOT touched, so junk never counts as a lost lead in the Sales numbers;
--   handled   true marks the lead handled (nothing more to do), false opens it again (app.lead_handled);
--   assign_to a Sales or customer service person: the lead and its claim go to them (app.lead_reassign).
-- Admins only. Runs through the same preview, then confirm path as every other connector write.
-- SCHEMA_MARKER 6548. No applied migration is edited.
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

create function app.lead_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_id uuid;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_status text := nullif(btrim(coalesce(p ->> 'status', '')), '');
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_to uuid := nullif(p ->> 'assign_to', '')::uuid;
  v_handled boolean := case when p ? 'handled' and jsonb_typeof(p -> 'handled') <> 'null' then (p ->> 'handled')::boolean end;
  c lead_claims;
begin
  perform app.assert_admin(p_by);
  v_id := nullif(coalesce(p ->> 'lead_id', p ->> 'lead'), '')::uuid;
  select * into l from leads where id = v_id for update;
  if l.id is null then raise exception 'No lead %', coalesce(p ->> 'lead_id', p ->> 'lead') using errcode = 'P0002'; end if;
  if v_note is null and v_status is null and v_handled is null and v_to is null then
    raise exception 'Give a note, a status, handled or assign_to' using errcode = '22023';
  end if;
  if v_status is not null and v_status not in ('contacted', 'qualified', 'closed', 'spam') then
    raise exception 'Status is contacted, qualified, closed or spam' using errcode = '22023';
  end if;
  if v_status in ('closed', 'spam') and v_reason is null then raise exception 'Say why the lead is %', v_status using errcode = '22023'; end if;
  if v_reason is not null and length(v_reason) > 300 then raise exception 'Keep the reason under 300 characters' using errcode = '22023'; end if;
  if v_note is not null and length(v_note) > 1000 then raise exception 'Keep the note under 1000 characters' using errcode = '22023'; end if;

  if v_handled is false then
    -- opening a closed or spam lead again puts it back to contacted (the Sales list does not show those)
    if v_status is null and l.status in ('closed', 'spam') then update leads set status = 'contacted', closed_reason = null, updated_at = now() where id = l.id; end if;
    perform app.lead_handled(p_by, jsonb_build_object('lead', l.id, 'undo', true));
  elsif v_to is not null and l.status in ('closed', 'spam') and coalesce(v_status, l.status) in ('closed', 'spam') then
    raise exception 'This lead is %: open it again (handled false) to give it to someone', l.status using errcode = '22023';
  end if;
  if v_to is not null then perform app.lead_reassign(p_by, jsonb_build_object('lead', l.id, 'to', v_to)); end if;
  if v_note is not null then insert into lead_contacts (lead_id, by_user, channel, note) values (l.id, p_by, 'note', v_note); end if;
  if v_status is not null then
    update leads set status = v_status,
           closed_reason = case when v_status in ('closed', 'spam') then v_reason else closed_reason end,
           handled_at = case when v_status in ('closed', 'spam') then coalesce(handled_at, now()) else handled_at end,
           handled_by = case when v_status in ('closed', 'spam') then coalesce(handled_by, p_by) else handled_by end,
           updated_at = now()
     where id = l.id;
    if v_status in ('closed', 'spam') then
      select * into c from lead_claims where lead_id = l.id;
      if c.lead_id is not null then
        delete from lead_claims where lead_id = l.id;
        insert into lead_claim_log (lead_id, user_id, action, by_user, note) values (l.id, c.claimed_by, 'release', p_by, 'Lead ' || v_status);
      end if;
    end if;
    insert into lead_contacts (lead_id, by_user, channel, note) values (l.id, p_by, 'note', left('Status ' || v_status || coalesce(': ' || v_reason, ''), 1000));
  end if;
  if v_handled then perform app.lead_handled(p_by, jsonb_build_object('lead', l.id)); end if;
  return (select jsonb_build_object('lead', x.id, 'status', x.status, 'handled', x.handled_at is not null) from leads x where x.id = l.id);
end $$;
revoke all on function app.lead_update(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.lead_update(uuid, jsonb) to service_role;

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6548;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'admin_do') and p_name = 'lead_update' then
    perform app.door_begin(p_user, p_aal);
    return app.lead_update(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6548(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6548(uuid, text, text, text, jsonb)'::regprocedure);

-- the record shown before and after, and the connector's name for the action
alter function app.api_target(text, jsonb) rename to api_target_pre6548;
create function app.api_target(p_kind text, a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_kind = 'lead' then
    return (select jsonb_build_object('lead_id', l.id, 'name', l.name, 'kind', l.kind, 'status', l.status, 'closed_reason', l.closed_reason,
                   'handled', l.handled_at is not null, 'assigned_to', (select u.full_name from users u where u.id = l.assigned_to),
                   'notes', (select count(*) from lead_contacts c where c.lead_id = l.id and c.channel = 'note'),
                   'last_note', (select c.note from lead_contacts c where c.lead_id = l.id and c.channel = 'note' order by c.at desc limit 1))
              from leads l where l.id::text = coalesce(a ->> 'lead_id', a ->> 'lead'));
  end if;
  return app.api_target_pre6548(p_kind, a);
exception when invalid_text_representation then return null;
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre6548(text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre6548;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'update_lead' then '{"call":"ops_do","name":"lead_update","target":"lead"}'::jsonb
    else app.api_action_pre6548(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6548(text)'::regprocedure);
