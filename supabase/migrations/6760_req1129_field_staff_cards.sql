-- 6760 (REQ-1129, Abbas Dec 13 2026 01:02 UTC: "Can we issue cards for field staff to use on their Apple Pay for expenses and for it
-- to be turned on and off, only when they need it?"). SCHEMA_MARKER 6760.
-- One Airwallex Issuing virtual card per field staff member, frozen (INACTIVE) by default. The database decides when it is ON
-- (app.staff_card_want): while the person is clocked in on a field shift AND has a field job that is active or about to start, or
-- for a time an Admin chose. ON carries a spend limit; off, Airwallex blocks every transaction, Apple Pay included. The job in
-- web/src/server/staff-cards.ts only talks to Airwallex and records the answers (public.server_staff_card_*). Each purchase on
-- the card becomes a vendor invoice in review (Expenses) with a Finance To do asking for the receipt. Everything is gated by
-- program_settings.field_cards_on, OFF until Issuing is enabled in the Airwallex dashboard. Airwallex only: no other provider.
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

-- ================================================================ 1. the settings
alter table program_settings
  add column if not exists field_cards_on boolean not null default false,
  add column if not exists field_cards_limit_cents integer not null default 20000 check (field_cards_limit_cents between 1000 and 500000);
comment on column program_settings.field_cards_on is 'REQ-1129 (6760): field staff expense cards (Airwallex Issuing) may be switched on. Off: every card is held frozen. Turn on only after Issuing is enabled at Airwallex.';
comment on column program_settings.field_cards_limit_cents is 'REQ-1129 (6760): the spend limit (cents) on a field staff card while it is on, per transaction and per day.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ 2. the cards and their purchases
create table staff_cards (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references users (id),
  state              text not null default 'requested' check (state in ('requested', 'holder_pending', 'issued', 'closing', 'closed')),
  holder_id          text,
  card_id            text unique,
  last4              text check (last4 ~ '^[0-9]{4}$'),
  is_on              boolean not null default false,      -- what Airwallex has (ACTIVE) as far as we know
  applied_limit_cents integer,
  manual_until       timestamptz,                         -- an Admin switched it on until then
  manual_limit_cents integer check (manual_limit_cents is null or manual_limit_cents between 1000 and 500000),
  manual_by          uuid references users (id),
  last_error         text check (char_length(last_error) <= 500),
  attempts           integer not null default 0,
  synced_at          timestamptz,
  txns_checked_at    timestamptz,
  requested_by       uuid references users (id),
  created_at         timestamptz not null default now(),
  closed_at          timestamptz
);
comment on table staff_cards is 'REQ-1129 (6760): one Airwallex Issuing virtual card per field staff member, frozen unless app.staff_card_want says on. No card number is ever stored here.';
create unique index staff_cards_one_live on staff_cards (user_id) where state <> 'closed';
create index staff_cards_user_idx on staff_cards (user_id);
create index staff_cards_by_idx on staff_cards (requested_by) where requested_by is not null;
create index staff_cards_manual_by_idx on staff_cards (manual_by) where manual_by is not null;
alter table staff_cards enable row level security;
revoke all on staff_cards from public, anon, authenticated;
grant all on staff_cards to service_role;
create policy admin_all on staff_cards for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_staff_cards after insert or update or delete on staff_cards for each row execute function app.audit_row();

create table staff_card_txns (
  id              uuid primary key default gen_random_uuid(),
  card_row        uuid not null references staff_cards (id),
  txn_id          text not null unique,
  status          text,
  amount_cents    bigint not null,
  currency        text not null default 'CAD',
  merchant        text check (char_length(merchant) <= 200),
  occurred_at     timestamptz not null,
  field_job_id    uuid references field_jobs (id),
  vendor_invoice_id uuid references vendor_invoices (id),
  created_at      timestamptz not null default now()
);
comment on table staff_card_txns is 'REQ-1129 (6760): purchases on a field staff card as Airwallex reports them; each counted one becomes a vendor invoice in review.';
create index staff_card_txns_card_idx on staff_card_txns (card_row, occurred_at desc);
create index staff_card_txns_job_idx on staff_card_txns (field_job_id) where field_job_id is not null;
create index staff_card_txns_invoice_idx on staff_card_txns (vendor_invoice_id) where vendor_invoice_id is not null;
alter table staff_card_txns enable row level security;
revoke all on staff_card_txns from public, anon, authenticated;
grant all on staff_card_txns to service_role;
create policy admin_all on staff_card_txns for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_staff_card_txns after insert or update or delete on staff_card_txns for each row execute function app.audit_row();

-- ================================================================ 3. when a card is on
-- {on, why, limit_cents}. The master switch off, or an expired Admin switch, means off. Why: 'manual' (an Admin), 'job' (clocked in
-- on a field shift with a job active or starting within 6 hours, or a job under way).
create function app.staff_card_want(p_user uuid, p_manual_until timestamptz, p_manual_limit integer) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_limit integer := (app.settings()).field_cards_limit_cents;
begin
  if not (app.settings()).field_cards_on then return jsonb_build_object('on', false, 'why', 'switch_off', 'limit_cents', v_limit); end if;
  if p_manual_until is not null and p_manual_until > now() then
    return jsonb_build_object('on', true, 'why', 'manual', 'limit_cents', coalesce(p_manual_limit, v_limit));
  end if;
  if exists (select 1 from field_jobs j where j.assigned_to = p_user and j.status = 'in_progress')
     or (exists (select 1 from field_shifts s where s.staff_id = p_user and s.ended_at is null and s.voided_at is null)
         and exists (select 1 from field_jobs j where j.assigned_to = p_user and j.status in ('scheduled', 'acknowledged')
                       and j.scheduled_at between now() - interval '6 hours' and now() + interval '6 hours')) then
    return jsonb_build_object('on', true, 'why', 'job', 'limit_cents', v_limit);
  end if;
  return jsonb_build_object('on', false, 'why', 'idle', 'limit_cents', v_limit);
end $$;
revoke all on function app.staff_card_want(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function app.staff_card_want(uuid, timestamptz, integer) to service_role;

-- ================================================================ 4. the job's side (the server only)
-- every live card with what it should be now; the job changes Airwallex to match and reports back
create function public.server_staff_cards_plan() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'user_id', c.user_id, 'state', c.state, 'holder_id', c.holder_id, 'card_id', c.card_id, 'is_on', c.is_on,
    'applied_limit_cents', c.applied_limit_cents, 'name', u.full_name, 'email', u.email, 'txns_checked_at', c.txns_checked_at,
    'want', app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents)) order by c.created_at), '[]'::jsonb)
  from staff_cards c join users u on u.id = c.user_id where c.state <> 'closed'
$$;

-- the job's answer for one card: {state, holder_id, card_id, last4, is_on, applied_limit_cents, error, checked_txns}
create function public.server_staff_card_result(p_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  c staff_cards;
  v_was boolean;
begin
  select * into c from staff_cards where id = p_id for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  v_was := c.is_on;
  update staff_cards set
    state = coalesce(nullif(p ->> 'state', ''), state),
    holder_id = coalesce(nullif(p ->> 'holder_id', ''), holder_id),
    card_id = coalesce(nullif(p ->> 'card_id', ''), card_id),
    last4 = coalesce(nullif(p ->> 'last4', ''), last4),
    is_on = coalesce((p ->> 'is_on')::boolean, is_on),
    applied_limit_cents = case when p ? 'applied_limit_cents' then (p ->> 'applied_limit_cents')::integer else applied_limit_cents end,
    last_error = case when p ? 'error' then left(nullif(p ->> 'error', ''), 500) else null end,
    attempts = case when p ? 'error' then attempts + 1 else 0 end,
    synced_at = now(),
    txns_checked_at = case when coalesce((p ->> 'checked_txns')::boolean, false) then now() else txns_checked_at end,
    closed_at = case when coalesce(nullif(p ->> 'state', ''), state) = 'closed' then now() else closed_at end
   where id = c.id;
  if p ? 'error' and c.attempts + 1 >= 3 then
    perform app.raise_task(p_type => 'staff_card_problem', p_title => 'A field staff card could not be updated at Airwallex',
      p_detail => 'Card for ' || (select full_name from users where id = c.user_id) || ': ' || left(p ->> 'error', 300) || '. Open Field jobs > Field staff cards.',
      p_priority => 'high', p_dedupe => 'staff_card_problem:' || c.id, p_queue => 'admin');
  end if;
  if (p ->> 'is_on') is not null and (p ->> 'is_on')::boolean is distinct from v_was then
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (null, case when (p ->> 'is_on')::boolean then 'staff_card_on' else 'staff_card_off' end, 'staff_cards', c.id::text,
            jsonb_build_object('why', p ->> 'why', 'limit_cents', p -> 'applied_limit_cents'));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- a purchase on a card: {card_id, txn_id, status, amount_cents, currency, merchant, occurred_at, counts}. A counted one in CAD
-- becomes a vendor invoice in review and a Finance To do for the receipt; the field job is the one the person was on.
create function public.server_staff_card_txn(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  c staff_cards;
  v_t staff_card_txns;
  v_job uuid;
  v_inv uuid;
  v_name text;
  v_merchant text := left(coalesce(nullif(btrim(p ->> 'merchant'), ''), 'Card purchase'), 160);
  v_cents bigint := (p ->> 'amount_cents')::bigint;
  v_at timestamptz := (p ->> 'occurred_at')::timestamptz;
begin
  select * into c from staff_cards where card_id = p ->> 'card_id';
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_card'); end if;
  select * into v_t from staff_card_txns where txn_id = p ->> 'txn_id';
  if v_t.id is not null then
    update staff_card_txns set status = p ->> 'status' where id = v_t.id;
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  select j.id into v_job from field_jobs j where j.assigned_to = c.user_id and j.status in ('in_progress', 'acknowledged', 'scheduled', 'done')
     and j.scheduled_at between v_at - interval '12 hours' and v_at + interval '12 hours'
   order by (j.status = 'in_progress') desc, abs(extract(epoch from (j.scheduled_at - v_at))) limit 1;
  insert into staff_card_txns (card_row, txn_id, status, amount_cents, currency, merchant, occurred_at, field_job_id)
  values (c.id, p ->> 'txn_id', p ->> 'status', v_cents, upper(coalesce(p ->> 'currency', 'CAD')), v_merchant, v_at, v_job) returning * into v_t;
  if coalesce((p ->> 'counts')::boolean, false) and v_cents > 0 and v_t.currency = 'CAD' then
    select full_name into v_name from users where id = c.user_id;
    insert into vendor_invoices (source, submitted_by, vendor, invoice_on, amount_cents, description, hints, note)
    values ('capture', c.user_id, v_merchant, (v_at at time zone 'America/Toronto')::date, v_cents,
            'Paid on ' || coalesce(v_name, 'field staff') || '''s expense card' || case when v_job is not null then ' (field job ' || left(v_job::text, 8) || ')' else '' end,
            jsonb_build_object('staff_card_txn', v_t.txn_id, 'field_job_id', v_job, 'staff', c.user_id, 'total_includes_hst', true),
            'Amount is the card total with HST: split the HST when filing.')
    returning id into v_inv;
    update staff_card_txns set vendor_invoice_id = v_inv where id = v_t.id;
    perform app.raise_task(p_type => 'staff_card_receipt', p_title => 'Receipt needed: ' || v_merchant || ' $' || to_char(v_cents / 100.0, 'FM999990.00'),
      p_detail => coalesce(v_name, 'A field staff member') || ' paid this on the expense card. Get the receipt (they can text or email it to receipts@in.carmacars.ca), then file the invoice in Expenses.',
      p_related_table => 'vendor_invoices', p_related_id => v_inv, p_priority => 'normal', p_dedupe => 'staff_card_receipt:' || v_t.txn_id, p_queue => 'finance');
  end if;
  return jsonb_build_object('ok', true, 'vendor_invoice_id', v_inv);
end $$;

-- the job runs when a card has to be changed at Airwallex, or its purchases are due to be read
alter function app.server_jobs_due() rename to server_jobs_due_pre6760;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.server_jobs_due_pre6760() || jsonb_build_object('staff_cards', exists (select 1 from staff_cards c
    where c.state <> 'closed' and c.attempts < 5
      and ((app.settings()).field_cards_on or c.is_on)
      and (c.state in ('holder_pending', 'closing')
        or (c.state = 'issued' and (c.is_on is distinct from (app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents) ->> 'on')::boolean
              or (c.is_on and c.applied_limit_cents is distinct from (app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents) ->> 'limit_cents')::integer)
              or c.txns_checked_at is null or c.txns_checked_at < now() - interval '15 minutes')))));
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre6760()'::regprocedure);

-- ================================================================ 5. the Admin's side
create function app.staff_cards_list(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin manages field staff cards' using errcode = '42501'; end if;
  return jsonb_build_object(
    'switch_on', (app.settings()).field_cards_on, 'limit_cents', (app.settings()).field_cards_limit_cents,
    'cards', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'user_id', c.user_id, 'name', coalesce(u.full_name, u.email), 'state', c.state, 'last4', c.last4, 'is_on', c.is_on,
        'want', app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents), 'manual_until', c.manual_until, 'error', c.last_error,
        'synced_at', c.synced_at,
        'txns', coalesce((select jsonb_agg(jsonb_build_object('merchant', t.merchant, 'amount_cents', t.amount_cents, 'at', t.occurred_at, 'status', t.status,
                  'vendor_invoice_id', t.vendor_invoice_id, 'field_job_id', t.field_job_id) order by t.occurred_at desc)
                  from (select * from staff_card_txns x where x.card_row = c.id order by x.occurred_at desc limit 10) t), '[]'::jsonb)) order by u.full_name)
      from staff_cards c join users u on u.id = c.user_id where c.state <> 'closed'), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(u.full_name, u.email), 'email', u.email) order by u.full_name)
      from users u where u.status = 'active' and app.is_staff(u.id) and not app.user_is_admin(u.id)
       and not exists (select 1 from staff_cards c where c.user_id = u.id and c.state <> 'closed')), '[]'::jsonb));
end $$;

-- p {act: request | on | off | close, user | id, minutes, limit_cents}
create function app.staff_card_do(p_by uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  c staff_cards;
  v_act text := p ->> 'act';
  v_min integer := least(coalesce((p ->> 'minutes')::integer, 240), 1440);
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin manages field staff cards' using errcode = '42501'; end if;
  if v_act = 'request' then
    if not exists (select 1 from users u where u.id::text = p ->> 'user' and u.status = 'active' and app.is_staff(u.id)) then raise exception 'That person is not active staff' using errcode = '22023'; end if;
    insert into staff_cards (user_id, requested_by) values ((p ->> 'user')::uuid, p_by)
      on conflict (user_id) where state <> 'closed' do update set last_error = null returning * into c;
    return jsonb_build_object('ok', true, 'id', c.id, 'state', c.state);
  end if;
  select * into c from staff_cards where id::text = p ->> 'id' for update;
  if c.id is null or c.state = 'closed' then raise exception 'That card is not live' using errcode = 'P0002'; end if;
  if v_act = 'on' then
    if not (app.settings()).field_cards_on then raise exception 'Field staff cards are switched off in Program settings (Issuing is not enabled yet)' using errcode = '22023'; end if;
    if c.state <> 'issued' then raise exception 'The card is not issued yet' using errcode = '22023'; end if;
    update staff_cards set manual_until = now() + make_interval(mins => v_min), manual_by = p_by, manual_limit_cents = nullif((p ->> 'limit_cents')::integer, 0), attempts = 0 where id = c.id;
  elsif v_act = 'off' then
    update staff_cards set manual_until = null, manual_by = p_by, attempts = 0 where id = c.id;
  elsif v_act = 'close' then
    update staff_cards set state = case when c.card_id is null then 'closed' else 'closing' end, manual_until = null, attempts = 0,
                           closed_at = case when c.card_id is null then now() else null end where id = c.id;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'staff_card_' || v_act, 'staff_cards', c.id::text, jsonb_build_object('minutes', case when v_act = 'on' then v_min end, 'limit_cents', p -> 'limit_cents'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.staff_cards_list(uuid, jsonb), app.staff_card_do(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_cards_list(uuid, jsonb), app.staff_card_do(uuid, jsonb) to service_role;

-- the Admin setting: on and the limit (the call also covers the switch, never the card)
create function app.staff_cards_settings(p_by uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin manages field staff cards' using errcode = '42501'; end if;
  update program_settings set field_cards_on = coalesce((p ->> 'on')::boolean, field_cards_on),
         field_cards_limit_cents = coalesce((p ->> 'limit_cents')::integer, field_cards_limit_cents) where id = (app.settings()).id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'staff_cards_settings', 'program_settings', null, p);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.staff_cards_settings(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_cards_settings(uuid, jsonb) to service_role;

-- the person's own card on their field portal: the state and what to do, never a number
create function app.staff_card_mine(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select jsonb_build_object('state', c.state, 'last4', c.last4, 'is_on', c.is_on, 'why', app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents) ->> 'why',
           'limit_cents', (app.staff_card_want(c.user_id, c.manual_until, c.manual_limit_cents) ->> 'limit_cents')::integer,
           'receipts_missing', (select count(*) from staff_card_txns t join vendor_invoices v on v.id = t.vendor_invoice_id where t.card_row = c.id and v.status = 'review'))
      from staff_cards c where c.user_id = p_user and c.state not in ('closed') limit 1),
    -- no card yet: the person may ask for one themselves once cards are switched on
    (select jsonb_build_object('state', 'none', 'can_request', true, 'name', coalesce(u.full_name, ''), 'email', u.email)
      from users u where u.id = p_user and u.status = 'active' and app.is_staff(u.id) and (app.settings()).field_cards_on),
    'null'::jsonb)
$$;
revoke all on function app.staff_card_mine(uuid) from public, anon, authenticated;
grant execute on function app.staff_card_mine(uuid) to service_role;

-- the person asks for their own card: the row opens here, then the server sends their own date of birth and address to Airwallex (never kept)
create function app.staff_card_self(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare c staff_cards;
begin
  if not (app.settings()).field_cards_on then raise exception 'Expense cards are not switched on yet' using errcode = '22023'; end if;
  if not exists (select 1 from users u where u.id = p_user and u.status = 'active' and app.is_staff(u.id)) then raise exception 'Only active staff can ask for a card' using errcode = '42501'; end if;
  if exists (select 1 from staff_cards where user_id = p_user and state not in ('closed', 'requested')) then raise exception 'You already have an expense card' using errcode = '22023'; end if;
  insert into staff_cards (user_id, requested_by) values (p_user, p_user)
    on conflict (user_id) where state <> 'closed' do update set last_error = null returning * into c;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_user, 'staff_card_self_request', 'staff_cards', c.id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;
revoke all on function app.staff_card_self(uuid) from public, anon, authenticated;
grant execute on function app.staff_card_self(uuid) to service_role;

-- ================================================================ 6. the door
-- No new layer: the door is a chain of renamed copies and a stack of them is at Postgres' 2 MB stack limit (a layer more made the
-- assistant's Confirm, which calls the door from inside the door, fail with "stack depth limit exceeded"). So this replaces the
-- newest layer (6730) in place: its own branch unchanged, mine added, the rest still handed to door_pre6730.
create or replace function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call = 'ops_read' and p_name = 'catchup_tagged') or (p_call = 'ops_do' and p_name = 'catchup_report_set') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'catchup_tagged' then app.catchup_tagged(p_user) else app.catchup_report_set(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  if p_call in ('ops_do', 'admin_do') and p_name in ('staff_card_do', 'staff_cards_settings') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'staff_card_do' then app.staff_card_do(p_user, v) else app.staff_cards_settings(p_user, v) end;
  end if;
  if p_call in ('ops_read', 'admin_read') and p_name = 'staff_cards' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_cards_list(p_user, v);
  end if;
  if p_call in ('ops_read', 'va_read', 'field_read') and p_name = 'staff_card_mine' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_card_mine(p_user);
  end if;
  if p_call in ('field_do', 'va_do') and p_name = 'staff_card_self' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_card_self(p_user);
  end if;
  return app.door_pre6730(p_user, p_aal, p_call, p_name, p);
end $$;

grant execute on function public.server_staff_cards_plan(), public.server_staff_card_result(uuid, jsonb), public.server_staff_card_txn(jsonb) to service_role;
revoke all on function public.server_staff_cards_plan(), public.server_staff_card_result(uuid, jsonb), public.server_staff_card_txn(jsonb) from public, anon, authenticated;
