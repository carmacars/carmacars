-- 5842 (REQ-475, the owner, Nov 8): "make sure that we dont pay another month of onlinejobs or any other subscriptions that
-- arent necessary" and "make sure to note those expenses in the website". Record: docs/changes/2026-12-04-tw6jrh-w5.md.
--
-- 1. company_subscriptions: each subscription the company pays (the service, what it is for, the amount and HST a charge,
--    monthly or yearly, the next renewal date, its expense category). Entered by an Admin or Finance.
-- 2. Flag to cancel (Admin or Finance): the subscription is marked not needed with the reason and an Admin To do is raised,
--    due on the renewal date: "Cancel <service> before <date>". Cancelling it at the provider stays a person's task; nothing
--    here signs in to a provider or moves money. Mark cancelled records the date and closes the To do.
-- 3. The daily job: a subscription not cancelled whose renewal date has come is noted as a company expense (category,
--    amount and HST of a charge, "Subscription renewal: <service>") and its renewal date moves on by its cadence. Admin
--    voids the expense if the charge was different. The renewal keeps the day of the month it was entered with (a
--    subscription that renews on the 31st renews on Feb 28, then Mar 31). Editing the renewal date moves the open cancel To do.
-- 4. The door: ops_read subscriptions; ops_do subscription_save, subscription_flag, subscription_cancelled (Admin and
--    Finance; the database checks).
-- No applied migration is edited.

create table company_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(btrim(name)) between 1 and 120),
  purpose         text check (char_length(purpose) <= 300),
  amount_cents    bigint not null check (amount_cents > 0),
  hst_cents       bigint not null default 0 check (hst_cents >= 0),
  cadence         text not null default 'monthly' check (cadence in ('monthly', 'yearly')),
  renews_on       date not null,
  renew_day       smallint not null check (renew_day between 1 and 31),   -- the day of the month it renews on (31 stays 31, not 28 after February)
  category        text not null default 'software' references company_expense_categories (code),
  needed          boolean not null default true,
  cancel_flag_at  timestamptz,
  cancel_flag_by  uuid references users (id),
  cancel_reason   text check (char_length(cancel_reason) <= 300),
  cancelled_on    date,
  task_id         uuid references tasks (id) on delete set null,
  last_expense_id uuid references company_expenses (id) on delete set null,
  created_by      uuid references users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (needed or cancel_flag_at is not null)
);
create index company_subscriptions_renews on company_subscriptions (renews_on) where cancelled_on is null;
create index company_subscriptions_category on company_subscriptions (category);
create index company_subscriptions_task on company_subscriptions (task_id);
create index company_subscriptions_expense on company_subscriptions (last_expense_id);
alter table company_subscriptions enable row level security;
create policy admin_all on company_subscriptions for select to authenticated using (app.is_admin());
create trigger audit_company_subscriptions after insert or update or delete on company_subscriptions for each row execute function app.audit_row();
create trigger company_subscriptions_updated before update on company_subscriptions for each row execute function app.set_updated_at();
comment on table company_subscriptions is 'REQ-475 (5842): each subscription the company pays, with its next renewal date. Flag to cancel raises an Admin To do due on the renewal date; the daily job notes each renewal as a company expense.';

create function app.subscription_gate(p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'finance')) then
    raise exception 'Subscriptions are for Admins and Finance' using errcode = '42501';
  end if;
end $$;

create function app.subscriptions_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.subscription_gate(p_by);
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'purpose', s.purpose, 'amount_cents', s.amount_cents, 'hst_cents', s.hst_cents,
        'cadence', s.cadence, 'renews_on', s.renews_on, 'days_left', s.renews_on - app.today(), 'category', s.category,
        'category_label', (select c.label from company_expense_categories c where c.code = s.category),
        'needed', s.needed, 'cancel_flag_at', s.cancel_flag_at, 'cancel_reason', s.cancel_reason, 'cancelled_on', s.cancelled_on,
        'status', case when s.cancelled_on is not null then 'cancelled' when not s.needed then 'to_cancel' else 'active' end)
        order by (s.cancelled_on is not null), s.renews_on, s.name), '[]'::jsonb) from company_subscriptions s),
    'monthly_cents', (select coalesce(sum(case s.cadence when 'yearly' then round((s.amount_cents + s.hst_cents) / 12.0) else s.amount_cents + s.hst_cents end), 0)::bigint
                        from company_subscriptions s where s.cancelled_on is null),
    'categories', (select coalesce(jsonb_agg(jsonb_build_array(c.code, c.label) order by c.label), '[]'::jsonb) from company_expense_categories c where c.is_active));
end $$;

create function app.subscription_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_on date := nullif(p ->> 'renews_on', '')::date;
  s company_subscriptions;
begin
  perform app.subscription_gate(p_by);
  if v_name = '' then raise exception 'Write the service''s name' using errcode = '22023'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter the amount of one charge' using errcode = '22023'; end if;
  if v_on is null then raise exception 'Enter the next renewal date' using errcode = '22023'; end if;
  if coalesce(p ->> 'cadence', 'monthly') not in ('monthly', 'yearly') then raise exception 'Choose monthly or yearly' using errcode = '22023'; end if;
  if v_id is null then
    insert into company_subscriptions (name, purpose, amount_cents, hst_cents, cadence, renews_on, renew_day, category, created_by)
    values (v_name, nullif(btrim(p ->> 'purpose'), ''), v_amount, coalesce(nullif(p ->> 'hst_cents', '')::bigint, 0), coalesce(p ->> 'cadence', 'monthly'), v_on,
            extract(day from v_on)::smallint,
            coalesce(nullif(p ->> 'category', ''), 'software'), p_by)
    returning * into s;
  else
    update company_subscriptions set name = v_name, purpose = nullif(btrim(p ->> 'purpose'), ''), amount_cents = v_amount,
           hst_cents = coalesce(nullif(p ->> 'hst_cents', '')::bigint, 0), cadence = coalesce(p ->> 'cadence', cadence),
           renew_day = case when renews_on = v_on then renew_day else extract(day from v_on)::smallint end, renews_on = v_on,
           category = coalesce(nullif(p ->> 'category', ''), category)
     where id = v_id returning * into s;
    if s.id is null then raise exception 'Subscription not found' using errcode = 'P0002'; end if;
    -- the open cancel To do follows the renewal date
    update tasks set due_at = (s.renews_on::timestamp at time zone 'America/Toronto'),
           title = 'Cancel ' || s.name || ' before ' || to_char(s.renews_on, 'FMMon FMDD, YYYY')
     where id = s.task_id and status in ('open', 'in_progress', 'waiting')
       and (due_at is distinct from (s.renews_on::timestamp at time zone 'America/Toronto') or title is distinct from 'Cancel ' || s.name || ' before ' || to_char(s.renews_on, 'FMMon FMDD, YYYY'));
  end if;
  return to_jsonb(s);
end $$;

create function app.subscription_flag(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s company_subscriptions;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
begin
  perform app.subscription_gate(p_by);
  select * into s from company_subscriptions where id = nullif(p ->> 'id', '')::uuid for update;
  if s.id is null then raise exception 'Subscription not found' using errcode = 'P0002'; end if;
  if s.cancelled_on is not null then raise exception 'It is already cancelled' using errcode = '22023'; end if;
  if v_reason is null then raise exception 'Say why it is not needed' using errcode = '22023'; end if;
  update company_subscriptions set needed = false, cancel_flag_at = now(), cancel_flag_by = p_by, cancel_reason = v_reason,
         task_id = coalesce(task_id, app.raise_task('subscription_cancel', 'Cancel ' || s.name || ' before ' || to_char(s.renews_on, 'FMMon FMDD, YYYY'),
           'Flagged as not needed: ' || v_reason || '. Cancel it at the provider before it renews, then press Mark cancelled on Expenses > Subscriptions.',
           p_related_table => 'company_subscriptions', p_related_id => s.id, p_due_at => (s.renews_on::timestamp at time zone 'America/Toronto'),
           p_priority => 'high', p_dedupe => 'subscription_cancel:' || s.id, p_queue => 'admin', p_created_by => p_by))
   where id = s.id returning * into s;
  return to_jsonb(s);
end $$;

create function app.subscription_cancelled(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s company_subscriptions;
begin
  perform app.subscription_gate(p_by);
  select * into s from company_subscriptions where id = nullif(p ->> 'id', '')::uuid for update;
  if s.id is null then raise exception 'Subscription not found' using errcode = 'P0002'; end if;
  update company_subscriptions set cancelled_on = coalesce(nullif(p ->> 'on', '')::date, app.today()), needed = false,
         cancel_flag_at = coalesce(cancel_flag_at, now()), cancel_flag_by = coalesce(cancel_flag_by, p_by),
         cancel_reason = coalesce(cancel_reason, nullif(btrim(p ->> 'reason'), ''), 'Cancelled')
   where id = s.id returning * into s;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Marked cancelled'
   where id = s.task_id and status in ('open', 'in_progress', 'waiting');
  return to_jsonb(s);
end $$;

-- the next renewal after p_on: one month or one year on, on the subscription's day of the month (the month's last day when shorter)
create function app.subscription_next(p_on date, p_cadence text, p_day integer) returns date
language sql immutable set search_path = public, app, pg_temp as $$
  select m + (least(p_day, extract(day from (m + interval '1 month' - interval '1 day'))::integer) - 1)
    from (select (date_trunc('month', p_on) + case p_cadence when 'yearly' then interval '1 year' else interval '1 month' end)::date as m) x
$$;

-- the daily job: each renewal that has come is noted as an expense, and the next renewal date set
create function app.job_subscriptions(p_today date default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := coalesce(p_today, app.today());
  s company_subscriptions;
  v_exp uuid;
  n integer := 0;
begin
  for s in select * from company_subscriptions where cancelled_on is null and renews_on <= v_today order by renews_on for update skip locked loop
    begin
      insert into company_expenses (expense_on, category, description, amount_cents, hst_cents)
      values (s.renews_on, s.category, 'Subscription renewal: ' || s.name, s.amount_cents, s.hst_cents) returning id into v_exp;
      update company_subscriptions set last_expense_id = v_exp,
             renews_on = app.subscription_next(s.renews_on, s.cadence, s.renew_day)
       where id = s.id;
      n := n + 1;
    exception when others then
      raise warning 'job_subscriptions: % not noted: %', s.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5842;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'ops_read' and p_name = 'subscriptions') or (p_call = 'ops_do' and p_name in ('subscription_save', 'subscription_flag', 'subscription_cancelled')) then
    perform app.door_begin(p_user, p_aal);
    p := coalesce(p, '{}'::jsonb) - '_va';
    return case p_name when 'subscriptions' then app.subscriptions_read(p_user) when 'subscription_save' then app.subscription_save(p_user, p)
                       when 'subscription_flag' then app.subscription_flag(p_user, p) else app.subscription_cancelled(p_user, p) end;
  end if;
  return app.door_pre5842(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5842(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the subscriptions job is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the subscriptions job is not scheduled', sqlerrm;
    return;
  end;
  -- 6:17 Toronto (11:17 UTC in winter)
  perform cron.schedule('carmacars-req475-subscriptions', '17 11 * * *', $q$select app.job_subscriptions()$q$);
end $$;

revoke all on function app.subscription_next(date, text, integer) from public, anon, authenticated;
grant execute on function app.subscription_next(date, text, integer) to service_role;
revoke all on function app.subscription_gate(uuid), app.subscriptions_read(uuid), app.subscription_save(uuid, jsonb), app.subscription_flag(uuid, jsonb),
  app.subscription_cancelled(uuid, jsonb), app.job_subscriptions(date) from public, anon, authenticated;
grant execute on function app.subscription_gate(uuid), app.subscriptions_read(uuid), app.subscription_save(uuid, jsonb), app.subscription_flag(uuid, jsonb),
  app.subscription_cancelled(uuid, jsonb), app.job_subscriptions(date) to service_role;
