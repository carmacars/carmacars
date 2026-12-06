-- 6060 (REQ-793): every payout goes out through Airwallex (owner statements, staff pay runs, referral partner commissions),
-- approved one by one during the Sunday Admin call. No applied migration is edited; each function is wrapped.
--   1. A weekly payout run: app.payout_run_build makes a payout (status pending_approval) for every approved statement,
--      approved staff pay line and approved partner commission that has no live payout yet. It runs when the Admin call
--      deck is built (the day before the call and in the 3 hours before it) and from Admin > Owner money > Payouts.
--   2. payout_sources ties each statement, pay line and commission to its payout. A unique index lets one source sit on one
--      live payout only, so nothing can be paid twice. A failed or cancelled payout releases its sources for the next run.
--   3. Approval only during the Admin call (from 30 minutes before it starts until 4 hours after it ends): Approve on the
--      deck's Payouts slide, or Approve on the Payouts tab while the call is on. At any other time it is refused.
--   4. The server (web/src/server/airwallex-payouts.ts, the payouts job every 5 minutes) sends an approved payout through
--      Airwallex to the payee's current, verified Canadian bank account. server_payout_claim checks everything again under a
--      row lock first (the switch, the approval, each source still unpaid and the same amount); the request id is the
--      payout's own, so a retry never moves money twice. Paid, the existing steps record it (statement paid, pay line paid,
--      partner commissions paid) and their emails go. Failed, the payout is marked failed, its sources go back to the next
--      run and the Admins are alerted.
--   5. Referral partners give their bank details on their own portal page; an Admin verifies them, as for owners and staff.
--   6. The switch: program_settings.payouts_airwallex_on, on by default (Abbas, Dec 6). Off, nothing is sent.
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

-- ================================================================ 1. the switch
alter table program_settings add column if not exists payouts_airwallex_on boolean not null default true;
comment on column program_settings.payouts_airwallex_on is 'REQ-793 (6060): approved payouts go out through Airwallex automatically. Off: nothing is sent.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ 2. partner bank details
create table if not exists referral_partner_payout_accounts (
  id              uuid primary key default gen_random_uuid(),
  partner_id      uuid not null references referral_partners (id) on delete cascade,
  account_holder  text not null check (length(btrim(account_holder)) between 2 and 120),
  institution_no  text not null check (institution_no ~ '^\d{3}$'),
  transit_no      text not null check (transit_no ~ '^\d{5}$'),
  account_no      text not null,            -- application-layer encrypted (web/src/server/crypto.ts)
  account_last4   text not null check (account_last4 ~ '^\d{4}$'),
  key_version     integer,
  is_current      boolean not null default false,
  verified_at     timestamptz,
  verified_by     uuid references users (id),
  verified_method text check (verified_method is null or length(verified_method) <= 200),
  created_at      timestamptz not null default now()
);
create unique index if not exists referral_partner_payout_accounts_current on referral_partner_payout_accounts (partner_id) where is_current;
comment on table referral_partner_payout_accounts is 'REQ-793 (6060): a referral partner''s Canadian bank account for payouts, entered on the partner''s portal page; in use once an Admin verifies it.';

-- ================================================================ 3. payouts: partners, staff pay, Airwallex
alter table payouts add column if not exists referral_partner_id uuid references referral_partners (id),
  add column if not exists field_pay_line_id uuid references field_pay_lines (id),
  add column if not exists call_deck_id uuid references admin_call_decks (id),
  add column if not exists call_approved_by uuid references users (id),
  add column if not exists call_approved_at timestamptz,
  add column if not exists awx_account_id uuid,
  add column if not exists awx_beneficiary_id text,
  add column if not exists awx_request_id text unique,
  add column if not exists awx_transfer_id text unique,
  add column if not exists awx_status text,
  add column if not exists awx_claimed_at timestamptz,
  add column if not exists awx_checked_at timestamptz,
  add column if not exists awx_error text,
  add column if not exists awx_attempts integer not null default 0,
  add column if not exists partner_notice text check (partner_notice is null or partner_notice in ('partner_payout_bank_needed', 'partner_payout_sent'));
alter table payouts drop constraint if exists payouts_payee_type_check;
alter table payouts add constraint payouts_payee_type_check check (payee_type in ('owner', 'field_staff', 'investor', 'referral_partner'));
alter table payouts drop constraint if exists payouts_referral_partner_check;
alter table payouts add constraint payouts_referral_partner_check check ((payee_type = 'referral_partner') = (referral_partner_id is not null));
alter table payouts drop constraint if exists payouts_kind_check;
alter table payouts add constraint payouts_kind_check check (kind in (
  'owner_statement', 'turo_only_statement', 'prepaid_refund', 'total_loss_balance', 'claim_profit',
  'kickback_payroll', 'investor_return', 'investor_redemption', 'other', 'staff_pay', 'partner_commission'));
alter table payouts drop constraint if exists payouts_staff_pay_check;
alter table payouts add constraint payouts_staff_pay_check check (kind <> 'staff_pay' or (field_pay_line_id is not null and payee_type = 'field_staff'));
alter table payouts drop constraint if exists payouts_call_check;
alter table payouts add constraint payouts_call_check check ((call_approved_at is null) = (call_approved_by is null));
comment on column payouts.call_approved_at is 'REQ-793 (6060): when an Admin approved this payout during the Sunday Admin call; Airwallex sends only a payout with it.';
comment on column payouts.awx_request_id is 'REQ-793 (6060): the request id sent to Airwallex, set once (the payout''s own); a retry with it never makes a second transfer.';

-- the amount and the request id never change once the payout is approved or sent
create function app.payouts_locked() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if new.amount_cents is distinct from old.amount_cents and (old.status not in ('draft', 'pending_approval') or old.call_approved_at is not null) then
    raise exception 'The amount of an approved payout cannot change: cancel it and build the run again' using errcode = '23514';
  end if;
  if old.awx_request_id is not null and new.awx_request_id is distinct from old.awx_request_id then
    raise exception 'The Airwallex request of a payout cannot change' using errcode = '23514';
  end if;
  if old.awx_transfer_id is not null and new.awx_transfer_id is distinct from old.awx_transfer_id then
    raise exception 'The Airwallex transfer of a payout cannot change' using errcode = '23514';
  end if;
  -- once claimed for Airwallex, only the payouts job (or an Admin's checked "not sent at Airwallex") changes the status:
  -- no hand "paid" or "cancel" while a transfer may exist (the check runs on the locked row, so a race cannot pass it)
  if old.awx_request_id is not null and old.status not in ('failed', 'cancelled') and new.status is distinct from old.status
     and coalesce(current_setting('app.payout_awx', true), '') <> 'on' then
    raise exception 'Airwallex is sending this payout: it is recorded by itself when Airwallex answers. Do not pay or cancel it by hand.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists payouts_locked on payouts;
create trigger payouts_locked before update on payouts for each row execute function app.payouts_locked();

-- a cancelled or failed payout gives its sources back to the next run (not one returned after it was paid: that stays
-- recorded as paid until an Admin looks, so nothing is sent twice by itself)
create function app.payouts_release() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status in ('cancelled', 'failed') and old.status is distinct from new.status and old.status <> 'paid' then
    update payout_sources set released_at = now() where payout_id = new.id and released_at is null;
  end if;
  return null;
end $$;

-- one live payout a statement; a failed one no longer holds it (so the next run can build it again)
drop index if exists payouts_one_per_statement;
create unique index payouts_one_per_statement on payouts (owner_statement_id) where status not in ('cancelled', 'failed');

create table if not exists payout_sources (
  id          uuid primary key default gen_random_uuid(),
  payout_id   uuid not null references payouts (id) on delete cascade,
  source      text not null check (source in ('owner_statement', 'field_pay_line', 'partner_earning')),
  source_id   uuid not null,
  amount_cents bigint not null,
  released_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists payout_sources_live on payout_sources (source, source_id) where released_at is null;
create index if not exists payout_sources_payout on payout_sources (payout_id);
drop trigger if exists payouts_release on payouts;
create trigger payouts_release after update of status on payouts for each row execute function app.payouts_release();
comment on table payout_sources is 'REQ-793 (6060): what a payout pays (an owner statement, a staff pay line, a partner commission). One live payout per source (payout_sources_live): nothing is paid twice.';

create table if not exists airwallex_beneficiaries (
  id             uuid primary key default gen_random_uuid(),
  account_table  text not null check (account_table in ('owner_payout_accounts', 'staff_payout_accounts', 'referral_partner_payout_accounts')),
  account_id     uuid not null unique,
  beneficiary_id text not null unique,
  account_last4  text,
  created_at     timestamptz not null default now()
);
comment on table airwallex_beneficiaries is 'REQ-793 (6060): the Airwallex beneficiary made for one verified bank account (a new account gets a new one).';

do $$
declare t text;
begin
  foreach t in array array['referral_partner_payout_accounts', 'payout_sources', 'airwallex_beneficiaries'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('drop policy if exists admin_read on %I', t);
    execute format('create policy admin_read on %I for select to authenticated using (app.is_admin())', t);
    execute format('drop trigger if exists %I on %I', 'audit_' || t, t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function app.audit_row()', 'audit_' || t, t);
  end loop;
end $$;

-- live sources of the payouts made before 6060 (owner statements waiting or approved)
insert into payout_sources (payout_id, source, source_id, amount_cents)
select p.id, 'owner_statement', p.owner_statement_id, p.amount_cents from payouts p
 where p.owner_statement_id is not null and p.status in ('draft', 'pending_approval', 'approved', 'sent')
   and not exists (select 1 from payout_sources s where s.source = 'owner_statement' and s.source_id = p.owner_statement_id and s.released_at is null)
   and p.id = (select q.id from payouts q where q.owner_statement_id = p.owner_statement_id and q.status in ('draft', 'pending_approval', 'approved', 'sent') order by q.created_at limit 1);

-- ================================================================ 4. who and where
-- The payee's current, verified Canadian bank account (null when there is none): the table, the row, the holder, the
-- numbers (the account number encrypted) and the Airwallex beneficiary already made for it.
create function app.payout_bank(p payouts) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(x) || jsonb_build_object('beneficiary_id', (select b.beneficiary_id from airwallex_beneficiaries b where b.account_id = x.id)) from (
    select 'owner_payout_accounts' account_table, a.id, a.account_holder, a.institution_no, a.transit_no, a.account_no, a.account_last4
      from owner_payout_accounts a
     where p.payee_type = 'owner' and a.owner_id = p.owner_id and a.is_current and a.verified_at is not null and a.method = 'bank_transfer'
       and a.institution_no ~ '^\d{3}$' and a.transit_no ~ '^\d{5}$' and a.account_no is not null
    union all
    select 'staff_payout_accounts', a.id, a.account_holder, a.institution_no, a.transit_no, a.account_no, a.account_last4
      from staff_payout_accounts a
     where p.payee_type = 'field_staff' and a.user_id = p.staff_user_id and a.is_current and a.verified_at is not null and a.method = 'bank_transfer'
       and coalesce(a.institution_no, '') ~ '^\d{3}$' and coalesce(a.transit_no, '') ~ '^\d{5}$' and a.account_no is not null
    union all
    select 'referral_partner_payout_accounts', a.id, a.account_holder, a.institution_no, a.transit_no, a.account_no, a.account_last4
      from referral_partner_payout_accounts a
     where p.payee_type = 'referral_partner' and a.partner_id = p.referral_partner_id and a.is_current and a.verified_at is not null) x
  limit 1
$$;

-- name, email, whether a company, the address (Airwallex's beneficiary)
create function app.payout_payee(p payouts) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case p.payee_type
    when 'owner' then (select jsonb_build_object('name', coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name), 'company', nullif(btrim(o.corporation_name), '') is not null,
        'first_name', split_part(btrim(o.legal_name), ' ', 1), 'last_name', nullif(btrim(substr(btrim(o.legal_name), length(split_part(btrim(o.legal_name), ' ', 1)) + 1)), ''),
        'email', o.email, 'street', o.address_line1, 'city', o.city, 'province', o.province, 'postal_code', o.postal_code) from owners o where o.id = p.owner_id)
    when 'field_staff' then (select jsonb_build_object('name', u.full_name, 'company', false, 'first_name', split_part(btrim(u.full_name), ' ', 1),
        'last_name', nullif(btrim(substr(btrim(u.full_name), length(split_part(btrim(u.full_name), ' ', 1)) + 1)), ''), 'email', u.email) from users u where u.id = p.staff_user_id)
    when 'referral_partner' then (select jsonb_build_object('name', r.business_name, 'company', true, 'first_name', split_part(btrim(coalesce(r.contact_name, '')), ' ', 1),
        'email', r.email, 'street', r.address_line1, 'city', r.city, 'province', r.province, 'postal_code', r.postal_code) from referral_partners r where r.id = p.referral_partner_id)
    when 'investor' then (select jsonb_build_object('name', i.legal_name, 'company', false) from investors i where i.id = p.investor_id)
  end
$$;

create function app.payout_kind_label(p_kind text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_kind when 'owner_statement' then 'Owner statement' when 'staff_pay' then 'Staff pay' when 'partner_commission' then 'Partner commission'
    when 'investor_return' then 'Investor return' when 'investor_redemption' then 'Investor redemption' else initcap(replace(p_kind, '_', ' ')) end
$$;

-- ================================================================ 5. the run
create function app.payout_run_build(p_by uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_id uuid;
  n_owner integer := 0;
  n_staff integer := 0;
  n_partner integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('payout_run_build'));
  -- owners: approving a statement makes its own payout (status approved, not call-approved); that payout is adopted, never a second one
  insert into payout_sources (payout_id, source, source_id, amount_cents)
  select p.id, 'owner_statement', p.owner_statement_id, st.payout_cents from payouts p join owner_statements st on st.id = p.owner_statement_id
   where p.status in ('draft', 'pending_approval', 'approved') and p.awx_request_id is null and st.status = 'approved'
     and not exists (select 1 from payout_sources s where s.source = 'owner_statement' and s.source_id = p.owner_statement_id and s.released_at is null);
  -- owners: an approved statement with money to pay and no live payout (its payout failed or was cancelled)
  for r in select st.id, st.owner_id, st.payout_cents, st.hst_on_payout_cents from owner_statements st
            where st.status = 'approved' and st.payout_cents > 0
              and not exists (select 1 from payout_sources s where s.source = 'owner_statement' and s.source_id = st.id and s.released_at is null)
              and not exists (select 1 from payouts q where q.owner_statement_id = st.id and q.status not in ('cancelled', 'failed')) loop
    insert into payouts (payee_type, owner_id, kind, owner_statement_id, amount_cents, hst_cents, method, scheduled_for, status, prepared_by)
    values ('owner', r.owner_id, 'owner_statement', r.id, r.payout_cents, r.hst_on_payout_cents, 'bank_transfer', app.today(), 'pending_approval', p_by)
    returning id into v_id;
    insert into payout_sources (payout_id, source, source_id, amount_cents) values (v_id, 'owner_statement', r.id, r.payout_cents);
    n_owner := n_owner + 1;
  end loop;
  -- staff: a pay line of an approved pay run, not paid, with money on it
  for r in select l.id, l.staff_id, l.gross_cents, pr.period_end from field_pay_lines l join field_pay_runs pr on pr.id = l.run_id
            where pr.status = 'approved' and l.status = 'pending' and l.gross_cents > 0 and not app.staff_is_test(l.staff_id)
              and not exists (select 1 from payout_sources s where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null) loop
    insert into payouts (payee_type, staff_user_id, kind, field_pay_line_id, amount_cents, method, scheduled_for, status, prepared_by)
    values ('field_staff', r.staff_id, 'staff_pay', r.id, r.gross_cents, 'bank_transfer', app.today(), 'pending_approval', p_by)
    returning id into v_id;
    insert into payout_sources (payout_id, source, source_id, amount_cents) values (v_id, 'field_pay_line', r.id, r.gross_cents);
    n_staff := n_staff + 1;
  end loop;
  -- referral partners: their approved commissions (clawbacks included), one payout a partner when the total is above zero
  for r in select e.partner_id, sum(e.amount_cents) total, array_agg(e.id) ids from referral_partner_earnings e
            where e.status = 'approved' and e.payout_id is null
              and not exists (select 1 from payout_sources s where s.source = 'partner_earning' and s.source_id = e.id and s.released_at is null)
            group by e.partner_id having sum(e.amount_cents) > 0 loop
    insert into payouts (payee_type, referral_partner_id, kind, amount_cents, method, scheduled_for, status, prepared_by)
    values ('referral_partner', r.partner_id, 'partner_commission', r.total, 'bank_transfer', app.today(), 'pending_approval', p_by)
    returning id into v_id;
    insert into payout_sources (payout_id, source, source_id, amount_cents)
    select v_id, 'partner_earning', e.id, e.amount_cents from referral_partner_earnings e where e.id = any (r.ids);
    n_partner := n_partner + 1;
  end loop;
  return jsonb_build_object('owners', n_owner, 'staff', n_staff, 'partners', n_partner);
end $$;

-- ================================================================ 6. the Admin call
-- The deck whose call is on now: from 30 minutes before it starts until 4 hours after it ends.
create function app.payout_call_deck(p_now timestamptz default now()) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d.id from admin_call_decks d
   where p_now >= d.call_at - interval '30 minutes'
     and p_now <= d.call_at + make_interval(mins => (app.settings()).admin_call_minutes) + interval '4 hours'
   order by d.call_at desc limit 1
$$;

-- the deck is built with this week's run in it
alter function app.admin_call_build(timestamptz, uuid) rename to admin_call_build_pre6060;
create function app.admin_call_build(p_at timestamptz default null, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.payout_run_build(p_by);
  return app.admin_call_build_pre6060(p_at, p_by);
end $$;
select pg_temp.copy_grants('app.admin_call_build(timestamptz, uuid)'::regprocedure, 'app.admin_call_build_pre6060(timestamptz, uuid)'::regprocedure);

-- one slide of every payout waiting (owners, staff, partners, investors); the owners slide keeps its numbers only
create function app.payout_item_detail(p payouts) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.fmt_money(p.amount_cents) || ', ' || lower(app.payout_kind_label(p.kind))
    || coalesce(' (' || (select st.statement_number from owner_statements st where st.id = p.owner_statement_id) || ')', '')
    || coalesce(' (' || (select app.fp_period_label(r.period_start) from field_pay_lines l join field_pay_runs r on r.id = l.run_id where l.id = p.field_pay_line_id) || ')', '')
    || case when app.payout_bank(p) is not null then ', Airwallex to the bank account ending ' || (app.payout_bank(p) ->> 'account_last4')
            else ', no verified bank account: we ask the payee for one, or pay it by hand' end
$$;

alter function app.admin_call_slides(timestamptz) rename to admin_call_slides_pre6060;
create function app.admin_call_slides(p_at timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := coalesce((select jsonb_agg(case when x ? 'items' then x || jsonb_build_object('items', coalesce((select jsonb_agg(i order by o) from jsonb_array_elements(x -> 'items') with ordinality y(i, o)
                                                                                                    where coalesce(i ->> 'kind', '') <> 'payout'), '[]'::jsonb)) else x end order by o)
                         from jsonb_array_elements(app.admin_call_slides_pre6060(p_at)) with ordinality t(x, o)), '[]'::jsonb);
  w payouts[];
begin
  select coalesce(array_agg(p order by p.payee_type, p.created_at), '{}') into w from payouts p
   where p.status in ('draft', 'pending_approval') or (p.status = 'approved' and p.call_approved_at is null);
  return v || jsonb_build_array(jsonb_build_object('key', 'payouts', 'title', 'Payouts to approve',
    'points', jsonb_build_array(
      app.ac_point('Waiting', cardinality(w)::text),
      app.ac_point('Total', app.fmt_money(coalesce((select sum(x.amount_cents) from unnest(w) x), 0))),
      app.ac_point('Airwallex sends', (select count(*)::text from unnest(w) x where app.payout_bank(x) is not null)),
      app.ac_point('No bank account yet', (select count(*)::text from unnest(w) x where app.payout_bank(x) is null)),
      app.ac_point('Paid in the last 7 days', app.fmt_money(coalesce((select sum(p.amount_cents) from payouts p where p.status = 'paid' and p.paid_at >= p_at - interval '7 days' and p.paid_at < p_at), 0))),
      app.ac_point('Failed in the last 7 days', (select count(*)::text from payouts p where p.status = 'failed' and p.updated_at >= p_at - interval '7 days'))),
    'lines', coalesce((select jsonb_agg('Failed: ' || coalesce(app.payout_payee(p) ->> 'name', 'payee') || ', ' || app.fmt_money(p.amount_cents) || coalesce(': ' || p.failure_reason, '') order by p.updated_at)
                         from payouts p where p.status = 'failed' and p.updated_at >= p_at - interval '7 days'), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('key', 'payout:' || x.id, 'kind', 'payout', 'label', coalesce(app.payout_payee(x) ->> 'name', 'Payee'),
                                        'detail', app.payout_item_detail(x), 'href', '/admin/owner-money?tab=payouts', 'approve', 'Approve the payout', 'deny', 'Hold to next call'))
                         from unnest(w) x), '[]'::jsonb)));
end $$;
select pg_temp.copy_grants('app.admin_call_slides(timestamptz)'::regprocedure, 'app.admin_call_slides_pre6060(timestamptz)'::regprocedure);

-- Approve, during the call only. The second of two principals, where a payout needs both, approves on the Payouts tab
-- during the same call.
create function app.payout_approve_in_call(p_by uuid, p_id uuid, p_deck uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
begin
  perform app.assert_admin(p_by);
  if p_deck is null then
    raise exception 'Payouts are approved during the Sunday Admin call (from 30 minutes before it starts until 4 hours after it ends). Bring it to the next call.' using errcode = '23514';
  end if;
  select * into r from payouts where id = p_id for update;
  if r.id is null then raise exception 'Payout not found' using errcode = 'P0002'; end if;
  if r.call_approved_at is not null then raise exception 'This payout is already approved' using errcode = '23514'; end if;
  if r.status not in ('draft', 'pending_approval', 'approved') then raise exception 'This payout is %: it is not waiting for approval', r.status using errcode = '23514'; end if;
  if r.requires_both_principals and r.approved_by is null then
    update payouts set approved_by = p_by, approved_at = now(), status = 'pending_approval', updated_at = now() where id = r.id;
    return jsonb_build_object('status', 'pending_approval', 'needs', 'a second Admin, during this call');
  elsif r.requires_both_principals then
    if r.approved_by = p_by then raise exception 'A second Admin approves this payout' using errcode = '23514'; end if;
    update payouts set second_approved_by = p_by, status = 'approved', call_deck_id = p_deck, call_approved_by = p_by, call_approved_at = now(),
                       awx_account_id = coalesce(awx_account_id, (app.payout_bank(r) ->> 'id')::uuid), updated_at = now() where id = r.id;
  else
    update payouts set approved_by = coalesce(approved_by, p_by), approved_at = coalesce(approved_at, now()), status = 'approved',
                       call_deck_id = p_deck, call_approved_by = p_by, call_approved_at = now(),
                       awx_account_id = coalesce(awx_account_id, (app.payout_bank(r) ->> 'id')::uuid), updated_at = now() where id = r.id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'payout_approved_in_call', 'payouts', r.id::text, jsonb_build_object('deck', p_deck, 'amount_cents', r.amount_cents, 'bank', app.payout_bank(r) is not null));
  -- no verified bank account: the payee is asked for one (once a payout) and Finance has a To do
  if app.payout_bank(r) is null and r.payee_type in ('owner', 'field_staff', 'referral_partner') then perform app.payout_bank_needed(r.id); end if;
  return jsonb_build_object('status', 'approved', 'airwallex', app.payout_bank(r) is not null);
end $$;

alter function app.admin_call_decide(uuid, jsonb) rename to admin_call_decide_pre6060;
create function app.admin_call_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d admin_call_decks;
  v_key text := coalesce(p ->> 'key', '');
  v_dec text := coalesce(p ->> 'decision', '');
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_out jsonb;
begin
  if v_key !~ '^payout:' then return app.admin_call_decide_pre6060(p_by, p); end if;
  perform app.assert_admin(p_by);
  if v_dec not in ('approve', 'deny') then raise exception 'Approve or deny' using errcode = '22023'; end if;
  if v_key !~ '^payout:[0-9a-f-]{36}$' then raise exception 'Choose an item of the deck' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) > 500 then raise exception 'The note is at most 500 characters' using errcode = '22023'; end if;
  select * into d from admin_call_decks where id = nullif(p ->> 'deck', '')::uuid for update;
  if d.id is null then raise exception 'Deck not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from jsonb_array_elements(d.slides) x, jsonb_array_elements(coalesce(x -> 'items', '[]'::jsonb)) i where i ->> 'key' = v_key) then
    raise exception 'That item is not on this deck' using errcode = 'P0002';
  end if;
  if exists (select 1 from admin_call_decisions c where c.deck_id = d.id and c.item_key = v_key) then raise exception 'Already decided' using errcode = '23505'; end if;
  if v_dec = 'approve' then
    if app.payout_call_deck(now()) is distinct from d.id then
      raise exception 'Payouts are approved during the Sunday Admin call (from 30 minutes before it starts until 4 hours after it ends). Bring it to the next call.' using errcode = '23514';
    end if;
    v_out := app.payout_approve_in_call(p_by, split_part(v_key, ':', 2)::uuid, d.id);
  else
    v_out := jsonb_build_object('status', 'held');   -- stays waiting; it is on the next call's deck
  end if;
  insert into admin_call_decisions (deck_id, item_key, decision, note, decided_by) values (d.id, v_key, v_dec, v_note, p_by);
  return jsonb_build_object('key', v_key, 'decision', v_dec) || v_out;
end $$;
select pg_temp.copy_grants('app.admin_call_decide(uuid, jsonb)'::regprocedure, 'app.admin_call_decide_pre6060(uuid, jsonb)'::regprocedure);

-- ================================================================ 7. asking for bank details
create function app.payout_bank_needed(p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
  who jsonb;
  v_code text;
  v_to text;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
  v_link text;
begin
  select * into r from payouts where id = p_id;
  who := app.payout_payee(r);
  perform app.raise_task(p_type => 'payout_bank_needed', p_title => format('Payout without a bank account: %s', coalesce(who ->> 'name', 'payee')),
    p_detail => format('%s is approved, but %s has no verified Canadian bank account, so Airwallex cannot send it. We asked them for one; verify it when it comes in, or pay by hand and record it on Payouts.', app.fmt_money(r.amount_cents), coalesce(who ->> 'name', 'the payee')),
    p_owner => r.owner_id, p_related_table => 'payouts', p_related_id => r.id, p_priority => 'high', p_dedupe => 'payout_bank_needed:' || r.id, p_queue => 'finance');
  v_to := lower(nullif(btrim(coalesce(who ->> 'email', '')), ''));
  if v_to is null or v_to !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then return; end if;
  if r.payee_type = 'referral_partner' then
    -- the partner's page link is signed by the server (LINK_SIGNING_KEY): the payouts job sends this one
    update payouts set partner_notice = 'partner_payout_bank_needed' where id = r.id and partner_notice is null;
    return;
  end if;
  if r.payee_type = 'owner' then
    v_code := 'owner_payout_bank_needed'; v_link := v_base || '/owner/banking';
  else
    v_code := 'staff_payout_bank_needed'; v_link := v_base || case when app.user_is_field(r.staff_user_id) then '/staff/field/profile' else '/staff/profile' end;
  end if;
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
  values (v_code, 'transactional', 2, case r.payee_type when 'owner' then 'owner' else 'staff_field' end, v_to, who ->> 'name', 'payout', r.id,
    jsonb_build_object('first_name', coalesce(nullif(who ->> 'first_name', ''), 'there'), 'payout_amount', app.fmt_money(r.amount_cents),
      'payout_what', lower(app.payout_kind_label(r.kind)), 'bank_url', v_link),
    '{}'::text[], v_code || ':' || r.id, 'queued', now())
  on conflict (dedupe_key) do nothing;
end $$;

-- ================================================================ 8. partner bank details: given on the portal, verified by an Admin
-- p: {holder, institution_no, transit_no, account_no (encrypted by the server), account_last4, key_version}
create function app.partner_bank_submit(p_partner uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pt referral_partners;
  v_id uuid;
begin
  select * into pt from referral_partners where id = p_partner;
  if pt.id is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'institution_no', '') !~ '^\d{3}$' then raise exception 'The institution number is 3 digits' using errcode = '22023'; end if;
  if coalesce(p ->> 'transit_no', '') !~ '^\d{5}$' then raise exception 'The transit number is 5 digits' using errcode = '22023'; end if;
  if coalesce(p ->> 'account_last4', '') !~ '^\d{4}$' or coalesce(p ->> 'account_no', '') !~ '^v\d+\.' then raise exception 'Enter the account number' using errcode = '22023'; end if;
  if length(btrim(coalesce(p ->> 'holder', ''))) not between 2 and 120 then raise exception 'Enter the name on the account' using errcode = '22023'; end if;
  insert into referral_partner_payout_accounts (partner_id, account_holder, institution_no, transit_no, account_no, account_last4, key_version)
  values (pt.id, btrim(p ->> 'holder'), p ->> 'institution_no', p ->> 'transit_no', p ->> 'account_no', p ->> 'account_last4', nullif(p ->> 'key_version', '')::integer)
  returning id into v_id;
  perform app.raise_task(p_type => 'verify_payout_account', p_title => format('Verify new payout details: %s', pt.business_name),
    p_detail => format('%s gave a bank account ending %s for their commission payouts. Call them on the number we have on file to confirm it, then press Verify on Owner money > Payouts.', pt.business_name, p ->> 'account_last4'),
    p_related_table => 'referral_partner_payout_accounts', p_related_id => v_id, p_priority => 'high', p_dedupe => 'verify_payout_account:' || v_id, p_queue => 'finance');
  return jsonb_build_object('id', v_id, 'account_last4', p ->> 'account_last4', 'verified', false);
end $$;

create function app.partner_bank_verify(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a referral_partner_payout_accounts;
begin
  perform app.assert_admin(p_by);
  if nullif(btrim(coalesce(p ->> 'method', '')), '') is null then raise exception 'Say how the details were verified' using errcode = '22023'; end if;
  select * into a from referral_partner_payout_accounts where id = nullif(p ->> 'id', '')::uuid for update;
  if a.id is null then raise exception 'Bank details not found' using errcode = 'P0002'; end if;
  update referral_partner_payout_accounts set is_current = false where partner_id = a.partner_id and is_current and id <> a.id;
  update referral_partner_payout_accounts set is_current = true, verified_at = now(), verified_by = p_by, verified_method = left(btrim(p ->> 'method'), 200) where id = a.id;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by
   where related_id = a.id and task_type = 'verify_payout_account' and status in ('open', 'in_progress', 'waiting');
  return jsonb_build_object('id', a.id, 'verified', true);
end $$;

-- ================================================================ 9. the Payouts board (Admin, and Finance read only)
create function app.payouts_board(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_status text := nullif(p ->> 'status', '');
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'finance')) then raise exception 'Payouts are for Admins and Finance' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', (app.settings()).payouts_airwallex_on,
    'call_open', app.payout_call_deck(now()) is not null,
    'next_call', app.admin_call_next(now()),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'created_at', x.created_at, 'payee_type', x.payee_type, 'payee', coalesce(app.payout_payee(x) ->> 'name', x.payee_type),
        'kind', x.kind, 'kind_label', app.payout_kind_label(x.kind), 'amount_cents', x.amount_cents, 'status', x.status, 'scheduled_for', x.scheduled_for,
        'owner_statement_id', x.owner_statement_id, 'bank_last4', app.payout_bank(x) ->> 'account_last4', 'approved_by', x.approved_by,
        'call_approved_at', x.call_approved_at, 'call_approved_by', app.ac_name(x.call_approved_by), 'awx_status', x.awx_status, 'awx_transfer_id', x.awx_transfer_id,
        'awx_error', x.awx_error, 'awx_sending', x.awx_request_id is not null and x.status not in ('failed', 'cancelled', 'paid'),
        'awx_stuck', x.status = 'approved' and x.awx_request_id is not null and x.awx_transfer_id is null and (x.awx_attempts >= 5 or x.awx_claimed_at < now() - interval '1 hour'),
        'awx_request_id', x.awx_request_id, 'reference', x.reference,
        'paid_at', x.paid_at, 'failure_reason', x.failure_reason) order by x.created_at desc)
      from (select * from payouts q where v_status is null or q.status = v_status
                   or (v_status = 'waiting' and (q.status in ('draft', 'pending_approval') or (q.status = 'approved' and q.call_approved_at is null)))
             order by q.created_at desc limit 300) x), '[]'::jsonb),
    'partner_banks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'partner', r.business_name, 'partner_id', r.id, 'holder', a.account_holder, 'last4', a.account_last4, 'created_at', a.created_at) order by a.created_at)
      from referral_partner_payout_accounts a join referral_partners r on r.id = a.partner_id where a.verified_at is null
        and a.created_at > coalesce((select max(b.created_at) from referral_partner_payout_accounts b where b.partner_id = a.partner_id and b.verified_at is not null), '-infinity')), '[]'::jsonb));
end $$;

create function app.payouts_do(p_by uuid, p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  if p_action = 'payouts_build' then
    return app.payout_run_build(p_by);
  elsif p_action = 'payouts_switch' then
    if jsonb_typeof(p -> 'on') <> 'boolean' then raise exception 'On or off' using errcode = '22023'; end if;
    update program_settings set payouts_airwallex_on = (p ->> 'on')::boolean where id = (app.settings()).id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'payouts_switch', 'program_settings', null, jsonb_build_object('payouts_airwallex_on', (p ->> 'on')::boolean));
    return jsonb_build_object('on', (p ->> 'on')::boolean);
  elsif p_action = 'partner_bank_verify' then
    return app.partner_bank_verify(p_by, p);
  elsif p_action = 'payout_awx_not_sent' then
    -- a payout stuck after five tries: an Admin checked the Airwallex dashboard and found no transfer with its request id
    perform set_config('app.payout_awx', 'on', true);
    update payouts set status = 'failed', failure_reason = 'Not sent at Airwallex (checked by an Admin after five failed tries)', updated_at = now()
     where id = nullif(p ->> 'id', '')::uuid and status = 'approved' and awx_transfer_id is null and awx_request_id is not null
       and (awx_attempts >= 5 or awx_claimed_at < now() - interval '1 hour');
    if not found then raise exception 'Only a payout stuck at Airwallex with no transfer can be marked not sent' using errcode = '23514'; end if;
    perform set_config('app.payout_awx', '', true);
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'payout_awx_not_sent', 'payouts', p ->> 'id', '{}'::jsonb);
    return jsonb_build_object('status', 'failed');
  end if;
  raise exception 'Unknown payouts action' using errcode = '22023';
end $$;

-- ================================================================ 10. the door: approval in the call; nothing paid by hand while Airwallex sends it
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6060;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
  r payouts;
begin
  if p_call in ('admin_read', 'va_read') and p_name = 'payouts_board' then
    perform app.door_begin(p_user, p_aal);
    return app.payouts_board(p_user, p_);
  end if;
  if p_call = 'admin_do' and p_name in ('payouts_build', 'payouts_switch', 'partner_bank_verify', 'payout_awx_not_sent') then
    perform app.door_begin(p_user, p_aal);
    return app.payouts_do(p_user, p_name, p_);
  end if;
  if p_call = 'admin_do' and p_name = 'payout_approve' then
    perform app.door_begin(p_user, p_aal);
    return app.payout_approve_in_call(p_user, nullif(p_ ->> 'id', '')::uuid, app.payout_call_deck(now()));
  end if;
  -- a staff pay line or a partner commission is not paid by hand while its payout is approved for Airwallex or being sent
  if p_call = 'admin_do' and p_name in ('field_pay_line_paid', 'referral_partner_payout') and exists (
       select 1 from payout_sources s join payouts q on q.id = s.payout_id
        where s.released_at is null and q.status in ('approved', 'sent') and (q.call_approved_at is not null or q.awx_request_id is not null)
          and ((p_name = 'field_pay_line_paid' and s.source = 'field_pay_line' and s.source_id::text = p_ ->> 'line_id')
            or (p_name = 'referral_partner_payout' and s.source = 'partner_earning'
                and (case when jsonb_typeof(p_ -> 'ids') = 'array' then s.source_id::text in (select jsonb_array_elements_text(p_ -> 'ids'))
                          else s.source_id in (select e.id from referral_partner_earnings e where e.partner_id::text = p_ ->> 'partner' and e.status = 'approved') end)))) then
    raise exception 'This is in a payout the Admin call approved for Airwallex: it is paid and recorded by itself. Cancel that payout first to pay it by hand.' using errcode = '23514';
  end if;
  if p_call = 'admin_do' and p_name in ('payout_paid', 'payout_cancel') then
    select * into r from payouts where id = nullif(p_ ->> 'id', '')::uuid;
    if r.awx_request_id is not null and r.status not in ('failed', 'cancelled') then
      raise exception 'Airwallex is sending this payout: it is recorded by itself when Airwallex pays it. Do not pay it by hand.' using errcode = '23514';
    end if;
    if p_name = 'payout_paid' and r.id is not null and (app.settings()).payouts_airwallex_on and app.payout_bank(r) is not null and r.call_approved_at is not null then
      raise exception 'Airwallex sends this payout to the bank account ending %: do not pay it by hand.', app.payout_bank(r) ->> 'account_last4' using errcode = '23514';
    end if;
  end if;
  return app.door_pre6060(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6060(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 11. the sender (service role only, web/src/server/airwallex-payouts.ts)
-- Which payouts the job works on: send (approved in the call, its day reached, a bank account, not sent), recover (claimed
-- over 10 minutes ago with no transfer: the job asks Airwallex by the request id first), check (sent, or paid in the last
-- 10 days, not read in 15 minutes: a PAID transfer can still fail).
create function app.server_payouts_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'on', (app.settings()).payouts_airwallex_on,
    'send', coalesce((select jsonb_agg(p.id order by p.call_approved_at) from payouts p
       where (app.settings()).payouts_airwallex_on and p.status = 'approved' and p.call_approved_at is not null and p.scheduled_for <= app.today()
         and p.awx_transfer_id is null and p.awx_attempts < 5 and (p.awx_claimed_at is null or p.awx_claimed_at < now() - interval '10 minutes')
         and app.payout_bank(p) is not null), '[]'::jsonb),
    'check', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'transfer_id', p.awx_transfer_id)) from payouts p
       where p.awx_transfer_id is not null and (p.status = 'sent' or (p.status = 'paid' and p.paid_at > now() - interval '10 days'))
         and (p.awx_checked_at is null or p.awx_checked_at < now() - interval '15 minutes')), '[]'::jsonb))
$$;

-- Everything checked again under the row lock, then the payout is claimed: the request id is set (once), the attempt counted.
-- Answers {ok:false, reason} when it must not be sent, or the facts the server needs (the account number still encrypted).
create function app.server_payout_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
  b jsonb;
  s record;
  v_sum bigint;
  v_bad text;
begin
  select * into r from payouts where id = p_id for update;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'Payout not found'); end if;
  if not (app.settings()).payouts_airwallex_on then return jsonb_build_object('ok', false, 'reason', 'Airwallex payouts are switched off'); end if;
  if r.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'The payout is ' || r.status); end if;
  if r.call_approved_at is null then return jsonb_build_object('ok', false, 'reason', 'Not approved in the Admin call'); end if;
  if r.requires_both_principals and (r.second_approved_by is null or r.second_approved_by = r.approved_by) then return jsonb_build_object('ok', false, 'reason', 'Needs both principals'); end if;
  if r.awx_transfer_id is not null then return jsonb_build_object('ok', false, 'reason', 'Already sent'); end if;
  if r.awx_attempts >= 5 then return jsonb_build_object('ok', false, 'reason', 'Five tries failed'); end if;
  if r.awx_claimed_at is not null and r.awx_claimed_at > now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'reason', 'Another run is sending it');
  end if;
  if r.scheduled_for > app.today() then return jsonb_build_object('ok', false, 'reason', 'Not due yet'); end if;
  if r.amount_cents <= 0 then return jsonb_build_object('ok', false, 'reason', 'No amount'); end if;
  b := app.payout_bank(r);
  if b is null then return jsonb_build_object('ok', false, 'reason', 'No verified Canadian bank account'); end if;
  if r.awx_account_id is not null and r.awx_account_id <> (b ->> 'id')::uuid then
    -- the bank account changed after the call approved it (or after the first try): never sent to an account nobody approved
    perform app.payout_alert(r, format('Payout held: %s, %s', coalesce(app.payout_payee(r) ->> 'name', 'a payee'), app.fmt_money(r.amount_cents)),
      'The payee''s bank account changed after the Admin call approved this payout. Cancel it on Owner money > Payouts; the next run builds it again for the next call.');
    return jsonb_build_object('ok', false, 'reason', 'The bank account changed after approval: cancel this payout and build the run again');
  end if;
  -- the sources: each still unpaid, the same amount, and together the payout's amount
  select coalesce(sum(amount_cents), 0) into v_sum from payout_sources where payout_id = r.id and released_at is null;
  if not exists (select 1 from payout_sources where payout_id = r.id and released_at is null) then
    if not (r.payee_type = 'owner' and r.kind in ('prepaid_refund', 'total_loss_balance', 'claim_profit')) then
      return jsonb_build_object('ok', false, 'reason', 'This payout has nothing it pays for: pay it by hand');
    end if;
  elsif v_sum <> r.amount_cents then
    return jsonb_build_object('ok', false, 'reason', format('The amount %s is not what it pays for (%s)', app.fmt_money(r.amount_cents), app.fmt_money(v_sum)));
  end if;
  for s in select * from payout_sources where payout_id = r.id and released_at is null loop
    v_bad := case s.source
      when 'owner_statement' then (select case when st.id is null then 'statement gone' when st.status <> 'approved' then 'statement ' || st.status
                                               when st.payout_cents <> s.amount_cents then 'statement amount changed' end from (select 1) z left join owner_statements st on st.id = s.source_id)
      when 'field_pay_line' then (select case when l.id is null then 'pay line gone' when l.status <> 'pending' then 'pay line ' || l.status
                                              when l.gross_cents <> s.amount_cents then 'pay line amount changed' when pr.status <> 'approved' then 'pay run ' || pr.status end
                                    from (select 1) z left join field_pay_lines l on l.id = s.source_id left join field_pay_runs pr on pr.id = l.run_id)
      when 'partner_earning' then (select case when e.id is null then 'commission gone' when e.status <> 'approved' or e.payout_id is not null then 'commission ' || e.status
                                               when e.amount_cents <> s.amount_cents then 'commission amount changed' end from (select 1) z left join referral_partner_earnings e on e.id = s.source_id)
    end;
    if v_bad is not null then return jsonb_build_object('ok', false, 'reason', 'Not sent: ' || v_bad || '. Cancel this payout and build the run again.'); end if;
  end loop;
  update payouts set awx_request_id = coalesce(awx_request_id, 'cc_payout_' || replace(id::text, '-', '')), awx_account_id = (b ->> 'id')::uuid,
                     awx_claimed_at = now(), awx_attempts = awx_attempts + 1, updated_at = now()
   where id = r.id returning * into r;
  return jsonb_build_object('ok', true, 'payout_id', r.id, 'request_id', r.awx_request_id, 'recover', r.awx_attempts > 1, 'amount_cents', r.amount_cents,
    'reason', case r.payee_type when 'field_staff' then 'wages_salary' else 'professional_business_services' end,
    'reference', 'CARMACARS PAYOUT ' || upper(left(replace(r.id::text, '-', ''), 8)),
    'bank', b, 'payee', app.payout_payee(r));
end $$;

create function app.server_payout_beneficiary(p_id uuid, p_beneficiary text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r payouts; b jsonb;
begin
  select * into r from payouts where id = p_id;
  b := app.payout_bank(r);
  if b is null or nullif(btrim(coalesce(p_beneficiary, '')), '') is null then raise exception 'No account for the beneficiary' using errcode = '23514'; end if;
  insert into airwallex_beneficiaries (account_table, account_id, beneficiary_id, account_last4)
  values (b ->> 'account_table', (b ->> 'id')::uuid, btrim(p_beneficiary), b ->> 'account_last4') on conflict (account_id) do nothing;
  update payouts set awx_beneficiary_id = btrim(p_beneficiary), updated_at = now() where id = p_id;
end $$;

-- the Admins are told, once a payout and reason
create function app.payout_alert(r payouts, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.staff_alert('payout_problem', 'payout', r.id, md5(coalesce(r.awx_status, '') || p_title), p_title, p_body,
    jsonb_build_object('path_admin', '/admin/owner-money?tab=payouts'));
  perform app.raise_task(p_type => 'payout_problem', p_title => p_title, p_detail => p_body, p_owner => r.owner_id, p_related_table => 'payouts', p_related_id => r.id,
    p_priority => 'urgent', p_dedupe => 'payout_problem:' || r.id || ':' || md5(p_title), p_queue => 'admin');
end $$;

-- Paid at Airwallex: the existing steps record it (and send their emails), as the Admin who approved it in the call.
create function app.payout_settle_paid(p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
  v_by uuid;
  v_ref text;
  v_ids uuid[];
begin
  select * into r from payouts where id = p_id for update;
  if r.status = 'paid' then return; end if;
  v_by := coalesce(r.call_approved_by, r.second_approved_by, r.approved_by);
  v_ref := 'Airwallex ' || r.awx_transfer_id;
  if r.kind in ('owner_statement', 'turo_only_statement') and r.owner_statement_id is not null then
    perform app.record_owner_payout(r.owner_statement_id, v_by, v_ref, now());
  elsif r.kind = 'staff_pay' then
    perform app.field_pay_line_paid(v_by, jsonb_build_object('line_id', r.field_pay_line_id, 'method', 'bank_transfer', 'reference', v_ref));
  elsif r.kind = 'partner_commission' then
    select array_agg(source_id) into v_ids from payout_sources where payout_id = r.id and source = 'partner_earning' and released_at is null;
    perform app.referral_partner_payout(v_by, jsonb_build_object('partner', r.referral_partner_id, 'ids', to_jsonb(v_ids), 'method', 'bank_transfer', 'reference', v_ref));
    -- the paid email carries the partner's signed page link: the payouts job sends it (server_payout_partner_notices)
    update payouts set partner_notice = 'partner_payout_sent' where id = r.id;
  end if;
  update payouts set status = 'paid', paid_at = coalesce(paid_at, now()), reference = coalesce(reference, v_ref), updated_at = now() where id = r.id and status <> 'paid';
end $$;

-- What Airwallex answered. p: {transfer_id, status, error, final}
--   transfer_id: the transfer is made (status sent), then its status applies.
--   error with final: Airwallex refused it; the payout fails, its sources go back to the next run.
--   error without final: tried again on the next tick (up to 5 tries), then the Admins are told.
create function app.server_payout_result(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
  v_st text := upper(nullif(p ->> 'status', ''));
  v_err text := left(nullif(btrim(coalesce(p ->> 'error', '')), ''), 500);
  who text;
begin
  perform set_config('app.payout_awx', 'on', true);
  select * into r from payouts where id = p_id for update;
  if r.id is null then raise exception 'Payout not found' using errcode = 'P0002'; end if;
  who := coalesce(app.payout_payee(r) ->> 'name', 'a payee');
  if nullif(p ->> 'transfer_id', '') is not null and r.awx_transfer_id is null then
    if r.status <> 'approved' then raise exception 'The payout is %: a transfer is not recorded on it', r.status using errcode = '23514'; end if;
    update payouts set awx_transfer_id = p ->> 'transfer_id', status = 'sent', awx_error = null, updated_at = now() where id = r.id returning * into r;
  end if;
  if v_err is not null and r.awx_transfer_id is null then
    -- final only on the first try: after it a transfer may exist at Airwallex, so the payout is never failed (and built again) by itself
    if coalesce((p ->> 'final')::boolean, false) and r.awx_attempts <= 1 then
      update payouts set status = 'failed', failure_reason = 'Airwallex refused it: ' || v_err, awx_error = v_err, updated_at = now() where id = r.id returning * into r;
      update payout_sources set released_at = now() where payout_id = r.id and released_at is null;
      perform app.payout_alert(r, format('Payout not sent: %s, %s', who, app.fmt_money(r.amount_cents)),
        format('Airwallex refused the transfer: %s. It goes back into the next payout run for approval.', v_err));
    else
      update payouts set awx_error = v_err, awx_claimed_at = null, updated_at = now() where id = r.id returning * into r;
      if r.awx_attempts >= 5 then
        perform app.payout_alert(r, format('Payout stuck: %s, %s', who, app.fmt_money(r.amount_cents)),
          format('Five tries to send it through Airwallex failed (%s). Check the Airwallex account and the payee''s bank details; nothing was sent twice.', v_err));
      end if;
    end if;
    return jsonb_build_object('status', r.status);
  end if;
  if v_st is null or r.awx_transfer_id is null then return jsonb_build_object('status', r.status); end if;
  update payouts set awx_status = v_st, awx_checked_at = now(), updated_at = now() where id = r.id;
  if v_st = 'PAID' and r.status = 'sent' then
    begin
      perform app.payout_settle_paid(r.id);
    exception when others then
      update payouts set awx_error = left('Paid at Airwallex, not recorded: ' || sqlerrm, 500), updated_at = now() where id = r.id;
      perform app.payout_alert(r, format('Payout paid but not recorded: %s, %s', who, app.fmt_money(r.amount_cents)),
        format('Airwallex paid it, but recording it failed (%s). The job tries to record it again every 15 minutes; nothing is sent again.', sqlerrm));
    end;
  elsif v_st in ('FAILED', 'CANCELLED') and r.status = 'sent' then
    update payouts set status = 'failed', failure_reason = 'Airwallex: ' || lower(v_st) || coalesce(', ' || v_err, ''), updated_at = now() where id = r.id;
    update payout_sources set released_at = now() where payout_id = r.id and released_at is null;
    perform app.payout_alert(r, format('Payout failed: %s, %s', who, app.fmt_money(r.amount_cents)),
      format('Airwallex reports the transfer %s%s. The money is back in the Airwallex wallet; the payout goes into the next run for approval.', lower(v_st), coalesce(' (' || v_err || ')', '')));
  elsif v_st in ('FAILED', 'CANCELLED') and r.status = 'paid' then
    -- paid, then returned by the bank: recorded as failed; what it paid stays recorded as paid until an Admin looks, so it is never sent twice by itself
    update payouts set status = 'failed', failure_reason = 'Returned after it was paid: Airwallex ' || lower(v_st) || coalesce(', ' || v_err, ''), updated_at = now() where id = r.id;
    perform app.payout_alert(r, format('Payout returned after it was paid: %s, %s', who, app.fmt_money(r.amount_cents)),
      'Airwallex marked the transfer failed after it was paid (the bank sent it back). Check the payee''s bank details, then pay it again by hand or in the next run. Nothing is sent again by itself.');
  elsif v_st in ('APPROVAL_REJECTED', 'APPROVAL_BLOCKED', 'APPROVAL_RECALLED', 'OVERDUE') and coalesce(r.awx_status, '') <> v_st then
    perform app.payout_alert(r, format('Payout held at Airwallex: %s, %s', who, app.fmt_money(r.amount_cents)),
      case v_st when 'OVERDUE' then 'Airwallex has not funded it: add money to the Airwallex CAD wallet.'
                else 'Airwallex''s own approval stopped it (' || lower(replace(v_st, '_', ' ')) || '). Open it in the Airwallex dashboard.' end);
  end if;
  select * into r from payouts where id = p_id;
  return jsonb_build_object('status', r.status, 'awx_status', r.awx_status);
end $$;

-- the partner emails: the job signs the partner's page link and queues them
create function app.server_payout_partner_notices() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('payout_id', p.id, 'partner_id', r.id, 'portal_version', r.portal_version, 'code', p.partner_notice)), '[]'::jsonb)
    from payouts p join referral_partners r on r.id = p.referral_partner_id where p.partner_notice is not null
$$;

create function app.server_payout_partner_notice(p_id uuid, p_portal_url text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts;
  pt referral_partners;
  b jsonb;
  v_to text;
begin
  select * into r from payouts where id = p_id for update;
  if r.partner_notice is null then return jsonb_build_object('sent', false); end if;
  if coalesce(p_portal_url, '') !~ '^https://' then raise exception 'The partner page link is missing' using errcode = '22023'; end if;
  select * into pt from referral_partners where id = r.referral_partner_id;
  v_to := lower(nullif(btrim(coalesce(pt.email, '')), ''));
  if v_to ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    b := app.payout_bank(r);
    insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
    values (r.partner_notice, 'transactional', 2, 'partner', v_to, pt.business_name, 'payout', r.id,
      jsonb_build_object('first_name', coalesce(nullif(split_part(btrim(coalesce(pt.contact_name, '')), ' ', 1), ''), 'there'), 'partner_name', pt.business_name,
        'payout_amount', app.fmt_money(r.amount_cents), 'bank_last4', coalesce(b ->> 'account_last4', ''),
        'payment_date', to_char(coalesce(r.paid_at, now()) at time zone 'America/Toronto', 'Dy, Mon FMDD, YYYY'),
        'payout_reference', coalesce(r.reference, ''), 'rentals_count', (select count(*)::text from payout_sources s where s.payout_id = r.id), 'portal_url', p_portal_url),
      '{}'::text[], r.partner_notice || ':' || r.id, 'queued', now())
    on conflict (dedupe_key) do nothing;
  end if;
  update payouts set partner_notice = null where id = r.id;
  return jsonb_build_object('sent', v_to is not null);
end $$;

create function public.server_payouts_due() returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payouts_due() $$;
create function public.server_payout_claim(p_id uuid) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_claim(p_id) $$;
create function public.server_payout_beneficiary(p_id uuid, p_beneficiary text) returns void
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_beneficiary(p_id, p_beneficiary) $$;
create function public.server_payout_result(p_id uuid, p jsonb) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_result(p_id, p) $$;
create function public.server_payout_partner_notices() returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_partner_notices() $$;
create function public.server_payout_partner_notice(p_id uuid, p_portal_url text) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_partner_notice(p_id, p_portal_url) $$;
create function public.server_partner_bank_submit(p_partner uuid, p jsonb) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.partner_bank_submit(p_partner, p) $$;
create function public.server_partner_bank_of(p_partner uuid) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'current', (select jsonb_build_object('last4', a.account_last4, 'holder', a.account_holder, 'verified_at', a.verified_at) from referral_partner_payout_accounts a where a.partner_id = p_partner and a.is_current),
    'pending', (select jsonb_build_object('last4', a.account_last4, 'created_at', a.created_at) from referral_partner_payout_accounts a
                 where a.partner_id = p_partner and a.verified_at is null
                   and a.created_at > coalesce((select max(b.created_at) from referral_partner_payout_accounts b where b.partner_id = p_partner and b.verified_at is not null), '-infinity')
                 order by a.created_at desc limit 1))
$$;

-- the payouts job runs when there is something to send, follow or tell (web/src/app/api/jobs/payouts)
alter function app.server_jobs_due() rename to server_jobs_due_pre6060;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.server_jobs_due_pre6060() || jsonb_build_object('payouts', exists (select 1 from payouts p
    where p.partner_notice is not null
       or ((app.settings()).payouts_airwallex_on and p.status = 'approved' and p.call_approved_at is not null and p.awx_transfer_id is null and p.awx_attempts < 5)
       or (p.awx_transfer_id is not null and (p.status = 'sent' or (p.status = 'paid' and p.paid_at > now() - interval '10 days'))
           and (p.awx_checked_at is null or p.awx_checked_at < now() - interval '15 minutes'))));
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre6060()'::regprocedure);

-- ================================================================ 12. alerts, emails, privileges
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('payout_problem', 'A payout failed or is stuck at Airwallex', 'Money', '{admin}', 'urgent', 'payments', true, false,
   '6060 (REQ-793): Airwallex refused, failed or held a payout, or five tries to send it failed. The alert opens Owner money > Payouts.', 48, 'staff_money')
on conflict (rule) do nothing;

-- CATALOGUE 6060 START (generated by supabase/seed/6060_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('owner_payout_bank_needed', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Add your bank account to get your {{payout_amount}} payout', 'We pay owners by bank transfer. Add your account in your owner portal.', 'Immediate, when the payout is approved', 'REQ-793 (6060): an Admin approved the owner''s payout in the weekly Admin call, but the owner has no verified Canadian bank account, so Airwallex cannot send it. Once a payout.', null, null, '[{"name":"bank_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"payee_name","type":"string"},{"name":"payout_amount","type":"string"},{"name":"payout_what","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_payout_bank_needed.html', 'templates/owner_payout_bank_needed.txt'),
  ('staff_payout_bank_needed', 'staff_field', array['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales']::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Add your bank account to get your {{payout_amount}} pay', 'We pay staff by bank transfer. Add your account in your staff profile.', 'Immediate, when the payout is approved', 'REQ-793 (6060): an Admin approved a staff member''s pay in the weekly Admin call, but they have no verified Canadian bank account, so Airwallex cannot send it. Once a payout.', null, null, '[{"name":"bank_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"payout_amount","type":"string"},{"name":"payout_what","type":"string"}]'::jsonb, 'templates/staff_payout_bank_needed.html', 'templates/staff_payout_bank_needed.txt'),
  ('partner_payout_bank_needed', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Add your bank account to get your {{payout_amount}} commission', 'We pay commissions by bank transfer. Add your account on your partner page.', 'Within 5 minutes of the approval', 'REQ-793 (6060): an Admin approved a referral partner''s commission payout in the weekly Admin call, but the partner has no verified Canadian bank account, so Airwallex cannot send it. Sent by the payouts job (it signs the partner''s page link). Once a payout.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"partner_name","type":"string"},{"name":"payout_amount","type":"string"},{"name":"portal_url","type":"url"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/partner_payout_bank_needed.html', 'templates/partner_payout_bank_needed.txt'),
  ('partner_payout_sent', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Commission sent: {{payout_amount}}', 'By bank transfer to your account ending {{bank_last4}}.', 'Within 5 minutes of Airwallex reporting it paid', 'REQ-793 (6060): Airwallex reports a referral partner''s commission payout paid (approved in the weekly Admin call, sent to the partner''s verified bank account). Sent by the payouts job (it signs the partner''s page link).', null, null, '[{"name":"bank_last4","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"partner_name","type":"string"},{"name":"payment_date","type":"string"},{"name":"payout_amount","type":"string"},{"name":"payout_reference","type":"string"},{"name":"portal_url","type":"url"},{"name":"rentals_count","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/partner_payout_sent.html', 'templates/partner_payout_sent.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6060 END
update notification_catalogue set emitted_by = case code
    when 'owner_payout_bank_needed' then 'app.payout_bank_needed (6060): an owner payout approved in the Admin call, no verified bank account'
    when 'staff_payout_bank_needed' then 'app.payout_bank_needed (6060): a staff pay payout approved in the Admin call, no verified bank account'
    else 'app.server_payout_partner_notice (6060), from the payouts job: a partner payout approved without a bank account, or paid' end,
  no_text = true, updated_at = now()
 where code in ('owner_payout_bank_needed', 'staff_payout_bank_needed', 'partner_payout_bank_needed', 'partner_payout_sent');

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname = any (array['payouts_locked', 'payout_bank', 'payout_payee', 'payout_kind_label', 'payout_run_build', 'payout_call_deck',
                    'admin_call_build_pre6060', 'payout_item_detail', 'admin_call_slides_pre6060', 'payout_approve_in_call', 'admin_call_decide_pre6060', 'payout_bank_needed',
                    'partner_bank_submit', 'partner_bank_verify', 'payouts_board', 'payouts_do', 'door_pre6060', 'server_payouts_due', 'server_payout_claim',
                    'server_payout_beneficiary', 'payout_alert', 'payout_settle_paid', 'server_jobs_due_pre6060', 'server_payout_result', 'server_payout_partner_notices', 'server_payout_partner_notice']))
               or (n.nspname = 'public' and p.proname = any (array['server_payouts_due', 'server_payout_claim', 'server_payout_beneficiary', 'server_payout_result',
                    'server_payout_partner_notices', 'server_payout_partner_notice', 'server_partner_bank_submit', 'server_partner_bank_of'])) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
