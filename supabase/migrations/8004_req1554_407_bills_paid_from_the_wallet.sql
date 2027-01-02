-- REQ-1554 (the owner, Jan 1: "I'm sure there's a way that you can pay using the Airwallex card."): a 407 ETR statement is
-- paid from the Airwallex wallet as a bill payment. Ships OFF with no limits set. An Admin with two-step sign-in turns it on
-- and sets both limits. Every check is here, in code: only our own 407 account, one payment per statement ever.

create table public.bill_pay (
  id boolean primary key default true check (id),
  on_since timestamptz,
  set_by uuid references public.users(id),
  set_at timestamptz,
  -- the one account that is ever paid, taken from a statement on file when it is switched on
  account_number text check (account_number ~ '^[0-9]{6,50}$'),
  -- 407 ETR with that account number, as Airwallex knows it: made when it is switched on, so a refusal is seen then
  beneficiary_id text,
  item_cap_cents bigint not null default 0 check (item_cap_cents between 0 and 500000),
  month_cap_cents bigint not null default 0 check (month_cap_cents between 0 and 1000000),
  check (on_since is null or (set_by is not null and account_number is not null and item_cap_cents > 0 and month_cap_cents >= item_cap_cents))
);
insert into public.bill_pay default values;

-- one row per statement ever sent: the unique keys are what stop a second payment, whatever happened to the first
create table public.bill_pay_sends (
  id uuid primary key default gen_random_uuid(),
  read_id uuid not null unique references public.toll_notice_reads(id),
  statement_key text not null unique check (statement_key <> ''),
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'claimed' check (status in ('claimed', 'sent', 'done', 'failed')),
  request_id text not null unique,
  transfer_id text,
  error text,
  approved_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bill_pay_sends_approved_by_idx on public.bill_pay_sends (approved_by);

-- a statement that was on file before the switch went on may have been paid by hand: an Admin lets that one go, at that amount
create table public.bill_pay_allow (
  read_id uuid primary key references public.toll_notice_reads(id) on delete cascade,
  amount_cents bigint not null,
  allowed_by uuid not null references public.users(id),
  at timestamptz not null default now()
);
create index bill_pay_set_by_idx on public.bill_pay (set_by);
create index bill_pay_allow_allowed_by_idx on public.bill_pay_allow (allowed_by);

do $$
declare t text;
begin
  foreach t in array array['bill_pay', 'bill_pay_sends', 'bill_pay_allow'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create policy admin_all on public.%I for select to authenticated using (app.is_admin())', t);
    execute format('grant all on public.%I to service_role', t);
    -- bill_pay holds our account number: its change is logged without values here, and with the limits by the switch itself
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function app.audit_row(%L)', t, t, case when t = 'bill_pay' then 'redact' else '' end);
  end loop;
end $$;

create function app.bill_key(p text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

-- the newest 407 statement on file: its amount due is the only one that can be owed now
create function app.bill_pay_newest() returns public.toll_notice_reads
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r.* from toll_notice_reads r
   where r.kind = 'toll_invoice' and r.authority ~ '^\s*407' and r.status <> 'discarded' and r.statement_date is not null
   order by r.statement_date desc, r.created_at desc limit 1 $$;

-- the "Pay 407" To dos of a statement: one for the whole file, or one for a trip whose dispute was lost
create function app.bill_pay_todo_keys(p_read uuid) returns setof text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select distinct 'ticket_pay:' || x from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id, lateral unnest(array[t.id, t.import_batch_id]) x
   where l.read_id = p_read and x is not null $$;

-- "new" means its statement day and its file both come after the switch: an older bill may have been paid by hand. And it was
-- not here before: an earlier copy of it may have been paid by hand and never recorded, so only an Admin lets the
-- new copy go: the same number, the same statement day, or the same trips. A list of trips alone (no number, no total), read
-- after the switch went on, is not a bill.
create function app.bill_pay_seen(p_read uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from toll_notice_reads r join toll_notice_reads o on o.id <> r.id and o.created_at <= r.created_at and o.kind = 'toll_invoice'
   where r.id = p_read and (app.bill_key(o.statement_number) = nullif(app.bill_key(r.statement_number), '')
      or (o.authority ~ '^\s*407' and o.statement_date = r.statement_date)
      or (not (o.method = 'csv' and o.total_cents is null and app.bill_key(o.statement_number) = '' and o.statement_date is null
               and o.created_at >= coalesce((select on_since from bill_pay), 'infinity'))
          and exists (select 1 from toll_notice_read_lines a join toll_notice_read_lines b on b.toll_ticket_id = a.toll_ticket_id where a.read_id = o.id and b.read_id = r.id)))) $$;

create function app.bill_pay_checks(p_read uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m bill_pay; r toll_notice_reads;
  v_key text; v_month bigint; v_allowed boolean; v_lines bigint; v_untied integer; v_paid integer; v_dispute integer;
begin
  select * into m from bill_pay;
  select * into r from toll_notice_reads where id = p_read;
  if r.id is null then return null; end if;
  v_key := app.bill_key(r.statement_number);
  v_allowed := exists (select 1 from bill_pay_allow a where a.read_id = r.id and a.amount_cents = r.total_cents);
  select coalesce(sum(l.amount_cents) filter (where l.amount_cents is not null), 0), count(*) filter (where t.id is null),
         count(*) filter (where t.paid_by_company_at is not null), count(*) filter (where app.toll_dispute_open(t.id))
    into v_lines, v_untied, v_paid, v_dispute
    from toll_notice_read_lines l left join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = r.id;
  select coalesce(sum(amount_cents), 0) into v_month from bill_pay_sends
   where status <> 'failed' and read_id <> r.id and date_trunc('month', app.local_date(created_at)) = date_trunc('month', app.today());
  return '[]'::jsonb || app.mc('issuer', 'A 407 ETR statement, read from its own file', r.kind = 'toll_invoice' and coalesce(r.authority ~ '^\s*407', false) and r.method in ('pdf_text', 'csv') and r.document_id is not null)
    || app.mc('account', 'It is for our own 407 account', coalesce(regexp_replace(r.account_number, '\D', '', 'g') = m.account_number, false))
    || app.mc('payee', 'Airwallex accepted 407 ETR as the payee', m.beneficiary_id is not null)
    || app.mc('newest', 'It is the newest statement', coalesce((app.bill_pay_newest()).id = r.id, false))
    || app.mc('read', 'Its trips are on file', r.status = 'confirmed' and v_untied = 0, r.status = 'in_review')
    || app.mc('adds_up', 'The trips and fees add up to the amount due', coalesce(r.total_cents, 0) > 0 and cardinality(r.charge_hold) = 0
         -- a person can let the charging go; an amount due with an earlier balance in it still never goes by itself
         and not exists (select 1 from unnest(r.problems) x where x like 'The lines add up to%') and v_lines between 1 and coalesce(r.total_cents, 0))
    || app.mc('dispute', 'Nothing on it is in dispute', v_dispute = 0, true)
    || app.mc('unpaid', 'Nobody recorded it as paid', v_paid = 0)
    || app.mc('by_hand', 'Nobody took or closed its To do to pay it by hand', not exists (select 1 from tasks k where k.status in ('in_progress', 'waiting', 'done') and k.dedupe_key in (select app.bill_pay_todo_keys(r.id))))
    || app.mc('once', 'It was never sent before', v_key <> '' and not exists (select 1 from bill_pay_sends s where s.read_id = r.id or s.statement_key = v_key
         -- the same trips under another statement number
         or exists (select 1 from toll_notice_read_lines o join toll_notice_read_lines l on l.toll_ticket_id = o.toll_ticket_id where o.read_id = s.read_id and l.read_id = r.id)))
    || app.mc('earlier', 'No earlier bill is still on its way', not exists (select 1 from bill_pay_sends s where s.status in ('claimed', 'sent') and s.read_id <> r.id), true)
    || app.mc('new', 'It is new since this was switched on, or an Admin let it go', v_allowed or (coalesce(r.created_at >= m.on_since and r.statement_date >= app.local_date(m.on_since), false) and not app.bill_pay_seen(r.id)))
    || app.mc('item_limit', format('Within the limit of %s for one', app.fmt_money(m.item_cap_cents)), coalesce(r.total_cents, 0) <= m.item_cap_cents)
    || app.mc('month_limit', format('The month stays within %s (%s sent so far)', app.fmt_money(m.month_cap_cents), app.fmt_money(v_month)), v_month + coalesce(r.total_cents, 0) <= m.month_cap_cents);
end $$;

-- the "Pay 407" To dos of a statement: held while it is being sent, so nobody pays it by hand as well
create function app.bill_pay_todo(p_read uuid, p_sending boolean) returns void
language sql volatile security definer set search_path = public, app, pg_temp as $$
  update tasks k set status = case when p_sending then 'in_progress' else 'open' end,
         title = case when p_sending then left(k.title, 140) || ' (being sent by itself: do not pay it by hand)' else replace(k.title, ' (being sent by itself: do not pay it by hand)', '') end
   where k.task_type = 'ticket_pay' and k.status = case when p_sending then 'open' else 'in_progress' end
     and (p_sending or k.title like '%(being sent by itself: do not pay it by hand)')
     and k.dedupe_key in (select app.bill_pay_todo_keys(p_read)) $$;

-- a notice whose statement is being sent: no To do asks a person to pay it
create function app.bill_pay_sending(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bill_pay_sends s join toll_notice_read_lines l on l.read_id = s.read_id where s.status in ('claimed', 'sent') and l.toll_ticket_id = p_ticket) $$;
do $$
declare
  f regprocedure; v text;
  c constant text := $o$where tt.dispute_stage = 'not_disputed' and tt.paid_by_company_at is null$o$;
begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'job_recover_charges%' and position(c in p.prosrc) > 0;
  v := pg_get_functiondef(f);
  if (length(v) - length(replace(v, c, ''))) / length(c) <> 1 then raise exception '8004: % does not hold the text once', f; end if;
  execute replace(v, c, c || $n$ and not app.bill_pay_sending(tt.id)$n$);
end $$;

-- a payment with no answer for 6 hours, or not arrived after 8 days, goes to a person once. It stays followed.
create function public.server_bill_pay_watch() returns void
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare s bill_pay_sends;
begin
  for s in select * from bill_pay_sends where (status = 'claimed' and created_at < now() - interval '6 hours') or (status = 'sent' and created_at < now() - interval '8 days') loop
    -- said once, also after a person closed it
    continue when exists (select 1 from tasks k where k.dedupe_key = 'bill_pay:' || s.id || ':stuck:' || s.status);
    perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => format('407 bill %s of %s: %s', s.statement_key, app.fmt_money(s.amount_cents), case when s.status = 'claimed' then 'no answer from Airwallex yet' else 'not arrived after 8 days' end),
      p_detail => case when s.status = 'claimed' then 'Airwallex gave no answer about this payment. Look for it under Transfers in Airwallex. Pay it on the 407 site only when it is not there.'
                       else 'Airwallex took this payment more than 8 days ago and it has not arrived. Look at it under Transfers in Airwallex before anybody pays it again.' end,
      p_related_table => 'toll_notice_reads', p_related_id => s.read_id, p_due_at => now() + interval '1 day', p_dedupe => 'bill_pay:' || s.id || ':stuck:' || s.status);
  end loop;
end $$;

-- what the job does next: the statement to send (only when everything passes), and the ones on their way
create function public.server_bill_pay_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'send', (select jsonb_build_object('read_id', r.id, 'amount_cents', r.total_cents) from bill_pay m, app.bill_pay_newest() r
              where m.on_since is not null and r.id is not null and app.money_auto_failed(app.bill_pay_checks(r.id)) is null),
    'open', coalesce((select jsonb_agg(jsonb_build_object('send_id', s.id, 'request_id', s.request_id, 'transfer_id', s.transfer_id, 'stale', s.created_at < now() - interval '7 days'))
       from bill_pay_sends s where s.status in ('claimed', 'sent') or (s.status = 'done' and s.updated_at > now() - interval '10 days')), '[]'::jsonb)) $$;

-- checked again under one lock, then written down before anything is asked of Airwallex
create function public.server_bill_pay_claim(p_read uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare m bill_pay; r toll_notice_reads; s bill_pay_sends; v_why text; v_id uuid := gen_random_uuid();
begin
  select * into m from bill_pay for update;
  if m.on_since is null then return jsonb_build_object('ok', false, 'reason', 'Paying 407 bills is switched off'); end if;
  if not app.user_is_admin(m.set_by) then return jsonb_build_object('ok', false, 'reason', 'The Admin who switched it on is not an Admin any more: switch it on again'); end if;
  select * into r from toll_notice_reads where id = p_read for update;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'Not found'); end if;
  perform 1 from toll_tickets t where t.id in (select l.toll_ticket_id from toll_notice_read_lines l where l.read_id = r.id) order by t.id for update;
  v_why := app.money_auto_failed(app.bill_pay_checks(r.id));
  if v_why is not null then return jsonb_build_object('ok', false, 'reason', v_why); end if;
  insert into bill_pay_sends (id, read_id, statement_key, amount_cents, request_id, approved_by)
  values (v_id, r.id, app.bill_key(r.statement_number), r.total_cents, 'cc_bill_' || replace(v_id::text, '-', ''), m.set_by) returning * into s;
  perform app.bill_pay_todo(r.id, true);
  return jsonb_build_object('ok', true, 'send_id', s.id, 'request_id', s.request_id, 'amount_cents', s.amount_cents, 'beneficiary_id', m.beneficiary_id);
end $$;

create function public.server_bill_pay_result(p_send uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare s bill_pay_sends; v_status text := p ->> 'status'; v_was text; v_ref text; v_by_hand integer; v_say text;
begin
  if v_status is null or v_status not in ('sent', 'done', 'failed') then raise exception 'Unknown result' using errcode = '22023'; end if;
  select * into s from bill_pay_sends where id = p_send for update;
  -- a payment can come back after it arrived: that one change is still heard
  if s.id is null or s.status = 'failed' or (s.status = 'done' and v_status <> 'failed') then return jsonb_build_object('ok', false); end if;
  v_was := s.status;
  update bill_pay_sends set status = v_status, transfer_id = coalesce(transfer_id, p ->> 'transfer_id'), error = left(p ->> 'error', 500), updated_at = now() where id = s.id returning * into s;
  v_ref := 'Airwallex ' || coalesce(s.transfer_id, s.request_id);
  if v_status = 'done' then
    select count(*) into v_by_hand from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = s.read_id and t.paid_by_company_at is not null;
    -- each notice recorded as paid: the "Pay 407" To do closes by itself (ticket_pay_close)
    update toll_tickets t set paid_by_company_at = now(), payment_reference = v_ref
     where t.paid_by_company_at is null and t.id in (select l.toll_ticket_id from toll_notice_read_lines l where l.read_id = s.read_id);
    -- a To do that also holds trips of another bill did not close: it goes, and the hourly job asks again for what is left only
    update tasks k set status = 'cancelled', completed_at = now(), completion_note = 'This bill was paid from Airwallex. What is left on it gets its own To do.',
           title = replace(k.title, ' (being sent by itself: do not pay it by hand)', '')
     where k.task_type = 'ticket_pay' and k.status = 'in_progress' and k.title like '%(being sent by itself: do not pay it by hand)' and k.dedupe_key in (select app.bill_pay_todo_keys(s.read_id));
    if v_by_hand > 0 then v_say := 'It was also recorded as paid by hand while it was being sent. It may have been paid twice: check the 407 account and Airwallex.'; end if;
  elsif v_status = 'failed' then
    if v_was = 'done' then
      update toll_tickets t set paid_by_company_at = null, payment_reference = null
       where t.payment_reference = v_ref and t.id in (select l.toll_ticket_id from toll_notice_read_lines l where l.read_id = s.read_id);
    end if;
    perform app.bill_pay_todo(s.read_id, false);
    select count(*) into v_by_hand from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = s.read_id and t.paid_by_company_at is not null;
    v_say := case when v_by_hand > 0 then 'The payment did not go through, and the bill is recorded as paid by hand. Check the 407 account: nothing more is owed if that payment is there.' else format('%s It is not sent again by itself. Check Airwallex, then pay it on the 407 site and record it as paid on its notices.',
      case when v_was = 'done' then 'The payment came back after it arrived.' else 'Airwallex did not pay it: ' || coalesce(nullif(p ->> 'error', ''), 'no reason given') || '.' end) end;
  end if;
  if v_status in ('done', 'failed') then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Airwallex answered.' where dedupe_key like 'bill_pay:' || s.id || ':stuck:%' and status in ('open', 'in_progress', 'waiting');
  end if;
  if v_say is not null then
    perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => format('407 bill %s of %s: %s', s.statement_key, app.fmt_money(s.amount_cents), case when v_status = 'done' then 'may be paid twice' when v_was = 'done' then 'the payment came back' else 'not paid' end), p_detail => left(v_say, 2000),
      p_related_table => 'toll_notice_reads', p_related_id => s.read_id, p_due_at => now() + interval '1 day', p_dedupe => 'bill_pay:' || s.id || ':' || v_status);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ the Admin's switch
create function public.server_bill_pay_view(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m bill_pay; r toll_notice_reads;
begin
  perform app.assert_admin(p_by);
  select * into m from bill_pay;
  r := app.bill_pay_newest();
  return jsonb_build_object('on', m.on_since is not null, 'set_by', (select full_name from users where id = m.set_by), 'set_at', m.set_at,
    'item_cap_cents', m.item_cap_cents, 'month_cap_cents', m.month_cap_cents, 'account_last4', right(m.account_number, 4),
    'bill', case when r.id is not null then jsonb_build_object('id', r.id, 'amount_cents', r.total_cents, 'statement_date', r.statement_date, 'due_on', r.due_on,
       'account_last4', right(regexp_replace(r.account_number, '\D', '', 'g'), 4), 'checks', app.bill_pay_checks(r.id),
       'status', (select s.status from bill_pay_sends s where s.read_id = r.id or s.statement_key = app.bill_key(r.statement_number))) end);
end $$;

-- one door for the three things an Admin does: on (with both limits, for the account on that statement), off, let one old statement go
create function public.server_bill_pay_set(p_by uuid, p_aal text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare m bill_pay; r toll_notice_reads; v_act text := p ->> 'act'; v_account text;
begin
  perform app.assert_admin(p_by);
  perform app.door_begin(p_by, p_aal);
  if app.api_key_is_agent(p_by) then raise exception 'An agent never changes how bills are paid' using errcode = '42501'; end if;
  if v_act is null or v_act not in ('on', 'off', 'allow') then raise exception 'On, off or allow' using errcode = '22023'; end if;
  -- stopping it needs no second step; anything that lets money out does
  if v_act <> 'off' and p_aal is distinct from 'aal2' then raise exception 'Sign in with two-step sign-in first' using errcode = '42501'; end if;
  select * into m from bill_pay for update;
  if v_act = 'off' then
    update bill_pay set on_since = null, set_by = p_by, set_at = now() where id;
    -- switched on again later, an old "let it go" counts for nothing
    delete from bill_pay_allow where read_id is not null;
  else
    select * into r from toll_notice_reads where id = (p ->> 'read')::uuid;
    if r.id is null or r.id is distinct from (app.bill_pay_newest()).id then raise exception 'Use the newest 407 statement on file' using errcode = '22023'; end if;
    if v_act = 'on' then
      v_account := regexp_replace(coalesce(r.account_number, ''), '\D', '', 'g');
      if length(v_account) < 6 then raise exception 'The newest 407 statement shows no account number' using errcode = '22023'; end if;
      update bill_pay set on_since = case when m.account_number = v_account then coalesce(m.on_since, now()) else now() end, set_by = p_by, set_at = now(), account_number = v_account,
        beneficiary_id = case when m.account_number = v_account then m.beneficiary_id end,
        item_cap_cents = (p ->> 'item_cap_cents')::bigint, month_cap_cents = (p ->> 'month_cap_cents')::bigint where id;
    else
      if m.on_since is null then raise exception 'Switch it on first' using errcode = '23514'; end if;
      if r.total_cents is distinct from (p ->> 'amount_cents')::bigint then raise exception 'The amount changed: open the page again' using errcode = '23514'; end if;
      insert into bill_pay_allow (read_id, amount_cents, allowed_by) values (r.id, r.total_cents, p_by)
      on conflict (read_id) do update set amount_cents = excluded.amount_cents, allowed_by = excluded.allowed_by, at = now();
    end if;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  select p_by, 'bill_pay_' || v_act, 'bill_pay', null, jsonb_build_object('on', m.on_since is not null, 'item_cap_cents', m.item_cap_cents, 'month_cap_cents', m.month_cap_cents),
         jsonb_build_object('on', b.on_since is not null, 'item_cap_cents', b.item_cap_cents, 'month_cap_cents', b.month_cap_cents, 'read', p ->> 'read', 'amount_cents', p -> 'amount_cents', 'req', 'REQ-1554') from bill_pay b;
  return public.server_bill_pay_view(p_by);
end $$;

-- the payee, made right after the switch: called with none it answers the account that still needs one,
-- and it is kept only for the account it was made for
create function public.server_bill_pay_payee(p_beneficiary text default null, p_account text default null) returns text
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
begin
  if p_beneficiary is null then return (select account_number from bill_pay where on_since is not null and beneficiary_id is null); end if;
  update bill_pay set beneficiary_id = p_beneficiary where on_since is not null and beneficiary_id is null and account_number = p_account;
  -- two Admins switched it on together: the first payee stays
  if not found and not exists (select 1 from bill_pay where on_since is not null and beneficiary_id is not null and account_number = p_account) then raise exception 'The 407 account changed while the payee was being made' using errcode = '23514'; end if;
  return null;
end $$;

-- the money job also runs for a 407 bill that is ready or on its way
alter function app.server_jobs_due() rename to server_jobs_due_pre8004;
create function app.server_jobs_due() returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select app.server_jobs_due_pre8004() || case when extract(minute from now())::int % 15 < 5
      and (exists (select 1 from bill_pay where on_since is not null) or exists (select 1 from bill_pay_sends where status in ('claimed', 'sent') or (status = 'done' and updated_at > now() - interval '10 days')))
      and (select d ->> 'send' is not null or d -> 'open' <> '[]'::jsonb from public.server_bill_pay_due() d)
    then '{"bills": true}'::jsonb else '{}'::jsonb end $$;

revoke all on function app.bill_key(text), app.bill_pay_newest(), app.bill_pay_seen(uuid), app.bill_pay_checks(uuid), app.bill_pay_todo(uuid, boolean), app.bill_pay_todo_keys(uuid), app.bill_pay_sending(uuid), app.server_jobs_due(), app.server_jobs_due_pre8004(),
  public.server_bill_pay_due(), public.server_bill_pay_claim(uuid), public.server_bill_pay_result(uuid, jsonb), public.server_bill_pay_view(uuid), public.server_bill_pay_set(uuid, text, jsonb), public.server_bill_pay_payee(text, text), public.server_bill_pay_watch()
  from public, anon, authenticated;
grant execute on function app.bill_key(text), app.bill_pay_newest(), app.bill_pay_seen(uuid), app.bill_pay_checks(uuid), app.bill_pay_todo(uuid, boolean), app.bill_pay_todo_keys(uuid), app.bill_pay_sending(uuid), app.server_jobs_due(), app.server_jobs_due_pre8004(),
  public.server_bill_pay_due(), public.server_bill_pay_claim(uuid), public.server_bill_pay_result(uuid, jsonb), public.server_bill_pay_view(uuid), public.server_bill_pay_set(uuid, text, jsonb), public.server_bill_pay_payee(text, text), public.server_bill_pay_watch()
  to service_role;
