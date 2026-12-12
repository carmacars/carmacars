-- 6409 (REQ-880, Mahad edit 14): "Managers set team commission, Admin approves."
-- A manager asks, for one member of THEIR team, a commission rate (percent) or a one-off amount (bonus, correction), with a start date and a reason.
-- Nothing changes until an Admin approves: the rate is set through app.staff_commission_rate_set (the Admin's own door, with its audit entry), and a
-- one-off amount becomes an Admin To do to pay it (money out is only prepared). The manager sees pending, approved or rejected. An Admin sets the
-- largest rate a manager may ask for (program_settings.commission_request_max_bps, 25% by default). A manager never asks for their own rate or
-- for another manager's team. Every request and decision is kept (who, when, old, new). The existing defaults (non-sales 10%; sales 10/15/20% by
-- rental days; remote sales 5 points less) stay the default; an approved override shows beside it.
-- SCHEMA_MARKER 6409.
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

alter table program_settings add column if not exists commission_request_max_bps integer not null default 2500 check (commission_request_max_bps between 0 and 10000);
comment on column program_settings.commission_request_max_bps is 'Commission requests (6409): the largest rate (basis points) a manager may ask for one member of their team. Default 2500 (25%).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table commission_requests (
  id            uuid primary key default gen_random_uuid(),
  member_id     uuid not null references users (id),
  requested_by  uuid not null references users (id),
  kind          text not null check (kind in ('percent', 'one_off')),
  bps           integer check (bps between 0 and 10000),
  amount_cents  bigint check (amount_cents <> 0),
  start_on      date not null default current_date,
  reason        text not null check (length(btrim(reason)) > 0),
  old_bps       integer,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by    uuid references users (id),
  decided_at    timestamptz,
  decision_note text,
  new_bps       integer,
  task_id       uuid,
  created_at    timestamptz not null default now(),
  check ((kind = 'percent' and bps is not null and amount_cents is null) or (kind = 'one_off' and amount_cents is not null and bps is null))
);
create index commission_requests_member_idx on commission_requests (member_id, created_at desc);
create index commission_requests_status_idx on commission_requests (status, created_at);
comment on table commission_requests is 'Commission requests (6409, REQ-880): a manager asks for a rate or a one-off amount for a member of their team; an Admin approves, changes or rejects. Nothing changes before approval.';
alter table commission_requests enable row level security;
create policy admin_all on commission_requests for select to authenticated using (app.is_admin());
revoke all on commission_requests from anon, authenticated;
grant select on commission_requests to authenticated;
grant select, insert, update, delete on commission_requests to service_role;
create trigger audit_commission_requests after insert or update or delete on commission_requests for each row execute function app.audit_row();

-- ================================================================ the manager asks
create function app.commission_request_make(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_member uuid := nullif(p ->> 'member', '')::uuid;
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'percent');
  v_bps integer := case when nullif(p ->> 'percent', '') is not null then round((p ->> 'percent')::numeric * 100)::integer end;
  v_amt bigint := case when nullif(p ->> 'amount', '') is not null then round((p ->> 'amount')::numeric * 100)::bigint end;
  v_start date := coalesce(nullif(p ->> 'start_on', '')::date, app.today());
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_old integer;
  v_id uuid;
  v_name text;
begin
  if not app.staff_is_manager(p_by) then raise exception 'Only a manager asks for a commission change' using errcode = '42501'; end if;
  if v_member is null or v_member = p_by then raise exception 'Choose a member of your team (not yourself)' using errcode = '42501'; end if;
  if not exists (select 1 from staff_profiles sp where sp.user_id = v_member and sp.manager_id = p_by) then
    raise exception 'That person is not on your team' using errcode = '42501';
  end if;
  if v_kind not in ('percent', 'one_off') then raise exception 'Ask for a percent or a one-off amount' using errcode = '22023'; end if;
  if v_reason is null then raise exception 'Say why' using errcode = '22023'; end if;
  if v_kind = 'percent' then
    if v_bps is null or v_bps < 0 then raise exception 'Give the percent you ask for' using errcode = '22023'; end if;
    if v_bps > (app.settings()).commission_request_max_bps then
      raise exception 'The most you may ask for is % percent', ((app.settings()).commission_request_max_bps / 100.0)::numeric(5, 2) using errcode = '22023';
    end if;
    v_amt := null;
  else
    if v_amt is null or v_amt = 0 then raise exception 'Give the amount (a bonus, or a correction with a minus)' using errcode = '22023'; end if;
    v_bps := null;
  end if;
  select sp.commission_bps into v_old from staff_profiles sp where sp.user_id = v_member;
  insert into commission_requests (member_id, requested_by, kind, bps, amount_cents, start_on, reason, old_bps)
  values (v_member, p_by, v_kind, v_bps, v_amt, v_start, v_reason, v_old) returning id into v_id;
  v_name := app.staff_display_name(v_member);
  update commission_requests set task_id = app.raise_task(p_type => 'commission_request',
      p_title => format('%s asks for %s for %s', app.staff_display_name(p_by),
        case when v_kind = 'percent' then (v_bps / 100.0)::numeric(5, 2) || '% commission' else '$' || (v_amt / 100.0)::numeric(12, 2) || ' one-off' end, v_name),
      p_detail => format('Current: %s. Why: %s. Decide in Admin > Commission requests.',
        coalesce((v_old / 100.0)::numeric(5, 2) || '%', 'the default for their role'), v_reason),
      p_related_table => 'commission_requests', p_related_id => v_id, p_priority => 'normal', p_queue => 'admin',
      p_dedupe => 'commission_request:' || v_id, p_created_by => p_by)
   where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ================================================================ the Admin decides
create function app.commission_request_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r commission_requests;
  v_ok boolean := coalesce((p ->> 'approve')::boolean, false);
  v_bps integer := case when nullif(p ->> 'percent', '') is not null then round((p ->> 'percent')::numeric * 100)::integer end;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
begin
  perform app.assert_admin(p_by);
  select * into r from commission_requests where id = nullif(p ->> 'id', '')::uuid for update;
  if r.id is null then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then return jsonb_build_object('ok', true, 'repeat', true, 'status', r.status); end if;
  if not v_ok and v_note is null then raise exception 'Say why it is rejected' using errcode = '22023'; end if;
  if v_ok and r.kind = 'percent' then
    v_bps := coalesce(v_bps, r.bps);
    perform app.staff_commission_rate_set(p_by, jsonb_build_object('staff', r.member_id, 'bps', v_bps, 'reason', 'Manager request: ' || r.reason));
  elsif v_ok then
    perform app.raise_task(p_type => 'commission_one_off',
      p_title => format('Pay %s a one-off $%s (%s)', app.staff_display_name(r.member_id), (r.amount_cents / 100.0)::numeric(12, 2), r.reason),
      p_detail => 'Approved by an Admin on a manager request. Add it to their next payout; nothing is paid until you do.',
      p_related_table => 'commission_requests', p_related_id => r.id, p_priority => 'normal', p_queue => 'admin',
      p_dedupe => 'commission_one_off:' || r.id, p_created_by => p_by);
  end if;
  update commission_requests set status = case when v_ok then 'approved' else 'rejected' end, decided_by = p_by, decided_at = now(),
         decision_note = v_note, new_bps = case when v_ok and kind = 'percent' then v_bps end where id = r.id;
  if r.task_id is not null then update tasks set status = 'done', completed_at = now(), completed_by = p_by where id = r.task_id and status <> 'done'; end if;
  return jsonb_build_object('ok', true, 'status', case when v_ok then 'approved' else 'rejected' end);
end $$;

-- ================================================================ the reads
create function app.commission_requests_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_admin boolean := app.user_is_admin(p_by);
begin
  if not v_admin and not app.staff_is_manager(p_by) then raise exception 'Managers and Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('admin', v_admin, 'max_bps', (app.settings()).commission_request_max_bps,
    'members', case when v_admin then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', sp.user_id, 'name', app.staff_display_name(sp.user_id),
        'rate_bps', sp.commission_bps, 'scheme', app.commission_scheme(sp.user_id),
        'month_cents', coalesce((select sum(c.amount_cents) from staff_commissions c where c.staff_id = sp.user_id and c.month = date_trunc('month', app.today())::date
                                   and c.status <> 'void' and c.reversed_at is null), 0)) order by app.staff_display_name(sp.user_id))
        from staff_profiles sp where sp.manager_id = p_by), '[]'::jsonb) end,
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'member', app.staff_display_name(q.member_id), 'member_id', q.member_id,
        'by', app.staff_display_name(q.requested_by), 'kind', q.kind, 'bps', q.bps, 'amount_cents', q.amount_cents, 'start_on', q.start_on, 'reason', q.reason,
        'old_bps', q.old_bps, 'status', q.status, 'decided_at', q.decided_at, 'decision_note', q.decision_note, 'new_bps', q.new_bps, 'created_at', q.created_at)
        order by (q.status = 'pending') desc, q.created_at desc)
        from commission_requests q where v_admin or q.requested_by = p_by), '[]'::jsonb));
end $$;

-- no SECURITY DEFINER function is open to PUBLIC: the door (and the server) call them
revoke all on function app.commission_request_make(uuid, jsonb), app.commission_request_decide(uuid, jsonb), app.commission_requests_read(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.commission_request_make(uuid, jsonb), app.commission_request_decide(uuid, jsonb), app.commission_requests_read(uuid, jsonb) to service_role;

-- ================================================================ the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6409;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_read', 'admin_read', 'field_read', 'va_read') and p_name = 'commission_requests' then
    perform app.door_begin(p_user, p_aal);
    return app.commission_requests_read(p_user, p_);
  end if;
  if p_call in ('ops_do', 'field_do', 'va_do') and p_name = 'commission_request_make' then
    perform app.door_begin(p_user, p_aal);
    return app.commission_request_make(p_user, p_);
  end if;
  if p_call = 'admin_do' and p_name = 'commission_request_decide' then
    perform app.door_begin(p_user, p_aal);
    return app.commission_request_decide(p_user, p_);
  end if;
  return app.door_pre6409(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6409(uuid, text, text, text, jsonb)'::regprocedure);
