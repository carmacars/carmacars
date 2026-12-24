-- 7411 (REQ-1284; the owner, Dec 23 2026 16:44 UTC, on the card "Release this pay run now": "Yes, do it for me"): a one-time
-- approval of the held November 2026 payout run through the Admin connector. The connector never moves money; this is the one
-- exception, and it is closed after one use.
--   app.payout_run_release_once(p_by, p_month, p_total, p_expect, p_commit): settles the expenses marked Check at the amount once
--   (HST 0) and presses Approve this run (app.payout_run_approve, 7357), in one transaction. It makes no payout of its own, and
--   sets no amount, payee or bank account. Refused when: not an Admin, or an agent; used before; the run is not held; a held
--   statement is of another month; the total is not the one given; a payee is listed twice; a payout outside the run waits to be
--   sent (lifting the hold would send it too); a payout differs from its row on the page; anything differs from the preview.
--   The preview runs the very same steps and rolls them back, so what it lists is what the confirm does.
-- The connector tool payout_run_release_once: preview, then confirm with its preview_id within 10 minutes. No agent key.
-- SCHEMA_MARKER 7411. No applied migration is edited.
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

-- the payees of the run as the page shows them, each with the amount: the part that must not change between preview and confirm
create function app.payout_run_payees(p_chart jsonb) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(z.x order by z.x ->> 'type', z.x ->> 'payee_id'), '[]'::jsonb) from (
    select jsonb_build_object('type', 'owner', 'payee_id', o ->> 'owner_id', 'name', o ->> 'name', 'statement_number', o ->> 'statement_number',
                              'amount_cents', (o ->> 'to_pay_cents')::bigint) as x
      from jsonb_array_elements(p_chart -> 'owners') o where (o ->> 'to_pay_cents')::bigint > 0
    union all
    select jsonb_build_object('type', 'staff', 'payee_id', s ->> 'staff_id', 'name', s ->> 'name', 'period_start', s ->> 'period_start',
                              'amount_cents', (s ->> 'net_cents')::bigint)
      from jsonb_array_elements(p_chart -> 'staff') s where (s ->> 'net_cents')::bigint > 0) z
$$;

create function app.payout_run_release_once(p_by uuid, p_month date, p_total bigint, p_expect jsonb, p_commit boolean, p_approval text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c jsonb;
  after_c jsonb;
  v_payees jsonb;
  v_expenses jsonb := '[]'::jsonb;
  v_statements jsonb;
  v_pinned jsonb;
  v_done jsonb;
  v_ids uuid[];
  v_waiting jsonb;
  e jsonb;
  n integer;
begin
  perform app.assert_admin(p_by);
  if exists (select 1 from agent_roles where user_id = p_by) then raise exception 'An agent never releases a payout run' using errcode = '42501'; end if;
  -- one at a time, and never while the run is being built
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  perform 1 from program_settings where id = (app.settings()).id for update;
  if exists (select 1 from audit_log where action = 'payout_run_release_once') then
    raise exception 'This approval was for one run and was already used. Approve a run on Owner money > This run.' using errcode = '23514';
  end if;
  if (select payouts_held_at from program_settings where id = (app.settings()).id) is null then
    raise exception 'The payout run is not held: there is nothing to approve' using errcode = '23514';
  end if;
  perform 1 from owner_statements where status = 'draft' and held_at is not null for update;
  select coalesce(jsonb_agg(statement_number order by statement_number), '[]'::jsonb) into v_statements from owner_statements where status = 'draft' and held_at is not null;
  if v_statements = '[]'::jsonb then raise exception 'No statement is held for approval' using errcode = '23514'; end if;
  if exists (select 1 from owner_statements where status = 'draft' and held_at is not null and statement_month <> p_month) then
    raise exception 'A held statement is of another month: this approval covers % only', to_char(p_month, 'FMMonth YYYY') using errcode = '23514';
  end if;

  begin
    for e in select x from jsonb_array_elements(app.staff_payout_rows()) r cross join lateral jsonb_array_elements(r -> 'expense_checks') x loop
      perform app.payout_run_expense_settle(p_by, jsonb_build_object('id', e ->> 'id', 'corrected', true));
      v_expenses := v_expenses || jsonb_build_array(e);
    end loop;

    c := app.payout_run_chart(p_by, p_month);
    v_payees := app.payout_run_payees(c);
    v_pinned := jsonb_build_object('total_cents', (c ->> 'total_cents')::bigint, 'payees', v_payees, 'statements', v_statements, 'expenses', v_expenses);
    if p_total is null or (c ->> 'total_cents')::bigint <> p_total or (select coalesce(sum((x ->> 'amount_cents')::bigint), 0) from jsonb_array_elements(v_payees) x) <> p_total then
      raise exception 'The run comes to %, not %: nothing was approved', app.fmt_money((c ->> 'total_cents')::bigint), coalesce(app.fmt_money(p_total), 'an amount given') using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_array_elements(v_payees) x group by x ->> 'type', x ->> 'payee_id' having count(*) > 1) then
      raise exception 'A payee is in the run twice: nothing was approved' using errcode = '23514';
    end if;
    if p_commit and p_expect is distinct from v_pinned then
      raise exception 'The run changed since the preview: preview again' using errcode = '23514';
    end if;

    v_done := app.payout_run_approve(p_by);

    -- what was approved is what the page showed, payout by payout, and nothing outside the run goes with it
    after_c := app.payout_run_chart(p_by, p_month);
    if app.payout_run_payees(after_c) is distinct from v_payees or (after_c ->> 'total_cents')::bigint <> p_total then
      raise exception 'Approving would change the amounts on the page: nothing was approved' using errcode = '23514';
    end if;
    select array_agg((x ->> 'payout_id')::uuid), count(*) filter (where (x ->> 'payout_cents')::bigint is distinct from coalesce(x ->> 'to_pay_cents', x ->> 'net_cents')::bigint
                                                                    or coalesce(x ->> 'payout_status', '') not in ('pending_approval', 'approved'))
      into v_ids, n
      from (select x from jsonb_array_elements(after_c -> 'owners') x union all select x from jsonb_array_elements(after_c -> 'staff') x) r(x)
     where coalesce(x ->> 'to_pay_cents', x ->> 'net_cents')::bigint > 0;
    if n > 0 then raise exception '% payouts differ from the page: nothing was approved', n using errcode = '23514'; end if;
    select count(*) into n from payouts p where p.status in ('draft', 'pending_approval', 'approved') and p.awx_transfer_id is null and p.id <> all (v_ids);
    if n > 0 then raise exception '% payouts outside this run wait to be sent and would go with it: nothing was approved', n using errcode = '23514'; end if;

    -- who is approved but not sent yet, and why (a bank account, a pay line the site holds back)
    select coalesce(jsonb_agg(jsonb_build_object('name', x ->> 'name', 'waiting_on', x -> 'waiting_on', 'held_back', pr.why)), '[]'::jsonb) into v_waiting
      from (select x from jsonb_array_elements(after_c -> 'owners') x union all select x from jsonb_array_elements(after_c -> 'staff') x) r(x)
      left join lateral (select app.pay_line_problem(l) as why from field_pay_lines l where l.id = (x ->> 'line_id')::uuid) pr on true
     where coalesce(x ->> 'to_pay_cents', x ->> 'net_cents')::bigint > 0
       and (coalesce(x -> 'waiting_on', 'null'::jsonb) not in ('null'::jsonb, '[]'::jsonb) or pr.why is not null);

    if not p_commit then raise exception 'preview' using errcode = 'RB411'; end if;
  exception when sqlstate 'RB411' then null;   -- a preview: every step above is undone
  end;

  if p_commit then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'payout_run_release_once', 'program_settings', null, v_pinned || jsonb_build_object('held', true),
            jsonb_build_object('req', 'REQ-1284', 'approval', p_approval, 'held', false, 'result', v_done));
  end if;
  return jsonb_build_object('pinned', v_pinned, 'result', v_done, 'waiting_on', v_waiting);
end $$;

-- ================================================================ the connector
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7411;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_run jsonb;
  v_result jsonb;
  v_month constant date := date '2026-11-01';   -- the one run this was approved for
begin
  if p_tool <> 'payout_run_release_once' then return app.api_call_pre7411(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_confirm := coalesce((a ->> 'confirm')::boolean, false);
    if coalesce(v_args ->> 'total_cents', '') !~ '^[1-9][0-9]{0,9}$' then raise exception 'total_cents: the total that was approved, in cents' using errcode = '22023'; end if;
    if length(btrim(coalesce(v_args ->> 'approval', ''))) < 10 then raise exception 'approval: who approved this run, when and where' using errcode = '22023'; end if;
    if not v_confirm then
      v_run := app.payout_run_release_once(k.user_id, v_month, (v_args ->> 'total_cents')::bigint, null, false);
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, null, v_run -> 'pinned') returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes',
        'run', v_run -> 'pinned', 'waiting_on', v_run -> 'waiting_on',
        'will_do', format('Settle %s expenses at the amount once and approve the held November 2026 payout run: %s payouts, %s in all. The money is then sent by itself. It cannot be undone and works once.',
                          jsonb_array_length(v_run #> '{pinned,expenses}'), jsonb_array_length(v_run #> '{pinned,payees}'), app.fmt_money((v_run #>> '{pinned,total_cents}')::bigint)),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      v_run := app.payout_run_release_once(k.user_id, v_month, (v_args ->> 'total_cents')::bigint, pv.after, true, v_args ->> 'approval');
      update api_previews set used_at = now() where id = pv.id;
      v_result := jsonb_build_object('done', true, 'tool', p_tool) || v_run;
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, 'November 2026', v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, before, after, ok, client)
  values (k.id, k.user_id, case when v_confirm then p_tool else p_tool || ':preview' end, 'November 2026', v_args,
          case when v_confirm then v_run -> 'pinned' end, case when v_confirm then v_run -> 'result' end, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7411(text, text, jsonb, text)'::regprocedure);

-- no agent key, not even for the preview (as 6343 and 7313)
alter function app.agent_guard(text, text, boolean) rename to agent_guard_pre7411;
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_tool = 'payout_run_release_once' and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash) then
    return 'This tool is not allowed for an agent: a person does it in Admin.';
  end if;
  return app.agent_guard_pre7411(p_hash, p_tool, p_confirm);
end $$;
select pg_temp.copy_grants('app.agent_guard(text, text, boolean)'::regprocedure, 'app.agent_guard_pre7411(text, text, boolean)'::regprocedure);

revoke all on function app.payout_run_payees(jsonb), app.payout_run_release_once(uuid, date, bigint, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function app.payout_run_payees(jsonb), app.payout_run_release_once(uuid, date, bigint, jsonb, boolean, text) to service_role;
revoke all on function app.api_call_pre7411(text, text, jsonb, text), app.agent_guard_pre7411(text, text, boolean) from public, anon, authenticated;
