-- 5614: REQ-479. The owner (turn 3882): "No, do not make it a default for the first fees to come out of an owner payout by
-- default. It should be requesting that they pay it unless otherwise stated." A payout deduction for the first fees (the first
-- and last month invoice) happens only when that owner's terms say so (turn 3778: one owner, taken from his December payout).
--   1. owners.first_fees_from: 'request' (default: the owner is asked to pay, the invoice is debited on the 15th or paid on
--      request) or 'payout' (the first fees are deducted from payouts).
--   2. app.first_last_state carries default_action ('send' or 'deduct') and first_fees_from, so the Admin screen preselects it.
--   3. app.first_last_choose refuses Deduct from payouts unless the owner's terms say payout.
--   4. Admin sets the term: door ops_do 'owner_first_fees_from' (audited), read with ops_read of the same name.
-- A new owner's fees default to bank debit (owners.fees_paid_from default 'debit', 0204: unchanged). Nothing is issued by
-- itself (0077): the Admin still chooses per car. No applied migration is edited: functions are wrapped (_pre5614).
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

alter table owners
  add column if not exists first_fees_from text not null default 'request' check (first_fees_from in ('request', 'payout')),
  add column if not exists first_fees_from_set_at timestamptz,
  add column if not exists first_fees_from_set_by uuid references users (id);
comment on column owners.first_fees_from is 'REQ-479 (5614): request = the owner is asked to pay the first fees (default); payout = deducted from payouts, only when this owner''s terms say so.';

alter function app.first_last_state(uuid) rename to first_last_state_pre5614;
create function app.first_last_state(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r || jsonb_build_object('first_fees_from', o.first_fees_from, 'default_action', case when o.first_fees_from = 'payout' then 'deduct' else 'send' end)
    from (select app.first_last_state_pre5614(p_vehicle) as r) x, vehicles v join owners o on o.id = v.owner_id
   where v.id = p_vehicle
$$;
select pg_temp.copy_grants('app.first_last_state(uuid)'::regprocedure, 'app.first_last_state_pre5614(uuid)'::regprocedure);
revoke all on function app.first_last_state_pre5614(uuid) from public, anon, authenticated;
grant execute on function app.first_last_state_pre5614(uuid) to service_role;

alter function app.first_last_choose(uuid, jsonb) rename to first_last_choose_pre5614;
create function app.first_last_choose(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from text;
begin
  if nullif(p ->> 'action', '') = 'deduct' then
    select o.first_fees_from into v_from from vehicles v join owners o on o.id = v.owner_id where v.id = nullif(p ->> 'vehicle_id', '')::uuid;
    if v_from is distinct from 'payout' then
      raise exception 'This owner''s terms ask the owner to pay the first fees. To deduct them from a payout, set the owner''s first fees to Deduct from payouts first.' using errcode = '23514';
    end if;
  end if;
  return app.first_last_choose_pre5614(p_by, p);
end $$;
select pg_temp.copy_grants('app.first_last_choose(uuid, jsonb)'::regprocedure, 'app.first_last_choose_pre5614(uuid, jsonb)'::regprocedure);
revoke all on function app.first_last_choose_pre5614(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.first_last_choose_pre5614(uuid, jsonb) to service_role;

create function app.owner_first_fees_from(p_by uuid, p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('first_fees_from', o.first_fees_from, 'set_at', o.first_fees_from_set_at)
    from owners o where o.id::text = p ->> 'owner' and (app.user_is_admin(p_by) or app.user_is_staff(p_by))
$$;
create function app.owner_first_fees_from_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  v_to text := p ->> 'first_fees_from';
begin
  perform app.assert_admin(p_by);
  select * into o from owners where id::text = p ->> 'owner' for update;
  if o.id is null then raise exception 'Owner not found' using errcode = 'P0002'; end if;
  if v_to not in ('request', 'payout') then raise exception 'Choose Ask the owner to pay, or Deduct from payouts' using errcode = '22023'; end if;
  if o.kind <> 'program' then raise exception 'Only a program owner pays fees' using errcode = '23514'; end if;
  update owners set first_fees_from = v_to, first_fees_from_set_at = now(), first_fees_from_set_by = p_by where id = o.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_first_fees_from', 'owners', o.id::text, jsonb_build_object('first_fees_from', o.first_fees_from), jsonb_build_object('first_fees_from', v_to));
  return jsonb_build_object('ok', true, 'first_fees_from', v_to);
end $$;
revoke all on function app.owner_first_fees_from(uuid, jsonb), app.owner_first_fees_from_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_first_fees_from(uuid, jsonb), app.owner_first_fees_from_set(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5614;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_name = 'owner_first_fees_from' and p_call in ('ops_do', 'ops_read') then
    perform app.door_begin(p_user, p_aal);
    return case when p_call = 'ops_do' then app.owner_first_fees_from_set(p_user, coalesce(p, '{}'::jsonb) - '_va')
                else app.owner_first_fees_from(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre5614(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5614(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5614(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5614(uuid, text, text, text, jsonb) to service_role;
