-- REQ-212: a part sourcing tool on every claim (Abbas early Nov: "I want to build a part sourcing tool every time my car is in
-- a claim"; Dec 24: "Please make sure every single thing I've ever brainstormed ... gets built right now").
-- Every claim, a company claim (6461) or an insurance claim (0008), has a parts list: each part needed, the quotes found for
-- it and the quote chosen. Admin, Finance and Fleet work it (app.company_claim_may); only an Admin marks a part ordered, and
-- nothing here pays or orders anything. The two claims of one accident (company_claims.insurer_claim_id) share one list.
create table claim_parts (
  id               uuid primary key default gen_random_uuid(),
  vehicle_id       uuid not null references vehicles (id),
  company_claim_id uuid references company_claims (id) on delete cascade,
  insurer_claim_id uuid references claims (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  part_number      text check (char_length(part_number) <= 60),
  quantity         integer not null default 1 check (quantity between 1 and 50),
  note             text check (char_length(note) <= 500),
  status           text not null default 'to_find' check (status in ('to_find', 'chosen', 'ordered', 'received', 'not_needed')),
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (num_nonnulls(company_claim_id, insurer_claim_id) = 1)
);
create index claim_parts_vehicle_idx on claim_parts (vehicle_id);
create index claim_parts_company_claim_idx on claim_parts (company_claim_id) where company_claim_id is not null;
create index claim_parts_insurer_claim_idx on claim_parts (insurer_claim_id) where insurer_claim_id is not null;
create index claim_parts_created_by_idx on claim_parts (created_by);
comment on table claim_parts is 'REQ-212 (7542): the parts a car in a claim needs. Written only by app.claim_part_do.';

create table claim_part_quotes (
  id             uuid primary key default gen_random_uuid(),
  part_id        uuid not null references claim_parts (id) on delete cascade,
  supplier       text not null check (char_length(btrim(supplier)) between 2 and 160),
  condition      text not null check (condition in ('new_original', 'new_aftermarket', 'used', 'rebuilt')),
  price_cents    bigint not null check (price_cents > 0),
  shipping_cents bigint not null default 0 check (shipping_cents >= 0),
  days           integer check (days between 0 and 365),
  url            text check (url ~* '^https?://' and char_length(url) <= 1000),
  note           text check (char_length(note) <= 500),
  chosen         boolean not null default false,
  created_by     uuid references users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index claim_part_quotes_part_idx on claim_part_quotes (part_id);
create index claim_part_quotes_created_by_idx on claim_part_quotes (created_by);
create unique index claim_part_quotes_one_chosen on claim_part_quotes (part_id) where chosen;
comment on table claim_part_quotes is 'REQ-212 (7542): the prices found for a part, in Canadian dollars: price_cents is for one, shipping_cents for the whole quantity.';

do $$
declare t text;
begin
  foreach t in array array['claim_parts', 'claim_part_quotes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;

-- the parts of one claim, whichever of its two records was opened
create function app.claim_parts_of(p_company uuid, p_insurer uuid) returns setof claim_parts
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.* from claim_parts x
   where x.company_claim_id = p_company or x.insurer_claim_id = p_insurer
      or x.company_claim_id in (select c.id from company_claims c where c.insurer_claim_id = p_insurer)
$$;

-- p {claim: a CLM- or CL- number or id}: the car, its parts and their quotes, cheapest first.
-- No claim: every open claim with how many parts are listed, still to find and what the chosen quotes come to.
create function app.claim_parts_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := nullif(btrim(coalesce(p ->> 'claim', '')), '');
  c company_claims;
  i claims;
begin
  if not app.company_claim_may(p_by) then raise exception 'An Admin, Finance or Fleet sees claims' using errcode = '42501'; end if;
  if v_key is null then
    return jsonb_build_object('rows', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.to_find desc, q.on_date desc) from (
        select o.claim, o.kind, o.on_date, app.vehicle_name(o.vehicle_id) as vehicle_name,
               (select count(*) from app.claim_parts_of(o.cid, o.iid) x where x.status <> 'not_needed') as parts,
               (select count(*) from app.claim_parts_of(o.cid, o.iid) x where x.status = 'to_find') as to_find,
               (select coalesce(sum(y.price_cents * x.quantity + y.shipping_cents), 0) from app.claim_parts_of(o.cid, o.iid) x
                  join claim_part_quotes y on y.part_id = x.id and y.chosen where x.status <> 'not_needed') as chosen_cents
          from (select k.claim_number as claim, 'company' as kind, k.occurred_on as on_date, k.vehicle_id, k.id as cid, k.insurer_claim_id as iid
                  from company_claims k where k.status not in ('closed', 'written_off')
                union all
                select n.claim_number, 'insurer', (n.created_at at time zone 'America/Toronto')::date, n.vehicle_id, null, n.id
                  from claims n where n.status in ('opened', 'submitted', 'accepted', 'denied', 'in_repair', 'repaired', 'settling')
                   and not exists (select 1 from company_claims k where k.insurer_claim_id = n.id and k.status not in ('closed', 'written_off'))) o) q), '[]'::jsonb));
  end if;
  select * into c from company_claims where id::text = v_key or claim_number = upper(v_key);
  if c.id is null then
    select * into i from claims where id::text = v_key or claim_number = upper(v_key);
    if i.id is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
  end if;
  return (select jsonb_build_object(
      'claim', coalesce(c.claim_number, i.claim_number),
      'car', jsonb_build_object('year', v.year, 'make', v.make, 'model', v.model, 'trim', v.trim, 'vin', v.vin),
      'may_order', app.user_is_admin(p_by),
      'parts', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('quotes', coalesce((
            select jsonb_agg(to_jsonb(y) || jsonb_build_object('total_cents', y.price_cents * x.quantity + y.shipping_cents)
                             order by y.price_cents * x.quantity + y.shipping_cents, y.created_at) from claim_part_quotes y where y.part_id = x.id), '[]'::jsonb))
          order by x.created_at, x.name) from app.claim_parts_of(c.id, coalesce(i.id, c.insurer_claim_id)) x), '[]'::jsonb))
    from vehicles v where v.id = coalesce(c.vehicle_id, i.vehicle_id));
end $$;

-- p {op, ...}: add {claim, names (one part a line)} | edit {part, ...} |
-- quote {part, supplier, condition, price_cents, shipping_cents, days, url, note} | choose {quote} | drop_quote {quote} |
-- status {part, status}
create function app.claim_part_do(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_op text := coalesce(p ->> 'op', '');
  v_key text := upper(btrim(coalesce(p ->> 'claim', '')));
  v_status text := coalesce(p ->> 'status', '');
  c company_claims;
  i claims;
  x claim_parts;
  y claim_part_quotes;
  v_name text;
  n integer := 0;
begin
  if not app.company_claim_may(p_by) then raise exception 'An Admin, Finance or Fleet handles claims' using errcode = '42501'; end if;
  if v_op = 'add' then
    select * into c from company_claims where claim_number = v_key;
    if c.id is null then
      select * into i from claims where claim_number = v_key;
      if i.id is null then raise exception 'Claim not found' using errcode = 'P0002'; end if;
    end if;
    for v_name in select distinct on (lower(btrim(l))) btrim(l) from unnest(string_to_array(replace(coalesce(p ->> 'names', ''), chr(13), ''), chr(10))) l where btrim(l) <> '' loop
      if char_length(v_name) not between 2 and 120 then raise exception 'Name each part in 2 to 120 letters' using errcode = '22023'; end if;
      n := n + 1;
      if n > 40 then raise exception 'Add up to 40 parts at a time' using errcode = '22023'; end if;
      insert into claim_parts (vehicle_id, company_claim_id, insurer_claim_id, name, created_by)
      values (coalesce(c.vehicle_id, i.vehicle_id), c.id, i.id, v_name, p_by);
    end loop;
    if n = 0 then raise exception 'Name the part' using errcode = '22023'; end if;
    return jsonb_build_object('added', n);
  end if;

  if v_op in ('choose', 'drop_quote') then
    select * into y from claim_part_quotes where id::text = p ->> 'quote';
    if y.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  end if;
  select * into x from claim_parts where id = y.part_id or (y.id is null and id::text = p ->> 'part') for update;
  if x.id is null then raise exception 'Part not found' using errcode = 'P0002'; end if;
  -- read again under the lock: someone else may have chosen or removed it meanwhile
  if v_op in ('choose', 'drop_quote') then
    select * into y from claim_part_quotes where id = y.id;
    if y.id is null then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  end if;
  -- what was agreed with a supplier stays as it was; only the status moves
  if v_op in ('edit', 'quote', 'choose', 'drop_quote') and x.status in ('ordered', 'received') then raise exception 'This part is already ordered' using errcode = '23514'; end if;

  if v_op = 'edit' then
    if char_length(btrim(coalesce(p ->> 'name', ''))) not between 2 and 120 then raise exception 'Name the part' using errcode = '22023'; end if;
    if coalesce((p ->> 'quantity')::numeric, 1) not between 1 and 50 or coalesce((p ->> 'quantity')::numeric, 1) % 1 <> 0 then raise exception 'A quantity from 1 to 50' using errcode = '22023'; end if;
    update claim_parts set name = btrim(p ->> 'name'), part_number = nullif(left(btrim(coalesce(p ->> 'part_number', '')), 60), ''),
           quantity = coalesce((p ->> 'quantity')::numeric, 1)::integer, note = nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''), updated_at = now() where id = x.id;
  elsif v_op = 'quote' then
    if char_length(btrim(coalesce(p ->> 'supplier', ''))) not between 2 and 160 then raise exception 'Name the supplier' using errcode = '22023'; end if;
    if coalesce(p ->> 'condition', '') not in ('new_original', 'new_aftermarket', 'used', 'rebuilt') then raise exception 'Choose new, used or rebuilt' using errcode = '22023'; end if;
    if coalesce((p ->> 'price_cents')::bigint, 0) <= 0 then raise exception 'Enter the price' using errcode = '22023'; end if;
    if coalesce((p ->> 'shipping_cents')::bigint, 0) < 0 then raise exception 'Shipping cannot be below zero' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(p ->> 'url', '')), '') is not null and btrim(p ->> 'url') !~* '^https?://' then raise exception 'The link starts with https://' using errcode = '22023'; end if;
    insert into claim_part_quotes (part_id, supplier, condition, price_cents, shipping_cents, days, url, note, created_by)
    values (x.id, btrim(p ->> 'supplier'), p ->> 'condition', (p ->> 'price_cents')::bigint, coalesce((p ->> 'shipping_cents')::bigint, 0), (p ->> 'days')::integer,
            nullif(btrim(coalesce(p ->> 'url', '')), ''), nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''), p_by);
  elsif v_op in ('choose', 'drop_quote') then
    if v_op = 'choose' then
      update claim_part_quotes set chosen = false where part_id = x.id and chosen;
      update claim_part_quotes set chosen = true where id = y.id;
      update claim_parts set status = 'chosen', updated_at = now() where id = x.id;
    else
      delete from claim_part_quotes where id = y.id;
      if y.chosen then update claim_parts set status = 'to_find', updated_at = now() where id = x.id; end if;
    end if;
  elsif v_op = 'status' then
    if v_status not in ('to_find', 'ordered', 'received', 'not_needed') then raise exception 'Choose the status' using errcode = '22023'; end if;
    if v_status = 'ordered' and not app.user_is_admin(p_by) then raise exception 'An Admin approves an order' using errcode = '42501'; end if;
    if v_status = 'ordered' and x.status <> 'chosen' then raise exception 'Choose a quote first' using errcode = '23514'; end if;
    if v_status = 'received' and x.status <> 'ordered' then raise exception 'Mark the part ordered first' using errcode = '23514'; end if;
    if x.status in ('ordered', 'received') and v_status in ('to_find', 'not_needed') and not app.user_is_admin(p_by) then raise exception 'An Admin takes back an order' using errcode = '42501'; end if;
    -- looked for again: no quote is chosen any more
    if v_status = 'to_find' then update claim_part_quotes set chosen = false where part_id = x.id and chosen; end if;
    update claim_parts set status = v_status, updated_at = now() where id = x.id;
  else
    raise exception 'Unknown step' using errcode = '22023';
  end if;
  return jsonb_build_object('part', x.id);
end $$;

-- ================================================================ the door
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre7542;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'ops_read' and p_name = 'claim_parts') or (p_call = 'ops_do' and p_name = 'claim_part') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'claim_parts' then app.claim_parts_read(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.claim_part_do(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre7542(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre7542(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre7542(uuid, text, text, text, jsonb), app.claim_parts_of(uuid, uuid), app.claim_parts_read(uuid, jsonb), app.claim_part_do(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre7542(uuid, text, text, text, jsonb), app.claim_parts_of(uuid, uuid), app.claim_parts_read(uuid, jsonb), app.claim_part_do(uuid, jsonb) to service_role;
