-- 7560 (REQ-1341): one list of what every agent did, handed to a person or failed at, and a direct undo.
--   server_agent_activity      the list: the agents' own connector calls (api_calls), the work items they finished, handed back
--                              or failed (agent_escalations, read only) and their WhatsApp messages to the owners
--   server_agent_action_undo   one call put back: first a preview (run and rolled back), then confirmed; Admins only, once
--   agent_undos                who undid which call, and what changed
-- An undo sets the logged before values again through the platform's own actions, as the Admin who pressed it. It is refused when
-- the record changed since, when the platform refuses the change, and when putting it back would message anybody outside the
-- staff. Messages and money are never undone here. Agents may not call most money, listing and staff tools at all
-- (app.agent_guard), so those have no undo either.
set local check_function_bodies = off;

/* The accounts the agents call with: today's, and any that worked an item before. */
create function app.agent_accounts() returns table (user_id uuid, role text) language sql stable security definer set search_path = public, app, pg_temp as $$
  select distinct on (x.user_id) x.user_id, x.role from (
    select r.user_id, r.role, 0 as o from agent_roles r where r.user_id is not null
    union all select e.claimed_by, e.role, 1 from agent_escalations e where e.claimed_by is not null) x
   order by x.user_id, x.o, x.role
$$;

/* The record a call was about: its name and its Admin page. */
create function app.agent_call_record(c api_calls) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := coalesce(c.args, '{}'::jsonb);
  x jsonb := coalesce(c.after, c.before, '{}'::jsonb);
  v_id uuid;
  v text;
  v_out jsonb;
begin
  v := substring(upper(concat_ws(' ', x ->> 'booking_number', a ->> 'booking', a ->> 'booking_number', c.target)) from '\mCC-[0-9]{3,7}\M');
  v_id := app.sr_uuid(a ->> 'booking');
  if v is null and v_id is not null then v := (select b.booking_number from bookings b where b.id = v_id); end if;
  if v is not null then return jsonb_build_object('label', v, 'path', '/admin/bookings/' || v); end if;
  case
  when c.tool = 'complete_todo' then
    v_out := (select jsonb_build_object('label', t.title, 'path', '/admin') from tasks t where t.id = app.sr_uuid(a ->> 'id'));
  when c.tool = 'assign_field_job' then
    v_out := (select jsonb_build_object('label', initcap(replace(j.kind, '_', ' ')) || ', ' || app.vehicle_name(j.vehicle_id), 'path', '/admin/field-jobs?job=' || j.id) from field_jobs j where j.id = app.sr_uuid(a ->> 'id'));
  when c.tool = 'update_claim' then
    v_out := (select jsonb_build_object('label', k.claim_number, 'path', '/admin/claims/' || k.id) from claims k where k.id = app.sr_uuid(x ->> 'claim_id'));
  when c.tool = 'bug_report_update' then
    v_out := (select jsonb_build_object('label', 'BR-' || b.number, 'path', '/admin/bug-reports/' || b.id) from bug_reports b where 'BR-' || b.number = c.target);
  when c.tool in ('tie_toll', 'match_toll', 'dispute_ticket', 'record_ticket_paid') then
    v_out := (select jsonb_build_object('label', coalesce(t.notice_number, 'Toll'), 'path', '/admin/tolls/' || t.id) from toll_tickets t where t.id = app.sr_uuid(a ->> 'id'));
  when coalesce(a ->> 'lead_id', a ->> 'lead') is not null then
    v_out := (select jsonb_build_object('label', coalesce(l.name, 'Lead'), 'path', '/admin/sales-leads/' || l.id) from leads l where l.id = app.sr_uuid(coalesce(a ->> 'lead_id', a ->> 'lead')));
  when coalesce(a ->> 'vehicle_id', a ->> 'vehicle') is not null then
    v_out := (select jsonb_build_object('label', concat_ws(', ', app.vehicle_name(k.id), k.plate), 'path', '/admin/vehicles/' || k.id) from vehicles k where k.id = app.sr_uuid(coalesce(a ->> 'vehicle_id', a ->> 'vehicle')));
  when a ->> 'owner_id' is not null then
    v_out := (select jsonb_build_object('label', o.legal_name, 'path', '/admin/owners/' || o.id) from owners o where o.id = app.sr_uuid(a ->> 'owner_id'));
  when coalesce(x ->> 'renter_id', a ->> 'renter_id') is not null then
    v_out := (select jsonb_build_object('label', r.legal_name, 'path', '/admin/renters/' || r.id) from renters r where r.id = app.sr_uuid(coalesce(x ->> 'renter_id', a ->> 'renter_id')));
  else v_out := null;
  end case;
  return v_out;
end $$;

-- ================================================================ undo: what it sets, and whether it may
/* The record as it is now, in the shape the log kept. */
create function app.agent_undo_state(c api_calls) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if c.tool in ('update_booking', 'update_request') then
    return (select jsonb_object_agg(k, to_jsonb(b) -> k) from bookings b, jsonb_object_keys(c.before) k where b.booking_number = upper(btrim(c.args ->> 'booking_number')));
  elsif c.tool = 'update_owner' then
    return (select jsonb_object_agg(k, to_jsonb(o) -> k) from owners o, jsonb_object_keys(c.before) k where o.id = app.sr_uuid(c.args ->> 'owner_id'));
  elsif c.tool = 'update_renter' then
    return (select jsonb_build_object('legal_name', r.legal_name) from renters r where r.id = app.sr_uuid(c.before ->> 'renter_id'));
  elsif c.tool = 'bug_report_update' then
    return (select jsonb_build_object('status', b.status, 'fixed_in', b.fixed_in) from bug_reports b where 'BR-' || b.number = c.target);
  end if;
  return app.api_target(app.api_action(c.tool) ->> 'target', c.args);
end $$;

/* A logged value read back through its column, so a time compares as a time and not as text. */
create function app.agent_undo_typed(p_tool text, p jsonb) returns jsonb language sql stable set search_path = public, app, pg_temp as $$
  select case when p_tool in ('update_booking', 'update_request') then (select jsonb_object_agg(k, to_jsonb(jsonb_populate_record(null::bookings, p)) -> k) from jsonb_object_keys(p) k) else p end
$$;

/* What an undo of this call would do: {keys, steps}, or {why} when it has none. Reads only. */
create function app.agent_undo_plan(c api_calls) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b jsonb := app.agent_undo_typed(c.tool, c.before);
  x jsonb := app.agent_undo_typed(c.tool, c.after);
  cur jsonb;
  v_can text[];
  v_keys text[];
  v_steps jsonb := '[]'::jsonb;
  v_id text;
begin
  if c.tool in ('reply_message', 'send_text', 'send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'withdraw_offer', 'decline_request', 'resend_agreement') then
    return jsonb_build_object('why', 'Already sent');
  end if;
  v_can := case c.tool
    when 'update_booking' then app.api_fields(c.tool) when 'update_request' then app.api_fields(c.tool) when 'update_owner' then app.api_fields(c.tool)
    when 'assign_field_job' then array['assigned_to'] when 'set_car_status' then array['status'] when 'set_car_plate' then array['plate']
    when 'update_lead' then array['status', 'handled', 'closed_reason'] when 'complete_todo' then array['status'] when 'update_claim' then array['status']
    when 'bug_report_update' then array['status'] when 'update_renter' then array['legal_name'] end;
  if v_can is null then
    return jsonb_build_object('why', case when c.tool in ('record_handover', 'record_past_trip', 'correct_handover_time', 'change_booking', 'add_rental', 'confirm_pay_later', 'start_rental_pay_later',
        'request_refund', 'prepare_money_action', 'add_expense', 'submit_vendor_invoice', 'sort_vendor_invoice', 'tie_toll', 'match_toll', 'record_ticket_paid', 'dispute_ticket', 'insurer_money', 'undo_return',
        'chauffeur_booking', 'combine_owner_invoices', 'add_to_combined_invoice', 'remove_from_combined_invoice', 'staff_card_switch', 'etransfer_receipt_match')
      then 'Touches money: correct it on the record' else 'Change it on the record' end);
  end if;
  if b is null or x is null then return jsonb_build_object('why', 'The old values were not logged'); end if;
  v_keys := array(select k from unnest(v_can) k where (b ? k or x ? k) and (b -> k) is distinct from (x -> k) order by k);
  if cardinality(v_keys) = 0 then
    return jsonb_build_object('why', case c.tool when 'update_lead' then case when (b -> 'assigned_to') is distinct from (x -> 'assigned_to') then 'Give the lead away again on its page' else 'A note stays on the lead' end
      when 'update_renter' then 'The old phone or email is not kept in the log' else 'It changed nothing' end);
  end if;
  cur := app.agent_undo_typed(c.tool, app.agent_undo_state(c));
  if cur is null then return jsonb_build_object('why', 'The record is gone'); end if;
  if exists (select 1 from unnest(v_keys) k where (cur -> k) is distinct from (x -> k)) then return jsonb_build_object('why', 'It was changed again since'); end if;

  case c.tool
  when 'assign_field_job' then
    v_steps := jsonb_build_array(jsonb_build_object('call', 'ops_do', 'name', case when b ->> 'assigned_to' is null then 'field_job_unassign' else 'field_job_assign' end,
                 'p', jsonb_build_object('id', b ->> 'id', 'to', b ->> 'assigned_to', 'tell', true)));
  when 'set_car_status' then
    v_steps := jsonb_build_array(jsonb_build_object('call', 'admin_do', 'name', 'vehicle_status_set', 'p', jsonb_build_object('vehicle', b ->> 'vehicle_id', 'status', b ->> 'status', 'reason', 'Undo of an agent''s change')));
  when 'set_car_plate' then
    if app.plate_missing(b ->> 'plate') then return jsonb_build_object('why', 'The car had no plate before'); end if;
    v_steps := jsonb_build_array(jsonb_build_object('call', 'admin_do', 'name', 'vehicle_plate_set', 'p', jsonb_build_object('vehicle_id', b ->> 'vehicle_id', 'plate', b ->> 'plate')));
  when 'update_claim' then
    v_steps := jsonb_build_array(jsonb_build_object('call', 'admin_do', 'name', 'claim_status', 'p', jsonb_build_object('id', b ->> 'claim_id', 'status', b ->> 'status', 'reason', b ->> 'denied_reason')));
  when 'complete_todo' then
    -- three kinds did more than close when they were completed (tasks_ads_done, account_deletion_task_done,
    -- tasks_return_check_done): those stay done
    if exists (select 1 from tasks t where t.id = app.sr_uuid(b ->> 'id') and t.task_type in ('ad_update', 'account_deletion', 'return_unconfirmed')) then return jsonb_build_object('why', 'Completing it already did its work'); end if;
    v_steps := jsonb_build_array(jsonb_build_object('call', 'todo', 'p', jsonb_build_object('id', b ->> 'id', 'status', b ->> 'status')));
  when 'bug_report_update' then
    v_steps := jsonb_build_array(jsonb_build_object('call', 'bug', 'p', jsonb_build_object('id', c.target, 'status', b ->> 'status', 'note', 'Undo of an agent''s change')));
  when 'update_renter' then
    v_steps := jsonb_build_array(jsonb_build_object('call', 'renter', 'p', jsonb_build_object('renter_id', b ->> 'renter_id', 'changes', jsonb_build_object('legal_name', b ->> 'legal_name'))));
  when 'update_lead' then
    v_id := b ->> 'lead_id';
    if x ->> 'status' in ('closed', 'spam') and b ->> 'status' not in ('closed', 'spam') then
      -- the platform opens a closed lead as contacted; a new lead cannot be new again
      v_steps := jsonb_build_array(jsonb_build_object('handled', false));
      if b ->> 'status' not in ('new', 'contacted') then v_steps := v_steps || jsonb_build_object('status', b ->> 'status'); end if;
      if (b ->> 'handled')::boolean then v_steps := v_steps || jsonb_build_object('handled', true); end if;
    elsif b ->> 'status' in ('closed', 'spam') then
      v_steps := jsonb_build_array(jsonb_build_object('status', b ->> 'status', 'reason', coalesce(b ->> 'closed_reason', 'Closed before')));
    else
      if (b ->> 'status') is distinct from (x ->> 'status') and b ->> 'status' <> 'new' then v_steps := v_steps || jsonb_build_object('status', b ->> 'status'); end if;
      if (b -> 'handled') is distinct from (x -> 'handled') then v_steps := v_steps || jsonb_build_object('handled', (b ->> 'handled')::boolean); end if;
      if v_steps = '[]'::jsonb then return jsonb_build_object('why', 'A contacted lead cannot be new again'); end if;
    end if;
    v_steps := (select jsonb_agg(jsonb_build_object('call', 'ops_do', 'name', 'lead_update', 'p', s || jsonb_build_object('lead_id', v_id)) order by n) from jsonb_array_elements(v_steps) with ordinality q(s, n));
  else
    v_steps := jsonb_build_array(jsonb_build_object('call', 'fields', 'p', jsonb_build_object('tool', c.tool, 'id', coalesce(c.args ->> 'booking_number', c.args ->> 'owner_id'),
                 'values', (select jsonb_object_agg(k, b -> k) from unnest(v_keys) k))));
  end case;
  return jsonb_build_object('keys', to_jsonb(v_keys), 'steps', v_steps);
end $$;

/* The connector's own field update (update_booking, update_request, update_owner), as an Admin: the same allowed fields, the same
   "only a request" rule, the same guards and history. */
create function app.agent_undo_fields(p_by uuid, p jsonb) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_tool text := p ->> 'tool';
  v_table text := case v_tool when 'update_owner' then 'owners' else 'bookings' end;
  v jsonb := p -> 'values';
  v_set text;
  n integer;
begin
  perform app.assert_admin(p_by);
  if v_tool not in ('update_booking', 'update_request', 'update_owner') or exists (select 1 from jsonb_object_keys(v) k where not (k = any (app.api_fields(v_tool)))) then
    raise exception 'Those fields cannot be put back here' using errcode = '22023';
  end if;
  if v_tool = 'update_request' and not exists (select 1 from bookings where booking_number = upper(btrim(p ->> 'id')) and status::text = 'requested') then
    raise exception 'It is no longer an open request: change it on the booking' using errcode = '23514';
  end if;
  v_set := (select string_agg(format('%I = r.%I', k, k), ', ') from jsonb_object_keys(v) k);
  execute format('update %I t set %s from (select (jsonb_populate_record(null::%I, $1)).*) r where t.%s = $2', v_table, v_set, v_table,
                 case v_table when 'owners' then 'id::text' else 'booking_number' end) using v, case v_table when 'owners' then p ->> 'id' else upper(btrim(p ->> 'id')) end;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'The record is gone' using errcode = 'P0002'; end if;
end $$;

/* A To do marked done by mistake, open again. */
create function app.agent_undo_todo(p_by uuid, p jsonb) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t tasks;
begin
  perform app.assert_admin(p_by);
  select * into t from tasks where id = app.sr_uuid(p ->> 'id') for update;
  if t.id is null then raise exception 'The record is gone' using errcode = 'P0002'; end if;
  if t.status <> 'done' then raise exception 'It was changed again since' using errcode = '23514'; end if;
  begin
    update tasks set status = case p ->> 'status' when 'in_progress' then 'in_progress' else 'open' end, completed_at = null, completed_by = null, completion_note = null where id = t.id;
  exception when unique_violation then raise exception 'The same To do is already open' using errcode = '23505';
  end;
  if (select status from tasks where id = t.id) = 'cancelled' then raise exception 'The same To do is already open' using errcode = '23505'; end if;
end $$;

/* The record the call changed is locked before it is compared with the log, so a change made meanwhile is seen, not written over. */
create function app.agent_undo_lock(c api_calls) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  case c.tool
  when 'update_booking', 'update_request' then perform 1 from bookings where booking_number = upper(btrim(c.args ->> 'booking_number')) for update;
  when 'update_owner' then perform 1 from owners where id = app.sr_uuid(c.args ->> 'owner_id') for update;
  when 'update_renter' then perform 1 from renters where id = app.sr_uuid(c.before ->> 'renter_id') for update;
  when 'bug_report_update' then perform 1 from bug_reports where 'BR-' || number = c.target for update;
  when 'set_car_status', 'set_car_plate' then perform 1 from vehicles where id = app.sr_uuid(c.before ->> 'vehicle_id') for update;
  when 'assign_field_job' then perform 1 from field_jobs where id = app.sr_uuid(c.before ->> 'id') for update;
  when 'complete_todo' then perform 1 from tasks where id = app.sr_uuid(c.before ->> 'id') for update;
  when 'update_claim' then perform 1 from claims where id = app.sr_uuid(c.before ->> 'claim_id') for update;
  when 'update_lead' then perform 1 from leads where id = app.sr_uuid(c.before ->> 'lead_id') for update;
  else null;
  end case;
end $$;

/* Anything on its way to somebody outside the staff, written in this transaction after the marks. */
create function app.agent_undo_tells(p_event bigint, p_texts integer, p_mails integer) returns boolean language sql volatile security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from app_events e left join notification_catalogue n on n.code = e.code
                  where e.id > p_event and e.created_at = now() and coalesce(n.audience, split_part(e.code, '_', 1)) not like 'staff%')
      or (select count(*) from phone_outbox o where o.created_at = now() and not coalesce(app.user_is_staff(o.user_id), false)) > p_texts
      or (select count(*) from notification_outbox o where o.created_at = now() and o.audience not like 'staff%') > p_mails
$$;

create function app.agent_action_undo(p_admin uuid, p_call bigint, p_confirm boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c api_calls;
  v_plan jsonb;
  s jsonb;
  v_before jsonb;
  v_after jsonb;
  v_event bigint;
  v_texts integer;
  v_mails integer;
  v_bad text[];
begin
  perform app.assert_admin(p_admin);
  select * into c from api_calls where id = p_call;
  if c.id is null or not c.ok or c.tool like '%:preview' or not exists (select 1 from app.agent_accounts() a where a.user_id = c.user_id) then
    raise exception 'That is not an agent''s action' using errcode = 'P0002';
  end if;
  if p_confirm then
    -- first, so a second press waits here and is refused
    insert into agent_undos (call_id, undone_by) values (c.id, p_admin) on conflict (call_id) do nothing;
    if not found then raise exception 'It was already undone' using errcode = '23505'; end if;
  elsif exists (select 1 from agent_undos u where u.call_id = c.id) then raise exception 'It was already undone' using errcode = '23505';
  end if;
  perform app.agent_undo_lock(c);
  v_plan := app.agent_undo_plan(c);
  if v_plan ? 'why' then raise exception '%', v_plan ->> 'why' using errcode = '23514'; end if;
  v_before := app.agent_undo_state(c);
  v_event := coalesce((select max(id) from app_events), 0);
  v_texts := (select count(*) from phone_outbox o where o.created_at = now() and not coalesce(app.user_is_staff(o.user_id), false));
  v_mails := (select count(*) from notification_outbox o where o.created_at = now() and o.audience not like 'staff%');
  begin
    perform app.door_begin(p_admin, 'aal2');
    for s in select value from jsonb_array_elements(v_plan -> 'steps') loop
      case s ->> 'call'
      when 'fields' then perform app.agent_undo_fields(p_admin, s -> 'p');
      when 'todo' then perform app.agent_undo_todo(p_admin, s -> 'p');
      when 'bug' then perform app.bug_report_update(p_admin, s -> 'p');
      when 'renter' then perform app.renter_contact_update(p_admin, s -> 'p');
      else perform app.door(p_admin, 'aal2', s ->> 'call', s ->> 'name', s -> 'p');
      end case;
    end loop;
    v_after := app.agent_undo_state(c);
    -- the platform may set less than it was asked: then it is not an undo. A closed lead that was new opens as contacted, a
    -- To do that was waiting opens as open.
    v_bad := array(select k from jsonb_array_elements_text(v_plan -> 'keys') k
                    where (app.agent_undo_typed(c.tool, v_after) -> k) is distinct from (app.agent_undo_typed(c.tool, c.before) -> k)
                      and not (c.tool = 'update_lead' and k = 'status' and c.before ->> 'status' = 'new' and v_after ->> 'status' = 'contacted')
                      and not (c.tool = 'complete_todo' and v_after ->> 'status' in ('open', 'in_progress')));
    if cardinality(v_bad) > 0 then raise exception 'It cannot be put back as it was: change it on the record' using errcode = '23514'; end if;
    -- a trigger held back to the commit can message a customer too: run them now, so the check below sees it
    set constraints all immediate;
    if app.agent_undo_tells(v_event, v_texts, v_mails) then raise exception 'Undoing this would message a customer: change it on the record' using errcode = '23514'; end if;
    if not p_confirm then raise exception 'cc_undo_preview'; end if;
  exception when raise_exception then
    if sqlerrm <> 'cc_undo_preview' then raise; end if;
  end;
  if p_confirm then
    update agent_undos set changes = app.api_diff(v_before, v_after) where call_id = c.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_admin, 'agent_action_undo', 'api_calls', c.id::text, jsonb_build_object('tool', c.tool, 'target', c.target), app.api_diff(v_before, v_after));
  end if;
  return jsonb_build_object('done', p_confirm, 'changes', app.api_diff(v_before, v_after));
end $$;

-- ================================================================ the list
/* p: role, kind (did, person, failed), before (the last row's cursor), reads (the tools that change nothing), limit. */
create function app.agent_activity(p_admin uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := nullif(p ->> 'role', '');
  v_kind text := nullif(p ->> 'kind', '');
  v_at timestamptz := coalesce(nullif(split_part(coalesce(p ->> 'before', ''), '|', 1), '')::timestamptz, 'infinity');
  v_key text := coalesce(nullif(split_part(coalesce(p ->> 'before', ''), '|', 2), ''), '~');
  v_n integer := least(greatest(coalesce((p ->> 'limit')::integer, 25), 1), 100);
  v_reads text[] := array(select jsonb_array_elements_text(case when jsonb_typeof(p -> 'reads') = 'array' then p -> 'reads' else '[]'::jsonb end));
  v_rows jsonb;
begin
  perform app.assert_admin(p_admin);
  with calls as (
    select c.created_at as at, 'c' || lpad(c.id::text, 14, '0') as key, case when c.ok then 'did' else 'failed' end as kind, a.role, c.id as call_id, null::uuid as item_id, null::uuid as wa_id
      from app.agent_accounts() a cross join lateral (
        select x.id, x.created_at, x.ok from api_calls x
         where x.user_id = a.user_id and x.created_at <= v_at and (x.created_at, 'c' || lpad(x.id::text, 14, '0')) < (v_at, v_key)
           and x.tool not like '%:preview' and x.tool not like 'agent\_%' and not (x.tool = any (v_reads)) and x.tool !~ '^(list|get)_'
           and (v_kind is null or x.ok = (v_kind = 'did'))
         order by x.created_at desc, x.id desc limit v_n + 1) c
     where (v_role is null or a.role = v_role) and v_kind is distinct from 'person'
  ), items as (
    select e.finished_at, 'e' || e.id, case e.status when 'done' then 'did' when 'handed_back' then 'person' else 'failed' end, e.role, null::bigint, e.id, null::uuid
      from agent_escalations e
     where e.status in ('done', 'handed_back', 'failed') and e.finished_at is not null and (e.finished_at, 'e' || e.id) < (v_at, v_key)
       and (v_role is null or e.role = v_role) and (v_kind is null or e.status = case v_kind when 'did' then 'done' when 'person' then 'handed_back' else 'failed' end)
     order by e.finished_at desc, e.id desc limit v_n + 1
  ), was as (
    select coalesce(w.sent_at, w.failed_at), 'w' || w.id, case when w.sent_at is not null then 'did' else 'failed' end, e.role, null::bigint, null::uuid, w.id
      from agent_wa_outbox w left join agent_escalations e on e.id = w.escalation_id
     where coalesce(w.sent_at, w.failed_at) is not null and (coalesce(w.sent_at, w.failed_at), 'w' || w.id) < (v_at, v_key)
       and (v_role is null or e.role = v_role) and (v_kind is null or v_kind = case when w.sent_at is not null then 'did' else 'failed' end)
     order by 1 desc, 2 desc limit v_n + 1
  ), pg as (
    select * from (select * from calls union all select * from items union all select * from was) u order by at desc, key desc limit v_n + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', g.key, 'cursor', to_jsonb(g.at) #>> '{}' || '|' || g.key, 'at', g.at, 'kind', g.kind, 'role', g.role,
           'agent', coalesce((select r.label from agent_roles r where r.role = g.role), 'Agents')) ||
         case when g.call_id is not null then (
           select jsonb_build_object('call', c.id, 'tool', c.tool, 'error', c.error, 'record', app.agent_call_record(c),
                    'changes', case when c.ok and c.before is not null and c.after is not null then app.api_diff(c.before, c.after) else '{}'::jsonb end,
                    'undone', (select jsonb_build_object('by', coalesce(u.full_name, u.email), 'at', x.at) from agent_undos x join users u on u.id = x.undone_by where x.call_id = c.id),
                    'undo', case when c.ok then app.agent_undo_plan(c) - 'keys' - 'steps' end)
             from api_calls c where c.id = g.call_id)
         when g.item_id is not null then (
           select jsonb_build_object('number', e.number, 'title', e.title, 'text', left(e.outcome, 1200), 'todo', (select t.status from tasks t where t.id = e.task_id))
             from agent_escalations e where e.id = g.item_id)
         else (
           select jsonb_build_object('to', coalesce((select k.name from agent_wa_contacts k where k.phone = w.to_phone limit 1), 'an Admin'), 'text', left(w.body, 1200), 'error', w.last_error)
             from agent_wa_outbox w where w.id = g.wa_id) end
         order by g.at desc, g.key desc), '[]'::jsonb) into v_rows from pg g;
  return jsonb_build_object('rows', case when jsonb_array_length(v_rows) > v_n then v_rows - v_n else v_rows end,
    'next', case when jsonb_array_length(v_rows) > v_n then v_rows -> (v_n - 1) ->> 'cursor' end,
    'roles', (select coalesce(jsonb_agg(jsonb_build_array(r.role, r.label) order by r.label), '[]'::jsonb) from agent_roles r));
end $$;

create function public.server_agent_activity(p_admin uuid, p jsonb) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$ select app.agent_activity(p_admin, coalesce(p, '{}'::jsonb)) $$;
create function public.server_agent_action_undo(p_admin uuid, p_call bigint, p_confirm boolean) returns jsonb language sql volatile security definer set search_path = public, app, pg_temp as $$ select app.agent_action_undo(p_admin, p_call, coalesce(p_confirm, false)) $$;

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where (pronamespace = 'app'::regnamespace and proname in ('agent_accounts', 'agent_call_record', 'agent_undo_state', 'agent_undo_typed', 'agent_undo_plan',
      'agent_undo_fields', 'agent_undo_todo', 'agent_undo_lock', 'agent_undo_tells', 'agent_action_undo', 'agent_activity')) or (pronamespace = 'public'::regnamespace and proname in ('server_agent_activity', 'server_agent_action_undo')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Pages that an alert may open and the list of 7534 missed.
do $$
declare
  v_fn regprocedure := 'app.alert_routes()'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
begin
  if position($o$'^/admin$',$o$ in v_def) = 0 then raise exception '7560: the text to change was not found in %', v_fn; end if;
  execute replace(v_def, $o$'^/admin$',$o$, $n$'^/admin$', '^/admin/car-gaps$', '^/admin/staff/[^/]+$', '^/staff/car-gaps$',$n$);
end $$;

-- ================================================================ the table and the index, last: they lock api_calls and users
create table agent_undos (
  call_id bigint primary key references api_calls(id),
  undone_by uuid not null references users(id),
  at timestamptz not null default now(),
  changes jsonb not null default '{}'::jsonb
);
comment on table agent_undos is 'REQ-1341 (7560): an agent''s action an Admin put back, once each.';
create index agent_undos_undone_by_idx on agent_undos (undone_by);
alter table agent_undos enable row level security;
create policy admin_all on agent_undos for select to authenticated using (app.is_admin());
revoke all on agent_undos from anon, authenticated;
grant select on agent_undos to authenticated;
grant all on agent_undos to service_role;
create trigger audit_agent_undos after insert or update or delete on agent_undos for each row execute function app.audit_row();
create index api_calls_user_time_idx on api_calls (user_id, created_at desc, id desc);
