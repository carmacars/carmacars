-- REQ-678 (Dec 5): what we paid for each car (vehicles.purchase_price_cents, purchased_on), so a page can show value against
-- purchase price. Entered by an Admin on the car's page (door action vehicle_purchase_set); vehicle_cost_facts (5971) reads it.
alter table vehicles add column if not exists purchase_price_cents bigint check (purchase_price_cents is null or purchase_price_cents > 0);
alter table vehicles add column if not exists purchased_on date;
comment on column vehicles.purchase_price_cents is 'What CarmaCars paid for the car, before HST (5972). Shown on car pages only as an average with the Black Book value, never per car.';

create or replace function app.vehicle_purchase_set(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := (p ->> 'vehicle_id')::uuid;
  v_price bigint := nullif(p ->> 'purchase_price_cents', '')::bigint;
begin
  perform app.assert_admin(p_user);
  if v_price is not null and v_price <= 0 then raise exception 'The purchase price must be more than zero' using errcode = '22023'; end if;
  update vehicles set purchase_price_cents = v_price, purchased_on = case when v_price is null then null else nullif(p ->> 'purchased_on', '')::date end where id = v_id;
  if not found then raise exception 'Car not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.vehicle_purchase_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.vehicle_purchase_set(uuid, jsonb) to service_role;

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
           count(*) filter (where v.purchase_price_cents > 0)::int n_buy, round(avg(v.purchase_price_cents) filter (where v.purchase_price_cents > 0))::bigint buy_cents,
           round(avg(v.black_book_value_cents) filter (where v.purchase_price_cents > 0 and v.black_book_value_cents > 0))::bigint bb_of_bought,
           min(v.asking_price_cents) filter (where v.for_sale and v.asking_price_cents > 0) ask_min, max(v.asking_price_cents) filter (where v.for_sale and v.asking_price_cents > 0) ask_max
      from vehicles v where not v.is_sample and lower(v.make) = lower(btrim(p_make)) and lower(v.model) = lower(btrim(p_model)) and (p_year is null or v.year = p_year)
       and v.status not in ('exited', 'total_loss', 'declined')),
  msrp as (select nullif(s.value, '')::numeric v from vehicle_specs s where lower(s.make) = lower(btrim(p_make)) and lower(s.model) = lower(btrim(p_model)) and s.year = p_year and s.field = 'msrp_cad' and s.value ~ '^[0-9.]+$' limit 1)
  select jsonb_build_object(
    'costs', coalesce((select jsonb_agg(to_jsonb(x) order by x.kind, x.basis) from (
        select kind, basis, n, amount_cents, low_cents, high_cents, dated_on, null::text label, null::text source_name, null::text source_url from rec
        union all select kind, basis, n, amount_cents, low_cents, high_cents, dated_on, label, source_name, source_url from ent) x), '[]'::jsonb),
    'value', (select case when f.n_bb > 0 or f.ask_min is not null or f.n_buy > 0 then jsonb_build_object('black_book_cents', f.bb_cents, 'purchase_cents', f.buy_cents, 'n_purchase', f.n_buy, 'black_book_of_bought_cents', f.bb_of_bought, 'n', f.n_bb, 'msrp_cad', (select round(v * 100)::bigint from msrp), 'ask_min_cents', f.ask_min, 'ask_max_cents', f.ask_max) end from fleet f))
$$;
revoke all on function public.vehicle_cost_facts(text, text, integer) from public, anon, authenticated;
grant execute on function public.vehicle_cost_facts(text, text, integer) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5972;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call = 'admin_do' and p_name = 'vehicle_purchase_set' then
    perform app.door_begin(p_user, p_aal);
    return app.vehicle_purchase_set(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre5972(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5972(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
