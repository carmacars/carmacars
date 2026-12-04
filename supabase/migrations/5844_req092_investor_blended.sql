-- 5844 (REQ-092, the owner, Oct 2026): "Investor payments: 12 blended payments." Record: docs/changes/2026-12-04-tw6jrh-w5.md.
--
-- 1. investments.repayment: monthly_return (0010's Returns on the Invested Amount, as before) or blended: the principal and
--    the Yearly Percentage repaid in equal monthly payments (a blended payment: interest on the balance, the rest principal),
--    over investments.blended_months (Program settings investor_blended_months, 12, when an Admin sets it).
-- 2. app.investment_blended_schedule: the payments, each due on the 15th of the month after its month (0010's Payment
--    Date), with the interest, the principal and the balance after it; the last payment clears the balance. Computed and
--    shown only: nothing here pays or prepares a payout.
-- 3. A blended investment earns no monthly Return (app.accrue_investment_return skips it): its interest is in the payments.
-- 4. The door: admin_do investment_repayment_set (Admin; before any Return is recorded on it); admin_read and
--    investor_read investment_schedules (an investor reads only their own).
-- The cohost flow of REQ-092 (revenue to the corporation, then the owner's share paid out) is the existing split: every
-- rental is collected by the Company (booking_splits.collected_cents) and the owner's share is paid on the owner statement
-- (owner_payout_cents); tested in 02_owner_month and 99_r48_money_rules. No change here. No applied migration is edited.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5844: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table program_settings add column if not exists investor_blended_months integer not null default 12 check (investor_blended_months between 1 and 120);
comment on column program_settings.investor_blended_months is 'REQ-092 (5844): the number of blended monthly payments of an investment repaid that way (the owner: 12).';

alter table investments add column if not exists repayment text not null default 'monthly_return' check (repayment in ('monthly_return', 'blended')),
  add column if not exists blended_months integer check (blended_months between 1 and 120),
  add constraint investments_blended_months check (repayment <> 'blended' or blended_months is not null);
comment on column investments.repayment is 'REQ-092 (5844): monthly_return (Returns on the Invested Amount, 0010) or blended (principal and the Yearly Percentage in equal monthly payments over blended_months).';

-- the schedule: equal payments (the loan formula), interest each month on the balance at the yearly rate / 12
create function app.investment_blended_schedule(p_principal bigint, p_yearly_bps integer, p_months integer, p_start date) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  r numeric := p_yearly_bps / 10000.0 / 12;
  v_pay bigint;
  v_bal bigint := p_principal;
  v_int bigint;
  v_prin bigint;
  v_out jsonb := '[]'::jsonb;
  k integer;
begin
  if p_principal is null or p_principal <= 0 or p_months is null or p_months < 1 then return '[]'::jsonb; end if;
  v_pay := case when r = 0 then ceil(p_principal::numeric / p_months) else round(p_principal * r / (1 - power(1 + r, -p_months))) end;
  for k in 1 .. p_months loop
    v_int := round(v_bal * r);
    v_prin := case when k = p_months then v_bal else least(v_bal, v_pay - v_int) end;
    v_bal := v_bal - v_prin;
    v_out := v_out || jsonb_build_object('n', k, 'month', (date_trunc('month', p_start) + make_interval(months => k - 1))::date,
      'due_on', (date_trunc('month', p_start) + make_interval(months => k))::date + 14,
      'payment_cents', v_int + v_prin, 'interest_cents', v_int, 'principal_cents', v_prin, 'balance_cents', v_bal);
  end loop;
  return v_out;
end $$;
comment on function app.investment_blended_schedule(bigint, integer, integer, date) is 'REQ-092 (5844): equal monthly blended payments of a principal at a yearly rate over a number of months from a start date; each due on the 15th of the month after its month. The last payment clears the balance.';

create function app.investment_schedules(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_investor uuid := nullif(p ->> 'investor', '')::uuid;
begin
  if not app.user_is_admin(p_by) then
    v_investor := (select iv.id from investors iv where iv.user_id = p_by limit 1);
    if v_investor is null then raise exception 'Not permitted' using errcode = '42501'; end if;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('investment_id', i.id, 'investment_date', i.investment_date, 'principal_cents', i.principal_cents,
      'yearly_bps', i.yearly_bps, 'months', i.blended_months,
      'schedule', app.investment_blended_schedule(i.principal_cents, i.yearly_bps, i.blended_months, i.investment_date)) order by i.investment_date), '[]'::jsonb)
    from investments i where i.investor_id = v_investor and i.repayment = 'blended' and i.status = 'active');
end $$;

create function app.investment_repayment_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i investments;
  v_mode text := p ->> 'repayment';
begin
  perform app.assert_admin(p_by);
  if v_mode not in ('monthly_return', 'blended') then raise exception 'Choose monthly Returns or blended payments' using errcode = '22023'; end if;
  select * into i from investments where id = nullif(p ->> 'id', '')::uuid for update;
  if i.id is null then raise exception 'Investment not found' using errcode = 'P0002'; end if;
  if exists (select 1 from investment_returns r where r.investment_id = i.id) then
    raise exception 'Returns are already recorded on this investment: its repayment cannot change' using errcode = '22023';
  end if;
  update investments set repayment = v_mode, blended_months = case when v_mode = 'blended' then (app.settings()).investor_blended_months end
   where id = i.id returning * into i;
  return to_jsonb(i);
end $$;

-- a blended investment earns no monthly Return: its interest is in the payments
select pg_temp.patch_fn('app.accrue_investment_return(uuid, date)'::regprocedure,
  $o$if i.status <> 'active' then return null; end if;$o$,
  $n$if i.status <> 'active' or i.repayment = 'blended' then return null; end if;$n$);

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5844;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call in ('admin_read', 'investor_read') and p_name = 'investment_schedules') or (p_call = 'admin_do' and p_name = 'investment_repayment_set') then
    perform app.door_begin(p_user, p_aal);
    if p_name = 'investment_repayment_set' then return app.investment_repayment_set(p_user, coalesce(p, '{}'::jsonb)); end if;
    return app.investment_schedules(p_user, case when p_call = 'investor_read' then '{}'::jsonb else coalesce(p, '{}'::jsonb) end);
  end if;
  return app.door_pre5844(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5844(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
end $$;

revoke all on function app.investment_blended_schedule(bigint, integer, integer, date), app.investment_schedules(uuid, jsonb), app.investment_repayment_set(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function app.investment_blended_schedule(bigint, integer, integer, date), app.investment_schedules(uuid, jsonb), app.investment_repayment_set(uuid, jsonb)
  to service_role;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
