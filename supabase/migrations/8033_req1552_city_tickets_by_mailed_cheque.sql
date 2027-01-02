-- REQ-1552 (the owner, Jan 2 2027: "figure out a way to automate the payments for the city tickets and the checks for tickets"):
-- no city takes a payment without a person except a cheque in the mail, so a ticket is paid by a cheque printed and mailed by
-- PostGrid from our own bank account. Ships OFF with no limits set. An Admin with two-step sign-in turns it on and sets
-- both limits. Every check is here, in code: only the cities below, one cheque per ticket ever, only with time to arrive.

create table public.city_pay (
  id boolean primary key default true check (id),
  on_since timestamptz,
  set_by uuid references public.users(id),
  set_at timestamptz,
  -- our own bank account as PostGrid knows it (its id and last 4 only), read from PostGrid when this is switched on
  bank_id text,
  bank_last4 text check (bank_last4 ~ '^[0-9]{4}$'),
  item_cap_cents bigint not null default 0 check (item_cap_cents between 0 and 50000),
  week_cap_cents bigint not null default 0 check (week_cap_cents between 0 and 200000),
  check (on_since is null or (set_by is not null and bank_id is not null and item_cap_cents > 0 and week_cap_cents >= item_cap_cents))
);
insert into public.city_pay default values;
create index city_pay_set_by_idx on public.city_pay (set_by);

-- one row per ticket ever: the unique keys are what stop a second cheque, whatever happened to the first
create table public.city_pay_sends (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null unique references public.toll_tickets(id),
  payee text not null,
  notice_key text not null check (notice_key <> ''),
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'claimed' check (status in ('claimed', 'sent', 'mailed', 'failed')),
  cheque_id text,
  cheque_number text,
  error text,
  approved_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (payee, notice_key)
);
create index city_pay_sends_approved_by_idx on public.city_pay_sends (approved_by);

do $$
declare t text;
begin
  foreach t in array array['city_pay', 'city_pay_sends'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create policy admin_all on public.%I for select to authenticated using (app.is_admin())', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function app.audit_row(%L)', t, t, case when t = 'city_pay' then 'redact' else '' end);
  end loop;
end $$;

-- who a cheque can go to: only the payee and address printed on the city's own payment page (read Jan 2 2027). A change is a
-- migration, never a setting: this is where the money goes. Toronto's camera orders go to the city since Jan 20 2025 only.
--   Toronto parking: toronto.ca, Pay your parking violation. Toronto red light camera: toronto.ca, Pay red light camera penalties.
--   Mississauga: mississauga.ca, Pay a parking ticket (penalty notice). Brampton: brampton.ca, Penalty notice payment.
create function app.city_payee(p_kind text, p_authority text, p_at timestamptz) returns jsonb
language sql stable set search_path = public, app, pg_temp as $$
  select to_jsonb(x) from (values
    ('toronto_parking', 'parking', '(city of )?toronto( police( service)?)?( parking( violations?| operations?)?)?', date '2017-08-28', '[A-Z]{1,2}[0-9]{6,8}',
      'Treasurer, City of Toronto', 'APS Operations, Box 4282', 'Postal Station "A"', 'Toronto', 'M5W 5W5'),
    ('toronto_camera', 'camera_offence', '(city of )?toronto', date '2025-01-20', '[A-Z]{0,3}[0-9]{6,12}',
      'City of Toronto, APS Operations', 'PO Box 9351', 'STN A', 'Toronto', 'M5W 3M2'),
    ('mississauga_parking', 'parking', '(corporation of the )?(city of )?mississauga( parking( enforcement)?)?', date '2014-01-01', '[A-Z]{0,3}[0-9]{6,12}',
      'The Corporation of the City of Mississauga', 'P.O. Box 3085', 'Station A', 'Mississauga', 'L5A 4E3'),
    ('brampton_parking', 'parking', '(corporation of the )?(city of )?brampton( parking( enforcement)?)?', date '2014-01-01', '[A-Z]{0,3}[0-9]{6,12}',
      'City of Brampton', 'P.O. Box 93', null, 'Brampton', 'L6V 2K7')
  ) as x (key, kind, pattern, since, number, name, line1, line2, city, postal)
  where x.kind = p_kind and lower(regexp_replace(btrim(coalesce(p_authority, '')), '\s+', ' ', 'g')) ~ ('^(the )?' || x.pattern || '$') and app.local_date(p_at) >= x.since $$;

create function app.city_pay_checks(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m city_pay; t toll_tickets; v_to jsonb; v_key text; v_week bigint;
begin
  select * into m from city_pay;
  select * into t from toll_tickets where id = p_ticket;
  if t.id is null then return null; end if;
  v_to := app.city_payee(t.kind, t.authority, t.occurred_at);
  v_key := app.bill_key(t.notice_number);
  select coalesce(sum(amount_cents), 0) into v_week from city_pay_sends where status <> 'failed' and ticket_id <> t.id and created_at > now() - interval '7 days';
  return '[]'::jsonb || app.mc('city', 'The city takes a mailed cheque', v_to is not null)
    || app.mc('number', 'It has a violation number of the city''s own form', v_key ~ ('^' || coalesce(v_to ->> 'number', '[A-Z]{0,3}[0-9]{6,12}') || '$'))
    || app.mc('notice', 'A copy of the notice is on file', t.document_id is not null, true)
    -- a wrong digit pays somebody else's ticket: two models read it alike (ticket_intake.agreed, 8034), its text was read from
    -- the file itself, or a person typed, changed or confirmed it. The notice's own total is the amount, and the day is near.
    || app.mc('read', 'Its number, amount and due date were read twice alike or checked by a person', coalesce(t.due_on between app.local_date(t.occurred_at) and app.today() + 75, true) and not exists (
         select 1 from toll_notice_read_lines l join toll_notice_reads r on r.id = l.read_id
          where l.toll_ticket_id = t.id and r.status = 'confirmed'
            and (r.total_cents <> (select sum(o.amount_cents) from toll_notice_read_lines o where o.read_id = r.id and o.status <> 'excluded')
              or (r.method = 'vision' and not l.edited and exists (select 1 from audit_log a where a.action = 'toll_read_auto_confirmed' and a.entity_id = r.id::text)
                  and not exists (select 1 from ticket_intake i where i.read_id = r.id and i.agreed)))), true)
    || app.mc('ours', 'The plate is our car and the ticket is tied to its rental', t.vehicle_id is not null and t.booking_id is not null and t.matched_to = 'renter', true)
    || app.mc('dispute', 'It is not in dispute', t.dispute_stage is not distinct from 'not_disputed', true)
    || app.mc('unpaid', 'Nobody recorded it as paid', t.paid_by_company_at is null and t.status not in ('closed', 'company_paid', 'forwarded_to_owner'))
    || app.mc('by_hand', 'Nobody took or closed its To do to pay it by hand', not exists (select 1 from tasks k where k.status in ('in_progress', 'waiting', 'done') and k.dedupe_key = 'ticket_pay:' || t.id))
    || app.mc('once', 'No cheque was ever sent for it', not exists (select 1 from city_pay_sends s where s.ticket_id = t.id or (s.payee = v_to ->> 'key' and s.notice_key = v_key)))
    -- the city counts the day it arrives, not the postmark: 2 business days to print, the rest for the mail
    || app.mc('in_time', 'A cheque arrives before the due date (8 business days)', coalesce(t.due_on >= app.add_business_days(app.today(), 8), false))
    -- an older one may have been paid by hand and never recorded
    || app.mc('new', 'It came after this was switched on', coalesce(t.created_at >= m.on_since and t.occurred_at >= m.on_since, false))
    || app.mc('item_limit', format('Within the limit of %s for one', app.fmt_money(m.item_cap_cents)), t.amount_cents between 1 and m.item_cap_cents)
    || app.mc('week_limit', format('Seven days stay within %s (%s sent so far)', app.fmt_money(m.week_cap_cents), app.fmt_money(v_week)), v_week + t.amount_cents <= m.week_cap_cents, true);
end $$;

-- a ticket whose cheque is on its way: no To do asks a person to pay it (app.job_recover_charges asks this)
create or replace function app.bill_pay_sending(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bill_pay_sends s join toll_notice_read_lines l on l.read_id = s.read_id where s.status in ('claimed', 'sent') and l.toll_ticket_id = p_ticket)
      or exists (select 1 from city_pay_sends s where s.status in ('claimed', 'sent') and s.ticket_id = p_ticket) $$;

-- its To do is held while the cheque is on its way, and comes back when it did not go
create function app.city_pay_todo(p_ticket uuid, p_sending boolean) returns void
language sql volatile security definer set search_path = public, app, pg_temp as $$
  update tasks k set status = case when p_sending then 'in_progress' else 'open' end,
         title = case when p_sending then left(k.title, 140) || ' (a cheque is being mailed: do not pay it by hand)' else replace(k.title, ' (a cheque is being mailed: do not pay it by hand)', '') end
   where k.task_type = 'ticket_pay' and k.status = case when p_sending then 'open' else 'in_progress' end
     and (p_sending or k.title like '%(a cheque is being mailed: do not pay it by hand)') and k.dedupe_key = 'ticket_pay:' || p_ticket $$;

-- no answer for 6 hours, or not in the mail after 3 business days: a person is told once. It stays followed.
create function public.server_city_pay_watch() returns void
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare s record;
begin
  for s in select c.*, t.notice_number, t.due_on, t.booking_id from city_pay_sends c join toll_tickets t on t.id = c.ticket_id
            where (c.status = 'claimed' and c.created_at < now() - interval '6 hours') or (c.status = 'sent' and app.add_business_days(app.local_date(c.created_at), 3) < app.today()) loop
    continue when exists (select 1 from tasks k where k.dedupe_key = 'city_pay:' || s.id || ':stuck:' || s.status);
    perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => format('Cheque for ticket %s, %s: %s', s.notice_number, app.fmt_money(s.amount_cents), case when s.status = 'claimed' then 'no answer from PostGrid' else 'not mailed yet' end),
      p_detail => format('It is due on %s. Look for the cheque in PostGrid. Cancel it there before anybody pays the ticket another way.', s.due_on),
      p_booking => s.booking_id, p_related_table => 'toll_tickets', p_related_id => s.ticket_id, p_due_at => now() + interval '1 day', p_dedupe => 'city_pay:' || s.id || ':stuck:' || s.status);
  end loop;
end $$;

create function app.city_pay_next() returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.id from city_pay m, toll_tickets t
   where m.on_since is not null and t.created_at >= m.on_since and t.paid_by_company_at is null and t.kind in ('parking', 'camera_offence') and t.dispute_stage = 'not_disputed'
     and not exists (select 1 from city_pay_sends s where s.ticket_id = t.id)
     and app.money_auto_failed(app.city_pay_checks(t.id)) is null
   order by t.due_on, t.id limit 1 $$;

-- what the job does next: one ticket that passes everything, our name and address for the cheque, and the cheques on their way
create function public.server_city_pay_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('send', app.city_pay_next(),
    'from', jsonb_build_object('name', (app.settings()).company_legal_name, 'address', (app.settings()).company_address),
    'open', coalesce((select jsonb_agg(jsonb_build_object('send_id', s.id, 'cheque_id', s.cheque_id, 'stale', s.created_at < now() - interval '1 day') order by s.created_at)
       -- a mailed one is looked at once a day for a month: it can still be cancelled
       from city_pay_sends s where s.status in ('claimed', 'sent') or (s.status = 'mailed' and s.created_at > now() - interval '30 days' and s.updated_at < now() - interval '20 hours')), '[]'::jsonb)) $$;

-- checked again under one lock, then written down before anything is asked of PostGrid
create function public.server_city_pay_claim(p_ticket uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare m city_pay; t toll_tickets; s city_pay_sends; v_why text; v_to jsonb;
begin
  select * into m from city_pay for update;
  if m.on_since is null then return jsonb_build_object('ok', false, 'reason', 'Paying city tickets is switched off'); end if;
  if not app.user_is_admin(m.set_by) then return jsonb_build_object('ok', false, 'reason', 'The Admin who switched it on is not an Admin any more: switch it on again'); end if;
  select * into t from toll_tickets where id = p_ticket for update;
  if t.id is null then return jsonb_build_object('ok', false, 'reason', 'Not found'); end if;
  v_why := app.money_auto_failed(app.city_pay_checks(t.id));
  if v_why is not null then return jsonb_build_object('ok', false, 'reason', v_why); end if;
  v_to := app.city_payee(t.kind, t.authority, t.occurred_at);
  insert into city_pay_sends (ticket_id, payee, notice_key, amount_cents, approved_by)
  values (t.id, v_to ->> 'key', app.bill_key(t.notice_number), t.amount_cents, m.set_by) returning * into s;
  perform app.city_pay_todo(t.id, true);
  return jsonb_build_object('ok', true, 'send_id', s.id, 'amount_cents', s.amount_cents, 'bank_id', m.bank_id, 'notice', app.bill_key(t.notice_number), 'to', v_to - array['key', 'kind', 'pattern', 'since', 'number']);
end $$;

-- nobody records it as paid by hand while a cheque is on its way: the cheque is cancelled first, or it is paid twice
create function app.city_pay_hold() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if exists (select 1 from city_pay_sends s where s.ticket_id = new.id and s.status in ('claimed', 'sent')) then
    raise exception 'A cheque for this ticket is on its way. Cancel it in PostGrid and wait an hour. When PostGrid has none, press No cheque on Automatic releases' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger city_pay_hold before update of paid_by_company_at on public.toll_tickets for each row when (old.paid_by_company_at is null and new.paid_by_company_at is not null) execute function app.city_pay_hold();

create function public.server_city_pay_result(p_send uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare s city_pay_sends; t toll_tickets; v_status text := p ->> 'status'; v_was text;
begin
  if v_status is null or v_status not in ('sent', 'mailed', 'failed') then raise exception 'Unknown result' using errcode = '22023'; end if;
  select * into s from city_pay_sends where id = p_send for update;
  -- a mailed cheque can still be cancelled or come back: that one change is still heard
  if s.id is null or s.status = 'failed' or (s.status = 'mailed' and v_status = 'sent') then return jsonb_build_object('ok', false); end if;
  v_was := s.status;
  update city_pay_sends set status = v_status, cheque_id = coalesce(cheque_id, p ->> 'cheque_id'), cheque_number = coalesce(p ->> 'cheque_number', cheque_number),
         error = left(p ->> 'error', 500), updated_at = now() where id = s.id returning * into s;
  if v_status = 'sent' or v_status = v_was then return jsonb_build_object('ok', true); end if;
  select * into t from toll_tickets where id = s.ticket_id for update;
  if v_status = 'mailed' then
    -- recorded as paid on the day it went in the mail: its To do closes by itself (ticket_pay_close)
    update toll_tickets set paid_by_company_at = now(), payment_reference = format('Cheque %s, mailed %s', coalesce(s.cheque_number, s.cheque_id), to_char(app.today(), 'YYYY-MM-DD')) where id = t.id and paid_by_company_at is null;
  else
    if v_was = 'mailed' then
      update toll_tickets set paid_by_company_at = null, payment_reference = null where id = t.id and payment_reference like 'Cheque %';
    end if;
    perform app.city_pay_todo(t.id, false);
    perform app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => format('Cheque for ticket %s, %s: %s', t.notice_number, app.fmt_money(s.amount_cents), case when v_was = 'mailed' then 'cancelled after it was mailed' else 'not sent' end),
      p_detail => left(format('The cheque did not go: %s. It is not sent again by itself. Look in PostGrid that there is no cheque for it, then pay the ticket on the city''s page before %s and record it as paid.', coalesce(nullif(p ->> 'error', ''), 'no reason given'), t.due_on), 2000),
      p_booking => t.booking_id, p_related_table => 'toll_tickets', p_related_id => t.id, p_due_at => now() + interval '1 day', p_dedupe => 'city_pay:' || s.id || ':failed');
  end if;
  update tasks set status = 'done', completed_at = now(), completion_note = 'PostGrid answered.' where dedupe_key like 'city_pay:' || s.id || ':stuck:%' and status in ('open', 'in_progress', 'waiting');
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ the Admin's switch
create function public.server_city_pay_view(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m city_pay;
begin
  perform app.assert_admin(p_by);
  select * into m from city_pay;
  return jsonb_build_object('on', m.on_since is not null, 'item_cap_cents', m.item_cap_cents, 'week_cap_cents', m.week_cap_cents, 'bank_last4', m.bank_last4,
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'notice', x.notice_number, 'amount_cents', x.amount_cents, 'due_on', x.due_on, 'status', x.status, 'stuck', x.stuck,
         'why', case when x.status is null and m.on_since is not null then app.money_auto_failed(app.city_pay_checks(x.id)) end) order by x.due_on nulls last)
       from (select t.id, t.notice_number, t.amount_cents, t.due_on, s.status, coalesce(s.status = 'claimed' and s.cheque_id is null and s.created_at < now() - interval '6 hours', false) as stuck from toll_tickets t left join city_pay_sends s on s.ticket_id = t.id
              where t.kind in ('parking', 'camera_offence') and (t.paid_by_company_at is null or s.updated_at > now() - interval '14 days')
                and t.status not in ('closed', 'company_paid', 'forwarded_to_owner') and t.matched_to not in ('owner_outside_program', 'turo_only')
              order by t.due_on nulls last limit 20) x), '[]'::jsonb));
end $$;

-- on (with both limits and our bank account as PostGrid gave it to the server) and off
create function public.server_city_pay_set(p_by uuid, p_aal text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare m city_pay; v_act text := p ->> 'act';
begin
  perform app.assert_admin(p_by);
  perform app.door_begin(p_by, p_aal);
  if app.api_key_is_agent(p_by) then raise exception 'An agent never changes how tickets are paid' using errcode = '42501'; end if;
  if v_act is null or v_act not in ('on', 'off', 'no_cheque') then raise exception 'On, off or no cheque' using errcode = '22023'; end if;
  -- stopping it needs no second step; anything that lets money out does
  if v_act <> 'off' and p_aal is distinct from 'aal2' then raise exception 'Sign in with two-step sign-in first' using errcode = '42501'; end if;
  select * into m from city_pay for update;
  if v_act = 'no_cheque' then
    -- only for a cheque PostGrid never confirmed (no id): one with an id is cancelled there, and we hear it.
    -- PostGrid cannot tell us: an Admin looked there and no cheque exists. The ticket goes back to a person, never to a second cheque
    perform 1 from city_pay_sends s where s.ticket_id = (p ->> 'ticket')::uuid and s.status = 'claimed' and s.cheque_id is null and s.created_at < now() - interval '6 hours';
    if not found then raise exception 'No cheque for this ticket waits for an answer' using errcode = '23514'; end if;
    perform public.server_city_pay_result((select id from city_pay_sends where ticket_id = (p ->> 'ticket')::uuid), '{"status": "failed", "error": "an Admin looked in PostGrid and there is no cheque"}');
  elsif v_act = 'off' then
    update city_pay set on_since = null, set_by = p_by, set_at = now() where id;
  else
    if coalesce(p ->> 'bank_id', '') = '' then raise exception 'PostGrid has no bank account of ours' using errcode = '22023'; end if;
    update city_pay set on_since = coalesce(m.on_since, now()), set_by = p_by, set_at = now(), bank_id = p ->> 'bank_id', bank_last4 = p ->> 'bank_last4',
      item_cap_cents = (p ->> 'item_cap_cents')::bigint, week_cap_cents = (p ->> 'week_cap_cents')::bigint where id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  select p_by, 'city_pay_' || v_act, 'city_pay', null, jsonb_build_object('on', m.on_since is not null, 'item_cap_cents', m.item_cap_cents, 'week_cap_cents', m.week_cap_cents),
         jsonb_build_object('on', c.on_since is not null, 'item_cap_cents', c.item_cap_cents, 'week_cap_cents', c.week_cap_cents, 'ticket', p ->> 'ticket', 'req', 'REQ-1552') from city_pay c;
  return public.server_city_pay_view(p_by);
end $$;

-- the bills job also runs for a ticket that is ready or a cheque on its way
alter function app.server_jobs_due() rename to server_jobs_due_pre8033;
create function app.server_jobs_due() returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select app.server_jobs_due_pre8033() || case when extract(minute from now())::int % 15 < 5
      and (exists (select 1 from city_pay_sends where status in ('claimed', 'sent') or (status = 'mailed' and created_at > now() - interval '30 days' and updated_at < now() - interval '20 hours')) or ((select on_since from city_pay) is not null and app.city_pay_next() is not null))
    then '{"bills": true}'::jsonb else '{}'::jsonb end $$;

revoke all on function app.city_payee(text, text, timestamptz), app.city_pay_checks(uuid), app.city_pay_todo(uuid, boolean), app.city_pay_next(), app.city_pay_hold(), app.server_jobs_due(), app.server_jobs_due_pre8033(),
  public.server_city_pay_watch(), public.server_city_pay_due(), public.server_city_pay_claim(uuid), public.server_city_pay_result(uuid, jsonb), public.server_city_pay_view(uuid), public.server_city_pay_set(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function app.city_payee(text, text, timestamptz), app.city_pay_checks(uuid), app.city_pay_todo(uuid, boolean), app.city_pay_next(), app.city_pay_hold(), app.server_jobs_due(), app.server_jobs_due_pre8033(),
  public.server_city_pay_watch(), public.server_city_pay_due(), public.server_city_pay_claim(uuid), public.server_city_pay_result(uuid, jsonb), public.server_city_pay_view(uuid), public.server_city_pay_set(uuid, text, jsonb)
  to service_role;
