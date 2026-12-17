-- 5505 (REQ-063; Dec 4 gap list): a referral to Sales in one click. The Admin presses "Refer to Sales" on a candidate of any other role
-- who has not been hired or referred yet: the same referral the screening sends by itself (app.hiring_refer_sales), with its email whose
-- link opens the Sales form with the person's own details filled in (?ref=token). The Sales role is the one the person's role maps to
-- (remote for a remote role, in person for an in-person one). No applied migration is edited: app.door is wrapped.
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

create function app.hiring_refer_one(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a job_applications := app.hiring_lock(p_by, (p ->> 'id')::uuid);
  r hiring_roles;
  v jsonb;
begin
  select * into r from hiring_roles where id = a.role_id;
  if r.va_function = 'sales' then raise exception 'This is a Sales application already' using errcode = '23514'; end if;
  if a.status not in ('new', 'below_bar', 'invited', 'declined', 'no_show') then
    raise exception 'Only a candidate who is not hired, referred or in a call can be referred (this one is %)', replace(a.status, '_', ' ') using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(a.email, '')), '') is null then raise exception 'This candidate has no email address' using errcode = '23514'; end if;
  v := app.hiring_refer_sales(a);
  if coalesce(v ->> 'outcome', '') <> 'referred' then
    raise exception 'No referral was sent: %', coalesce(v ->> 'outcome', 'the Sales role is closed or the person already applied there') using errcode = '23514';
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'hiring_refer_one', 'job_applications', a.id::text, v);
  return v;
end $$;
revoke all on function app.hiring_refer_one(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.hiring_refer_one(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5505;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'hiring_refer' then
    perform app.door_begin(p_user, p_aal);
    return app.hiring_refer_one(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre5505(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5505(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5505(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5505(uuid, text, text, text, jsonb) to service_role;
