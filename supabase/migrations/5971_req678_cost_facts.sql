-- REQ-678 (Dec 5): oil, tire and rim costs, and value against MSRP, on vehicle pages, from our own records only.
--   recorded: company_expenses of the maintenance tracker (maint_oil, maint_tires; a rim or wheel job by its text), by make and model
--   entered:  seo_cost_entries, typed by an Admin with a dated source (a shop's list price, an invoice)
--   value:    our fleet cars' Canadian Black Book trade-in average against the MSRP in vehicle_specs, and the asking prices of cars for sale
-- Nothing is estimated: a page shows a figure only where one of these rows exists.
create table if not exists seo_cost_entries (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('oil', 'tires', 'rims')),
  make         text not null check (length(btrim(make)) between 1 and 60),
  model        text not null check (length(btrim(model)) between 1 and 80),
  year_from    integer check (year_from is null or year_from between 1980 and 2100),
  year_to      integer check (year_to is null or year_to between 1980 and 2100),
  label        text not null check (length(btrim(label)) between 3 and 160),
  amount_cents bigint not null check (amount_cents > 0),
  source_name  text not null check (length(btrim(source_name)) between 2 and 120),
  source_url   text check (source_url is null or source_url ~ '^https://'),
  dated_on     date not null,
  is_active    boolean not null default true,
  updated_by   uuid references users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (year_to is null or year_from is null or year_to >= year_from)
);
comment on table seo_cost_entries is 'Prices an Admin typed for the car pages (5971): what it costs, from which source, on which date. Shown as "source, date".';
create index if not exists seo_cost_entries_model_idx on seo_cost_entries (lower(make), lower(model)) where is_active;
drop trigger if exists seo_cost_entries_updated on seo_cost_entries;
create trigger seo_cost_entries_updated before update on seo_cost_entries for each row execute function app.set_updated_at();
alter table seo_cost_entries enable row level security;
revoke all on seo_cost_entries from public, anon, authenticated;
grant select, insert, update, delete on seo_cost_entries to service_role;
drop policy if exists admin_all on seo_cost_entries;
create policy admin_all on seo_cost_entries for all to authenticated using (app.is_admin()) with check (app.is_admin());
drop trigger if exists audit_seo_cost_entries on seo_cost_entries;
create trigger audit_seo_cost_entries after insert or update or delete on seo_cost_entries for each row execute function app.audit_row();

create or replace function app.seo_cost_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  e seo_cost_entries;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin can edit page costs' using errcode = '42501'; end if;
  if v_id is not null then
    update seo_cost_entries c set
      kind = coalesce(nullif(p ->> 'kind', ''), c.kind), make = coalesce(nullif(btrim(p ->> 'make'), ''), c.make), model = coalesce(nullif(btrim(p ->> 'model'), ''), c.model),
      year_from = case when p ? 'year_from' then nullif(p ->> 'year_from', '')::integer else c.year_from end, year_to = case when p ? 'year_to' then nullif(p ->> 'year_to', '')::integer else c.year_to end,
      label = coalesce(nullif(btrim(p ->> 'label'), ''), c.label), amount_cents = coalesce(round((nullif(p ->> 'amount', '')::numeric) * 100)::bigint, nullif(p ->> 'amount_cents', '')::bigint, c.amount_cents),
      source_name = coalesce(nullif(btrim(p ->> 'source_name'), ''), c.source_name), source_url = case when p ? 'source_url' then nullif(btrim(p ->> 'source_url'), '') else c.source_url end,
      dated_on = coalesce(nullif(p ->> 'dated_on', '')::date, c.dated_on), is_active = coalesce((p ->> 'is_active')::boolean, c.is_active), updated_by = p_by
     where c.id = v_id returning * into e;
    if not found then raise exception 'No such cost entry'; end if;
  else
    insert into seo_cost_entries (kind, make, model, year_from, year_to, label, amount_cents, source_name, source_url, dated_on, is_active, updated_by)
    values (p ->> 'kind', btrim(p ->> 'make'), btrim(p ->> 'model'), nullif(p ->> 'year_from', '')::integer, nullif(p ->> 'year_to', '')::integer, btrim(p ->> 'label'),
            coalesce(round((nullif(p ->> 'amount', '')::numeric) * 100)::bigint, nullif(p ->> 'amount_cents', '')::bigint), btrim(p ->> 'source_name'), nullif(btrim(p ->> 'source_url'), ''),
            nullif(p ->> 'dated_on', '')::date, coalesce((p ->> 'is_active')::boolean, true), p_by)
    returning * into e;
  end if;
  return to_jsonb(e);
end $$;

-- the page's facts: costs (recorded and entered) and value, for one make, model and model year
create or replace function public.vehicle_cost_facts(p_make text, p_model text, p_year integer) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with recorded0 as (
    select case when e.category like 'maint\_%' and e.description ~* '\m(rims?|wheels?)\M' and e.description !~* 'align|balanc' then 'rims'
                when e.category = 'maint_oil' then 'oil' when e.category = 'maint_tires' then 'tires' end kind, e.amount_cents, e.expense_on
      from company_expenses e join vehicles v on v.id = e.vehicle_id
     where e.voided_at is null and not v.is_sample and lower(v.make) = lower(btrim(p_make)) and lower(v.model) = lower(btrim(p_model))),
  recorded as (select * from recorded0 where kind is not null),
  rec as (
    select kind, 'recorded' basis, count(*)::int n, (percentile_cont(0.5) within group (order by amount_cents))::bigint amount_cents, min(amount_cents) low_cents, max(amount_cents) high_cents, max(expense_on) dated_on
      from recorded group by kind),
  ent as (
    select c.kind, 'entered' basis, 1 n, c.amount_cents, null::bigint low_cents, null::bigint high_cents, c.dated_on, c.label, c.source_name, c.source_url
      from seo_cost_entries c
     where c.is_active and lower(c.make) = lower(btrim(p_make)) and lower(c.model) = lower(btrim(p_model))
       and (p_year is null or ((c.year_from is null or p_year >= c.year_from) and (c.year_to is null or p_year <= c.year_to)))),
  fleet as (
    select count(*) filter (where v.black_book_value_cents > 0)::int n_bb, round(avg(v.black_book_value_cents) filter (where v.black_book_value_cents > 0))::bigint bb_cents,
           min(v.asking_price_cents) filter (where v.for_sale and v.asking_price_cents > 0) ask_min, max(v.asking_price_cents) filter (where v.for_sale and v.asking_price_cents > 0) ask_max
      from vehicles v where not v.is_sample and lower(v.make) = lower(btrim(p_make)) and lower(v.model) = lower(btrim(p_model)) and (p_year is null or v.year = p_year)
       and v.status not in ('exited', 'total_loss', 'declined')),
  msrp as (select nullif(s.value, '')::numeric v from vehicle_specs s where lower(s.make) = lower(btrim(p_make)) and lower(s.model) = lower(btrim(p_model)) and s.year = p_year and s.field = 'msrp_cad' and s.value ~ '^[0-9.]+$' limit 1)
  select jsonb_build_object(
    'costs', coalesce((select jsonb_agg(to_jsonb(x) order by x.kind, x.basis) from (
        select kind, basis, n, amount_cents, low_cents, high_cents, dated_on, null::text label, null::text source_name, null::text source_url from rec
        union all select kind, basis, n, amount_cents, low_cents, high_cents, dated_on, label, source_name, source_url from ent) x), '[]'::jsonb),
    'value', (select case when f.n_bb > 0 or f.ask_min is not null then jsonb_build_object('black_book_cents', f.bb_cents, 'n', f.n_bb, 'msrp_cad', (select round(v * 100)::bigint from msrp), 'ask_min_cents', f.ask_min, 'ask_max_cents', f.ask_max) end from fleet f))
$$;
revoke all on function public.vehicle_cost_facts(text, text, integer), app.seo_cost_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.vehicle_cost_facts(text, text, integer), app.seo_cost_save(uuid, jsonb) to service_role;

-- the door: the Admin list and save
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5971;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call = 'admin_do' and p_name = 'seo_cost_save' then
    perform app.door_begin(p_user, p_aal);
    return app.seo_cost_save(p_user, coalesce(p, '{}'::jsonb));
  end if;
  if p_call = 'admin_read' and p_name = 'seo_costs' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Not allowed' using errcode = '42501'; end if;
    return (select coalesce(jsonb_agg(to_jsonb(c) - 'updated_by' order by c.kind, lower(c.make), lower(c.model), c.dated_on desc), '[]'::jsonb) from seo_cost_entries c);
  end if;
  return app.door_pre5971(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5971(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
