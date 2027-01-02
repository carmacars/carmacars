-- 8010 (REQ-1558, the owner, Jan 1 2027: "we should also name each agent ... they should each have a name"; "all agents have access to
-- text and live chat and email and WhatsApp, right?")
-- 1. A name for each of the seven agents. It is kept once, in agent_roles.name; the label and the name of the agent's account follow it, so every
--    screen that shows an agent shows its name and its job. The account's name still begins with "Agent": that word is how the office runner
--    tells an agent's message from a person's (office-agent/plain-words.mjs, NOT_A_PERSON).
--    name_shown: customers hear a name only after the Admin ticks it (the owner, Jan 1, 9:04 pm: "send the name suggestions to the WhatsApp chat. Let the guys decide as well").
-- 2. The General Admin and the field agent may send an answer. Everything else they may do stays as it was, and the message limits hold for them too.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8010: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
create or replace function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '8010: % functions like % hold: %', coalesce(cardinality(v), 0), p_like, left(p_text, 80); end if;
  return v[1];
end $$;

-- 1. the names ------------------------------------------------------------------------------------------------------------------------------
create function app.agent_role_named() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  new.job := coalesce(new.job, new.label);
  if new.name is not null then
    new.label := new.name || ', ' || new.job;
    -- only the agent's own account takes the name: never a person's account that stands in for one
    update users u set full_name = left('Agent ' || new.label, 80) where u.id = new.user_id and lower(u.email) like 'agent-%@agents.invalid' and u.full_name is distinct from left('Agent ' || new.label, 80);
  end if;
  return new;
end $$;
revoke all on function app.agent_role_named() from public, anon, authenticated;
grant execute on function app.agent_role_named() to service_role;
create function app.agent_set_name(p_admin uuid, p_role text, p_name text, p_shown boolean default null) returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text := btrim(coalesce(p_name, ''));
begin
  perform app.assert_admin(p_admin);
  if v !~ '^[[:alpha:]][[:alpha:]''-]{1,19}$' then raise exception 'An agent''s name is one word of 2 to 20 letters' using errcode = '22023'; end if;
  -- saving the card with the same name changes nothing, also when somebody of that name joined the team since
  if exists (select 1 from agent_roles where role = p_role and name = v) then
    update agent_roles set name_shown = p_shown, updated_at = now(), updated_by = p_admin where role = p_role and name_shown is distinct from coalesce(p_shown, name_shown);
    return jsonb_build_object('ok', true);
  end if;
  if exists (select 1 from agent_roles where lower(name) = lower(v) and role <> p_role) then raise exception 'Another agent has the name %', v using errcode = '22023'; end if;
  if exists (select 1 from users u where u.status = 'active' and lower(split_part(btrim(u.full_name), ' ', 1)) = lower(v) and lower(u.email) not like '%@agents.invalid'
                and exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role::text in ('admin', 'va', 'field'))) then
    raise exception 'Somebody on the team has the name %: choose another, so nobody takes the agent for them', v using errcode = '22023';
  end if;
  update agent_roles set name = v, name_shown = coalesce(p_shown, name_shown), updated_at = now(), updated_by = p_admin where role = p_role;
  if not found then raise exception 'Unknown agent' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.agent_set_name(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function app.agent_set_name(uuid, text, text, boolean) to service_role;
create function public.server_agent_set_name(p_admin uuid, p_role text, p_name text, p_shown boolean default null) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_set_name(p_admin, p_role, p_name, p_shown) $$;
revoke all on function public.server_agent_set_name(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.server_agent_set_name(uuid, text, text, boolean) to service_role;

select pg_temp.patch_fn(pg_temp.layer('agent_overview%', $o$'number', e.number, 'role', e.role, 'source', e.source$o$), $o$'number', e.number, 'role', e.role, 'source', e.source$o$,
  $n$'number', e.number, 'role', e.role, 'agent', (select r.label from agent_roles r where r.role = e.role), 'source', e.source$n$);
-- the desk reads the name to change it; the runner is told it with each item
select pg_temp.patch_fn(pg_temp.layer('agent_overview%', $o$jsonb_build_object('role', r.role, 'label', r.label, 'enabled'$o$), $o$jsonb_build_object('role', r.role, 'label', r.label, 'enabled'$o$,
  $n$jsonb_build_object('role', r.role, 'label', r.label, 'name', r.name, 'name_shown', r.name_shown, 'job', r.job, 'enabled'$n$);
select pg_temp.patch_fn(pg_temp.layer('agent_op%', $o$'label', r.label, 'note', r.note,
      'item', $o$), $o$'label', r.label, 'note', r.note,
      'item', $o$, $n$'label', r.label, 'name', case when r.name_shown then r.name end, 'note', r.note,
      'item', $n$);

-- 2. an answer from every agent ---------------------------------------------------------------------------------------------------------------
select pg_temp.patch_fn(pg_temp.layer('agent_guard%', $o$if v_role = 'admin' and coalesce(p_confirm, false) then$o$), $o$if v_role = 'admin' and coalesce(p_confirm, false) then$o$,
  $n$if v_role = 'admin' and coalesce(p_confirm, false) and p_tool not in ('reply_message', 'send_text') then$n$);
select pg_temp.patch_fn(pg_temp.layer('agent_guard%', $o$p_tool not in ('assign_field_job', 'schedule_detail', 'complete_todo')$o$), $o$p_tool not in ('assign_field_job', 'schedule_detail', 'complete_todo')$o$,
  $n$p_tool not in ('assign_field_job', 'schedule_detail', 'complete_todo', 'reply_message', 'send_text')$n$);

-- 3. the names themselves, last: this file holds agent_roles only from here to its end (REQ-1059) -------------------------------------------------
update users u set full_name = left('Agent ' || n.name || ', ' || r.label, 80)
  from agent_roles r join (values ('cs', 'Charlotte'), ('sales', 'Max'), ('fleet', 'Hudson'), ('finance', 'Penelope'), ('growth', 'Ruby'), ('admin', 'Winston'), ('field', 'Diego')) n(role, name) on n.role = r.role
 where u.id = r.user_id and lower(u.email) like 'agent-%@agents.invalid';
alter table agent_roles add column name text, add column job text, add column name_shown boolean not null default false;
alter table agent_roles
  alter column name type text using case role when 'cs' then 'Charlotte' when 'sales' then 'Max' when 'fleet' then 'Hudson' when 'finance' then 'Penelope' when 'growth' then 'Ruby' when 'admin' then 'Winston' when 'field' then 'Diego' end,
  alter column job type text using label,
  alter column label type text using coalesce(case role when 'cs' then 'Charlotte' when 'sales' then 'Max' when 'fleet' then 'Hudson' when 'finance' then 'Penelope' when 'growth' then 'Ruby' when 'admin' then 'Winston' when 'field' then 'Diego' end || ', ', '') || label;
alter table agent_roles add constraint agent_roles_name_check check (name ~ '^[[:alpha:]][[:alpha:]''-]{1,19}$');
create unique index agent_roles_name_key on agent_roles (lower(name));
comment on column agent_roles.name is 'REQ-1558: the agent''s own name. label and the name of its account are made from it.';
comment on column agent_roles.name_shown is 'REQ-1558: the agent signs with its name and says it to customers.';
comment on column agent_roles.job is 'REQ-1558: what the agent does, as staff read it (the label before the names).';
create trigger agent_roles_named before insert or update of name, job, label, user_id on agent_roles for each row execute function app.agent_role_named();
