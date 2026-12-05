-- 5612: REQ-649. The owner: Admin can waive the management fee on one owner statement, with a note. The fee returns on the
-- next statement. This is not a change to the owner's terms and not a reissue of an old statement by hand.
--   1. owner_fee_waivers: one row per owner and statement month, with the note and who waived it.
--   2. app.owner_period_rentals (2781) is wrapped: for a waived owner and month the Revenue Share of every rental row is 0 and
--      the amount of the row is the Owner Revenue less nothing (the fee is added back to the row's amount). The statement
--      builder, the PDF, the portal and the payout all read these rows, so one place changes. A later month is not waived.
--   3. app.owner_statement_waive_fee(p_by, p): Admin waives (or, with undo, removes the waiver of) the fee of one statement,
--      with a note of at least 3 characters. A draft statement is rebuilt; an approved statement not paid out is recomputed
--      (void, rebuild, approve, with the audit line of 3111). A paid statement is not changed.
--   4. The Admin door ops_do 'statement_waive_fee'; the statement breakdown carries fee_waived (note and time) for Admin and
--      the portal statement carries fee_waived without the note for the Owner.
-- No applied migration is edited: functions are wrapped (_pre5612).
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

-- ================================================================ 1. the waivers
create table owner_fee_waivers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners (id),
  statement_month date not null,
  note text not null check (length(btrim(note)) >= 3),
  waived_by uuid references users (id),
  created_at timestamptz not null default now(),
  unique (owner_id, statement_month)
);
comment on table owner_fee_waivers is 'REQ-649 (5612): the management fee (Revenue Share) is not taken on this owner''s statement for this month. Does not touch the terms; the next month takes the fee again.';
alter table owner_fee_waivers enable row level security;
revoke all on owner_fee_waivers from public, anon, authenticated;
grant all on owner_fee_waivers to service_role;
create policy admin_all on owner_fee_waivers for all to authenticated using (app.is_admin()) with check (app.is_admin());
grant select, insert, update on owner_fee_waivers to authenticated;
create trigger audit_owner_fee_waivers after insert or update or delete on owner_fee_waivers for each row execute function app.audit_row();

-- ================================================================ 2. the statement rows
alter function app.owner_period_rentals(uuid, uuid, date) rename to owner_period_rentals_pre5612;
create function app.owner_period_rentals(p_owner uuid, p_vehicle uuid, p_end date)
returns table (booking_id uuid, booking_number text, starts_on date, ends_on date, partial boolean, days_through integer, prior_days integer,
               total_days integer, rental_charge_cents bigint, mileage_overage_cents bigint, refunds_cents bigint, chargebacks_cents bigint,
               kickback_cents bigint, owner_revenue_cents bigint, revenue_share_cents bigint, amount_cents bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with w as (
    select exists (select 1 from owner_fee_waivers f where f.owner_id = p_owner and app.statement_period_end(f.statement_month) = p_end) as waived
  )
  select x.booking_id, x.booking_number, x.starts_on, x.ends_on, x.partial, x.days_through, x.prior_days, x.total_days,
         x.rental_charge_cents, x.mileage_overage_cents, x.refunds_cents, x.chargebacks_cents, x.kickback_cents, x.owner_revenue_cents,
         case when w.waived then 0::bigint else x.revenue_share_cents end,
         case when w.waived then x.amount_cents + x.revenue_share_cents else x.amount_cents end
    from app.owner_period_rentals_pre5612(p_owner, p_vehicle, p_end) x, w
$$;
select pg_temp.copy_grants('app.owner_period_rentals(uuid, uuid, date)'::regprocedure, 'app.owner_period_rentals_pre5612(uuid, uuid, date)'::regprocedure);
revoke all on function app.owner_period_rentals_pre5612(uuid, uuid, date) from public, anon, authenticated;
grant execute on function app.owner_period_rentals_pre5612(uuid, uuid, date) to service_role;

-- ================================================================ 3. Admin waives or restores the fee
create function app.owner_statement_waive_fee(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  st owner_statements;
  v_note text := btrim(coalesce(p ->> 'note', ''));
  v_undo boolean := coalesce((p ->> 'undo')::boolean, false);
  v_id uuid;
  v_had boolean;
begin
  perform app.assert_admin(p_by);
  select * into st from owner_statements where id::text = p ->> 'id' for update;
  if st.id is null then raise exception 'Statement not found' using errcode = 'P0002'; end if;
  if st.status not in ('draft', 'approved') then
    raise exception 'Statement % is %: only a draft or an approved statement not paid out is changed', st.statement_number, st.status using errcode = '23514';
  end if;
  select exists (select 1 from owner_fee_waivers where owner_id = st.owner_id and statement_month = st.statement_month) into v_had;
  if v_undo then
    if not v_had then raise exception 'The management fee is not waived on this statement' using errcode = '23514'; end if;
    delete from owner_fee_waivers where owner_id = st.owner_id and statement_month = st.statement_month;
  else
    if length(v_note) < 3 then raise exception 'Write a note: why the management fee is waived' using errcode = '22023'; end if;
    if v_had then raise exception 'The management fee is already waived on this statement' using errcode = '23514'; end if;
    insert into owner_fee_waivers (owner_id, statement_month, note, waived_by) values (st.owner_id, st.statement_month, v_note, p_by);
  end if;
  if st.status = 'draft' then
    v_id := app.build_owner_statement(st.owner_id, st.statement_month, p_by);
  else
    v_id := app.owner_statement_recompute(st.id, p_by, case when v_undo then 'Management fee waiver removed' else 'Management fee waived: ' || v_note end);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, case when v_undo then 'owner_fee_unwaived' else 'owner_fee_waived' end, 'owner_statements', st.id::text,
          jsonb_build_object('statement_number', st.statement_number, 'revenue_share_cents', st.revenue_share_cents, 'payout_cents', st.payout_cents),
          jsonb_build_object('statement_id', v_id, 'note', nullif(v_note, ''), 'revenue_share_cents', (select revenue_share_cents from owner_statements where id = v_id),
                             'payout_cents', (select payout_cents from owner_statements where id = v_id)));
  return jsonb_build_object('id', v_id, 'waived', not v_undo);
end $$;
revoke all on function app.owner_statement_waive_fee(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_statement_waive_fee(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5612;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call = 'ops_do' and p_name = 'statement_waive_fee' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_statement_waive_fee(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5612(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5612(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5612(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5612(uuid, text, text, text, jsonb) to service_role;

-- ================================================================ 4. the statement pages
alter function app.owner_statement_breakdown(uuid, uuid) rename to owner_statement_breakdown_pre5612;
create function app.owner_statement_breakdown(p_statement uuid, p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when x.r is null or jsonb_typeof(x.r) <> 'object' then x.r
         else x.r || jsonb_build_object('fee_waived', (select jsonb_build_object('note', f.note, 'at', f.created_at)
                                                         from owner_statements s join owner_fee_waivers f on f.owner_id = s.owner_id and f.statement_month = s.statement_month
                                                        where s.id = p_statement and s.status <> 'void')) end
    from (select app.owner_statement_breakdown_pre5612(p_statement, p_by) as r) x
$$;
select pg_temp.copy_grants('app.owner_statement_breakdown(uuid, uuid)'::regprocedure, 'app.owner_statement_breakdown_pre5612(uuid, uuid)'::regprocedure);
revoke all on function app.owner_statement_breakdown_pre5612(uuid, uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_breakdown_pre5612(uuid, uuid) to service_role;

alter function app.owner_portal_statement(uuid, uuid) rename to owner_portal_statement_pre5612;
create function app.owner_portal_statement(p_by uuid, p_statement uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when x.r is null or jsonb_typeof(x.r) <> 'object' then x.r
         else (x.r - 'fee_waived') || jsonb_build_object('fee_waived', (select jsonb_build_object('at', f.created_at)
                                                         from owner_statements s join owner_fee_waivers f on f.owner_id = s.owner_id and f.statement_month = s.statement_month
                                                        where s.id = p_statement and s.status <> 'void')) end
    from (select app.owner_portal_statement_pre5612(p_by, p_statement) as r) x
$$;
select pg_temp.copy_grants('app.owner_portal_statement(uuid, uuid)'::regprocedure, 'app.owner_portal_statement_pre5612(uuid, uuid)'::regprocedure);
revoke all on function app.owner_portal_statement_pre5612(uuid, uuid) from public, anon, authenticated;
grant execute on function app.owner_portal_statement_pre5612(uuid, uuid) to service_role;
