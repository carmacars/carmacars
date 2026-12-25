-- 7555 (REQ-1340, REQ-1181): every supplier quote in one place, compared by product.
--   sourcing_items    what we want to buy (requested true), or what a supplier offered without being asked (requested false)
--   suppliers         who sells it, on which platform, and whether they take Alipay or a credit card
--   supplier_quotes   one price of one supplier for one item, in the currency it was quoted in (never converted)
-- An item is anything with a price to compare, so a later use (car parts of a claim, REQ-212) points its items at a claim and
-- keeps these suppliers and quotes. A quote is unverified until an Admin confirms it on the page; the connector never confirms.
-- What is missing is "not asked" or "no answer" (supplier_quotes.asked), never a guess. Best price: the lowest confirmed EXW
-- price of the item in each currency, among the quotes whose MOQ is not above the quantity we want. Admins only.
-- app.door, app.api_call, app.api_action and app.api_target gain their branches in place (no new wrapper).
set local check_function_bodies = off;

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  platform text not null default 'other' check (platform in ('alibaba', 'made_in_china', 'direct', 'other')),
  url text check (char_length(url) <= 1000 and url ~* '^https?://'),
  contact_name text check (char_length(contact_name) <= 160),
  contact_email text check (char_length(contact_email) <= 320),
  contact_phone text check (char_length(contact_phone) <= 60),
  alipay text not null default 'not_asked' check (alipay in ('yes', 'no', 'no_answer', 'not_asked')),
  credit_card text not null default 'not_asked' check (credit_card in ('yes', 'no', 'no_answer', 'not_asked')),
  other_payment text check (char_length(other_payment) <= 300),
  next_action text check (char_length(next_action) <= 300),
  next_action_on date,
  notes text check (char_length(notes) <= 2000),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table suppliers is 'REQ-1340 (7555): who sells what we buy, on which platform, and how they can be paid.';
create unique index suppliers_same_name on suppliers (lower(btrim(name)), platform);

create table sourcing_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 200),
  requested boolean not null default false,
  spec text check (char_length(spec) <= 2000),
  quantity integer check (quantity > 0),
  closed_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table sourcing_items is 'REQ-1340 (7555): an item to compare quotes for. requested: we asked for it; false: a supplier offered it.';
create unique index sourcing_items_same_title on sourcing_items (lower(btrim(title)));

create table supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references sourcing_items(id),
  supplier_id uuid not null references suppliers(id),
  quoted_on date,
  currency text check (currency ~ '^[A-Z]{3}$'),
  unit_price numeric(14, 4) check (unit_price > 0),
  price_terms text check (price_terms in ('exw', 'fob', 'cif', 'ddp', 'other')),
  moq integer check (moq > 0),
  shipping text check (char_length(shipping) <= 500),
  lead_time text check (char_length(lead_time) <= 200),
  samples text check (char_length(samples) <= 500),
  link text check (char_length(link) <= 1000 and link ~* '^https?://'),
  notes text check (char_length(notes) <= 2000),
  asked text[] not null default '{}' check (asked <@ array['unit_price', 'price_terms', 'moq', 'shipping', 'lead_time', 'samples']),
  source text not null default 'manual' check (source in ('manual', 'file', 'text', 'email', 'connector')),
  source_text text check (char_length(source_text) <= 20000),
  document_id uuid references documents(id),
  inbound_email_id uuid references inbound_emails(id) on delete set null,
  verified_at timestamptz,
  verified_by uuid references users(id),
  discarded_at timestamptz,
  discarded_by uuid references users(id),
  discard_reason text check (char_length(discard_reason) <= 300),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((unit_price is null) = (currency is null)),
  check (verified_at is null or unit_price is not null)
);
comment on table supplier_quotes is 'REQ-1340 (7555): one supplier''s price for one item, as quoted. Unverified until verified_at. asked: the missing fields we asked about.';
create index supplier_quotes_item_idx on supplier_quotes (item_id);
create index supplier_quotes_supplier_idx on supplier_quotes (supplier_id);
create index supplier_quotes_document_idx on supplier_quotes (document_id) where document_id is not null;
create index supplier_quotes_email_idx on supplier_quotes (inbound_email_id) where inbound_email_id is not null;
create unique index supplier_quotes_same on supplier_quotes (item_id, supplier_id, currency, unit_price, coalesce(moq, 0), coalesce(price_terms, ''))
  where discarded_at is null and unit_price is not null;
create unique index supplier_quotes_one_waiting on supplier_quotes (item_id, supplier_id) where discarded_at is null and unit_price is null;

do $$
declare t text;
begin
  foreach t in array array['suppliers', 'sourcing_items', 'supplier_quotes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
  end loop;
end $$;

-- ================================================================ helpers
-- a text field of a save: the value given (empty clears it), or the one on file when the key is left out
create function app.sourcing_txt(p jsonb, p_key text, p_now text, p_max integer) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p ? p_key then nullif(left(btrim(coalesce(p ->> p_key, '')), p_max), '') else p_now end
$$;
create function app.sourcing_id(p jsonb, p_key text) returns uuid
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare v text := nullif(btrim(coalesce(p ->> p_key, '')), '');
begin
  if v is null then return null; end if;
  if v !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception '% is not an id', p_key using errcode = '22023'; end if;
  return v::uuid;
end $$;

create function app.supplier_json(s suppliers) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select to_jsonb(s) - array['created_by', 'created_at', 'updated_at']
    || jsonb_build_object('quotes', (select count(*) from supplier_quotes q where q.supplier_id = s.id and q.discarded_at is null))
$$;

-- a quote as every reader shows it: gaps names each missing field as "not asked" or "no answer"
create function app.supplier_quote_json(q supplier_quotes) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', q.id, 'item_id', q.item_id, 'item', i.title, 'supplier_id', s.id, 'supplier', s.name, 'platform', s.platform, 'supplier_url', s.url,
      'alipay', s.alipay, 'credit_card', s.credit_card, 'other_payment', s.other_payment, 'quoted_on', q.quoted_on, 'currency', q.currency, 'unit_price', trim_scale(q.unit_price),
      'price_terms', q.price_terms, 'moq', q.moq, 'shipping', q.shipping, 'lead_time', q.lead_time, 'samples', q.samples, 'link', q.link, 'notes', q.notes, 'asked', to_jsonb(q.asked),
      'gaps', (select coalesce(jsonb_object_agg(g.k, case when g.k = any (q.asked) then 'no answer' else 'not asked' end), '{}'::jsonb)
                 from (values ('unit_price', q.unit_price is null), ('price_terms', q.price_terms is null), ('moq', q.moq is null), ('shipping', q.shipping is null),
                              ('lead_time', q.lead_time is null), ('samples', q.samples is null)) g(k, missing) where g.missing),
      'source', q.source, 'document_id', q.document_id, 'inbound_email_id', q.inbound_email_id, 'verified', q.verified_at is not null, 'verified_at', q.verified_at,
      'verified_by', (select u.full_name from users u where u.id = q.verified_by),
      'best', q.verified_at is not null and q.discarded_at is null and q.price_terms = 'exw' and (q.moq <= i.quantity) is not false and not exists (
        select 1 from supplier_quotes x where x.item_id = q.item_id and x.currency = q.currency and x.price_terms = 'exw' and x.verified_at is not null
           and x.discarded_at is null and x.unit_price < q.unit_price and (x.moq <= i.quantity) is not false))
    from sourcing_items i, suppliers s where i.id = q.item_id and s.id = q.supplier_id
$$;

-- ================================================================ writes
create function app.sourcing_item_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i sourcing_items;
  v_id uuid := app.sourcing_id(p, 'id');
  v_title text := nullif(left(btrim(coalesce(p ->> 'title', '')), 200), '');
begin
  perform app.assert_admin(p_by);
  if v_id is null then p := jsonb_strip_nulls(p); end if;   -- adding a name already listed clears nothing on it
  if v_id is not null then select * into i from sourcing_items where id = v_id for update;
    if i.id is null then raise exception 'That product was not found' using errcode = 'P0002'; end if;
  elsif v_title is not null then select * into i from sourcing_items where lower(btrim(title)) = lower(v_title) for update;
  end if;
  if char_length(coalesce(v_title, i.title, '')) < 2 then raise exception 'title: the name of the product' using errcode = '22023'; end if;
  if nullif(p ->> 'quantity', '')::numeric <= 0 then raise exception 'The quantity is a whole number above zero' using errcode = '22023'; end if;
  if v_id is not null or i.id is null then i.title := coalesce(v_title, i.title); end if;   -- found by its name: the spelling on file stays
  i.requested := coalesce((p ->> 'requested')::boolean, i.requested, false);
  i.spec := app.sourcing_txt(p, 'spec', i.spec, 2000);
  i.quantity := case when p ? 'quantity' then nullif(p ->> 'quantity', '')::integer else i.quantity end;
  i.closed_at := case when p ? 'closed' then case when (p ->> 'closed')::boolean then coalesce(i.closed_at, now()) end else i.closed_at end;
  if i.id is null then
    insert into sourcing_items (title, requested, spec, quantity, closed_at, created_by) values (i.title, i.requested, i.spec, i.quantity, i.closed_at, p_by) returning * into i;
  else
    update sourcing_items set title = i.title, requested = i.requested, spec = i.spec, quantity = i.quantity, closed_at = i.closed_at, updated_at = now() where id = i.id returning * into i;
  end if;
  return to_jsonb(i) - array['created_by', 'updated_at'];
exception when unique_violation then raise exception 'A product with that name is already listed' using errcode = '23505';
end $$;

create function app.supplier_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s suppliers;
  v_id uuid := app.sourcing_id(p, 'id');
  v_name text := nullif(left(btrim(coalesce(p ->> 'name', '')), 160), '');
  v_platform text := nullif(btrim(coalesce(p ->> 'platform', '')), '');
  v_n integer;
begin
  perform app.assert_admin(p_by);
  if v_id is null then p := jsonb_strip_nulls(p); end if;
  if v_id is not null then
    select * into s from suppliers where id = v_id for update;
    if s.id is null then raise exception 'That supplier was not found' using errcode = 'P0002'; end if;
  elsif v_name is not null then
    select count(*) into v_n from suppliers where lower(btrim(name)) = lower(v_name) and platform = coalesce(v_platform, platform);
    if v_n > 1 then raise exception '% is listed on more than one platform: say which platform', v_name using errcode = '22023'; end if;
    select * into s from suppliers where lower(btrim(name)) = lower(v_name) and platform = coalesce(v_platform, platform) for update;
  end if;
  if char_length(coalesce(v_name, s.name, '')) < 2 then raise exception 'name: the supplier''s name' using errcode = '22023'; end if;
  if v_platform is not null and v_platform not in ('alibaba', 'made_in_china', 'direct', 'other') then raise exception 'platform: alibaba, made_in_china, direct or other' using errcode = '22023'; end if;
  if coalesce(p ->> 'alipay', 'yes') not in ('yes', 'no', 'no_answer', 'not_asked') or coalesce(p ->> 'credit_card', 'yes') not in ('yes', 'no', 'no_answer', 'not_asked') then
    raise exception 'alipay and credit_card: yes, no, no_answer or not_asked' using errcode = '22023'; end if;
  s.url := app.sourcing_txt(p, 'url', s.url, 1000);
  if s.url !~* '^https?://' then raise exception 'The supplier''s link starts with https://' using errcode = '22023'; end if;
  if v_id is not null or s.id is null then s.name := coalesce(v_name, s.name); end if;   -- found by its name: the spelling on file stays
  s.platform := coalesce(v_platform, s.platform, 'other');
  s.contact_name := app.sourcing_txt(p, 'contact_name', s.contact_name, 160);
  s.contact_email := lower(app.sourcing_txt(p, 'contact_email', s.contact_email, 320));
  s.contact_phone := app.sourcing_txt(p, 'contact_phone', s.contact_phone, 60);
  s.alipay := coalesce(p ->> 'alipay', s.alipay, 'not_asked');
  s.credit_card := coalesce(p ->> 'credit_card', s.credit_card, 'not_asked');
  s.other_payment := app.sourcing_txt(p, 'other_payment', s.other_payment, 300);
  s.next_action := app.sourcing_txt(p, 'next_action', s.next_action, 300);
  s.next_action_on := case when p ? 'next_action_on' then nullif(p ->> 'next_action_on', '')::date else s.next_action_on end;
  s.notes := app.sourcing_txt(p, 'notes', s.notes, 2000);
  if s.id is null then
    insert into suppliers (name, platform, url, contact_name, contact_email, contact_phone, alipay, credit_card, other_payment, next_action, next_action_on, notes, created_by)
    values (s.name, s.platform, s.url, s.contact_name, s.contact_email, s.contact_phone, s.alipay, s.credit_card, s.other_payment, s.next_action, s.next_action_on, s.notes, p_by) returning * into s;
  else
    update suppliers set name = s.name, platform = s.platform, url = s.url, contact_name = s.contact_name, contact_email = s.contact_email, contact_phone = s.contact_phone,
           alipay = s.alipay, credit_card = s.credit_card, other_payment = s.other_payment, next_action = s.next_action, next_action_on = s.next_action_on, notes = s.notes, updated_at = now()
     where id = s.id returning * into s;
  end if;
  return app.supplier_json(s);
exception when unique_violation then raise exception 'That supplier is already listed on that platform' using errcode = '23505';
end $$;

-- A quote added or changed. The item is item_id, or item (its name; a new name becomes an item nobody asked for, unless
-- requested is true). The supplier is supplier_id, or supplier (its name) with platform. A changed price, currency, terms or
-- MOQ takes the confirmation away. A price from a supplier we were waiting on fills the row that waits.
create function app.supplier_quote_save(p_by uuid, p jsonb, p_source text default 'manual') returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q supplier_quotes;
  o supplier_quotes;
  v_id uuid := app.sourcing_id(p, 'id');
  v_item uuid := app.sourcing_id(p, 'item_id');
  v_sup uuid := app.sourcing_id(p, 'supplier_id');
  v_new_item boolean := false;
  v_new_sup boolean := false;
  v_pay jsonb;
  v_doc uuid;
begin
  perform app.assert_admin(p_by);
  if p_source not in ('manual', 'file', 'text', 'email', 'connector') then raise exception 'Unknown source' using errcode = '22023'; end if;
  if v_id is not null then
    select * into q from supplier_quotes where id = v_id for update;
    if q.id is null then raise exception 'That quote was not found' using errcode = 'P0002'; end if;
    if q.discarded_at is not null then raise exception 'That quote was set aside' using errcode = '23514'; end if;
  end if;
  if v_item is null and nullif(btrim(coalesce(p ->> 'item', '')), '') is not null then
    select id into v_item from sourcing_items where lower(btrim(title)) = lower(left(btrim(p ->> 'item'), 200));
    if v_item is null then
      v_item := (app.sourcing_item_save(p_by, jsonb_build_object('title', p ->> 'item', 'requested', coalesce((p ->> 'requested')::boolean, false))) ->> 'id')::uuid;
      v_new_item := true;
    end if;
  end if;
  v_item := coalesce(v_item, q.item_id);
  if v_item is null then raise exception 'Choose the product the quote is for' using errcode = '22023'; end if;
  if not exists (select 1 from sourcing_items where id = v_item) then raise exception 'That product was not found' using errcode = 'P0002'; end if;
  -- how the supplier can be paid is often in the quote itself: kept on the supplier
  v_pay := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p) e(k, v) where k in ('alipay', 'credit_card', 'other_payment'));
  if v_sup is null and nullif(btrim(coalesce(p ->> 'supplier', '')), '') is not null then
    v_new_sup := not exists (select 1 from suppliers where lower(btrim(name)) = lower(left(btrim(p ->> 'supplier'), 160)) and platform = coalesce(nullif(p ->> 'platform', ''), platform));
    -- a form opened for a new supplier says "not asked": that never wipes the answer of a supplier already listed
    v_pay := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(v_pay) e(k, v) where v <> '"not_asked"'::jsonb);
    v_sup := (app.supplier_save(p_by, v_pay || jsonb_build_object('name', p ->> 'supplier', 'platform', p ->> 'platform')) ->> 'id')::uuid;
  else
    v_sup := coalesce(v_sup, q.supplier_id);
    if v_sup is null then raise exception 'Choose the supplier' using errcode = '22023'; end if;
    if not exists (select 1 from suppliers where id = v_sup) then raise exception 'That supplier was not found' using errcode = 'P0002'; end if;
    if v_pay <> '{}'::jsonb then perform app.supplier_save(p_by, v_pay || jsonb_build_object('id', v_sup)); end if;
  end if;
  -- the row that waits for this supplier's price
  if q.id is null then select * into q from supplier_quotes where item_id = v_item and supplier_id = v_sup and discarded_at is null and unit_price is null for update; end if;
  o := q;
  q.item_id := v_item; q.supplier_id := v_sup;
  begin
    if p ? 'quoted_on' then q.quoted_on := nullif(p ->> 'quoted_on', '')::date; end if;
    if p ? 'unit_price' then q.unit_price := nullif(p ->> 'unit_price', '')::numeric; end if;
    if p ? 'moq' then q.moq := nullif(p ->> 'moq', '')::integer; end if;
  exception when others then raise exception 'quoted_on is a date, unit_price a number and moq a whole number' using errcode = '22023';
  end;
  q.currency := upper(app.sourcing_txt(p, 'currency', q.currency, 3));
  q.price_terms := lower(app.sourcing_txt(p, 'price_terms', q.price_terms, 10));
  q.shipping := app.sourcing_txt(p, 'shipping', q.shipping, 500);
  q.lead_time := app.sourcing_txt(p, 'lead_time', q.lead_time, 200);
  q.samples := app.sourcing_txt(p, 'samples', q.samples, 500);
  q.link := app.sourcing_txt(p, 'link', q.link, 1000);
  q.notes := app.sourcing_txt(p, 'notes', q.notes, 2000);
  q.source_text := app.sourcing_txt(p, 'source_text', q.source_text, 20000);
  if jsonb_typeof(p -> 'asked') = 'array' then q.asked := array(select distinct x from jsonb_array_elements_text(p -> 'asked') x order by x); end if;
  q.asked := coalesce(q.asked, '{}');
  if p ? 'inbound_email_id' then q.inbound_email_id := app.sourcing_id(p, 'inbound_email_id'); end if;
  if q.inbound_email_id is not null and not exists (select 1 from inbound_emails where id = q.inbound_email_id) then raise exception 'That email was not found' using errcode = 'P0002'; end if;
  if q.unit_price is null then
    q.currency := null;
    if not 'unit_price' = any (q.asked) then raise exception 'Give the unit price, or say that it was asked and not answered' using errcode = '22023'; end if;
  else
    if q.unit_price <= 0 then raise exception 'The unit price is above zero' using errcode = '22023'; end if;
    if coalesce(q.currency, '') !~ '^[A-Z]{3}$' then raise exception 'Choose the currency the supplier quoted in' using errcode = '22023'; end if;
  end if;
  if q.price_terms not in ('exw', 'fob', 'cif', 'ddp', 'other') then raise exception 'price_terms: exw, fob, cif, ddp or other' using errcode = '22023'; end if;
  if not q.asked <@ array['unit_price', 'price_terms', 'moq', 'shipping', 'lead_time', 'samples'] then raise exception 'asked: unit_price, price_terms, moq, shipping, lead_time or samples' using errcode = '22023'; end if;
  if q.moq <= 0 then raise exception 'The MOQ is above zero' using errcode = '22023'; end if;
  if q.link !~* '^https?://' then raise exception 'The link starts with https://' using errcode = '22023'; end if;
  if q.quoted_on > app.today() then raise exception 'The quote date is in the future' using errcode = '22023'; end if;
  if nullif(p #>> '{file,path}', '') is not null then
    if p #>> '{file,path}' !~ ('^quotes/[0-9]{4}/' || p_by || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') or coalesce(p #>> '{file,mime}', '') not in ('image/jpeg', 'image/png', 'application/pdf')
       or exists (select 1 from documents d where d.storage_path = p #>> '{file,path}') then raise exception 'Unknown quote file' using errcode = '22023'; end if;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by)
    values ('other', left('Supplier quote ' || (select name from suppliers where id = v_sup), 200), 'documents', p #>> '{file,path}', p #>> '{file,mime}', p #>> '{file,sha256}', 'records_7y', p_by) returning id into v_doc;
    q.document_id := v_doc;
  end if;
  if q.id is null then
    insert into supplier_quotes (item_id, supplier_id, quoted_on, currency, unit_price, price_terms, moq, shipping, lead_time, samples, link, notes, asked, source, source_text, document_id, inbound_email_id, created_by)
    values (q.item_id, q.supplier_id, q.quoted_on, q.currency, q.unit_price, q.price_terms, q.moq, q.shipping, q.lead_time, q.samples, q.link, q.notes, q.asked, p_source, q.source_text, q.document_id, q.inbound_email_id, p_by)
    returning * into q;
  else
    if (o.unit_price, o.currency, o.price_terms, o.moq, o.item_id, o.supplier_id) is distinct from (q.unit_price, q.currency, q.price_terms, q.moq, q.item_id, q.supplier_id) then
      q.verified_at := null; q.verified_by := null;
    end if;
    -- where a price came from: the call that brought it
    if o.unit_price is null and q.unit_price is not null then q.source := p_source; end if;
    update supplier_quotes set item_id = q.item_id, supplier_id = q.supplier_id, quoted_on = q.quoted_on, currency = q.currency, unit_price = q.unit_price, price_terms = q.price_terms, moq = q.moq,
           shipping = q.shipping, lead_time = q.lead_time, samples = q.samples, link = q.link, notes = q.notes, asked = q.asked, source = q.source, source_text = q.source_text, document_id = q.document_id,
           inbound_email_id = q.inbound_email_id, verified_at = q.verified_at, verified_by = q.verified_by, updated_at = now()
     where id = q.id returning * into q;
  end if;
  return app.supplier_quote_json(q) || jsonb_build_object('new_item', v_new_item, 'new_supplier', v_new_sup);
exception when unique_violation then raise exception 'That quote is already recorded for this product and supplier' using errcode = '23505';
end $$;

create function app.supplier_quote_confirm(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q supplier_quotes;
begin
  perform app.assert_admin(p_by);
  select * into q from supplier_quotes where id = app.sourcing_id(p, 'id') and discarded_at is null for update;
  if q.id is null then raise exception 'That quote was not found' using errcode = 'P0002'; end if;
  if q.unit_price is null then raise exception 'There is no price to confirm' using errcode = '23514'; end if;
  -- the price the person saw: a quote changed meanwhile is looked at again
  if ((p ->> 'unit_price')::numeric, p ->> 'currency', p ->> 'price_terms') is distinct from (q.unit_price, q.currency, q.price_terms) then raise exception 'The price changed: look at it again' using errcode = '40001'; end if;
  update supplier_quotes set verified_at = coalesce(verified_at, now()), verified_by = coalesce(verified_by, p_by), updated_at = now() where id = q.id returning * into q;
  return app.supplier_quote_json(q);
end $$;

create function app.supplier_quote_discard(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid; v_why text := nullif(left(btrim(coalesce(p ->> 'reason', '')), 300), '');
begin
  perform app.assert_admin(p_by);
  if v_why is null then raise exception 'Say why it is set aside' using errcode = '22023'; end if;
  update supplier_quotes set discarded_at = now(), discarded_by = p_by, discard_reason = v_why, updated_at = now()
   where id = app.sourcing_id(p, 'id') and discarded_at is null returning id into v_id;
  if v_id is null then raise exception 'That quote was not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_id, 'discarded', true);
end $$;

-- ================================================================ reads
-- every item with its quotes side by side, the ones we asked for that have no price first; needs_quote: a gap to chase
create function app.supplier_quotes_board(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(x.j order by x.needs desc, x.closed, lower(x.title)) from (
      select i.title, i.closed_at is not null closed, n.needs,
             jsonb_build_object('id', i.id, 'title', i.title, 'requested', i.requested, 'spec', i.spec, 'quantity', i.quantity, 'closed', i.closed_at is not null, 'needs_quote', n.needs,
               'quotes', coalesce((select jsonb_agg(app.supplier_quote_json(q) order by q.unit_price is null, q.price_terms is distinct from 'exw', q.currency, q.unit_price, q.created_at)
                                     from supplier_quotes q where q.item_id = i.id and q.discarded_at is null), '[]'::jsonb)) j
        from sourcing_items i cross join lateral (select i.requested and i.closed_at is null and not exists (
               select 1 from supplier_quotes q where q.item_id = i.id and q.discarded_at is null and q.unit_price is not null) needs) n) x), '[]'::jsonb),
    'suppliers', coalesce((select jsonb_agg(app.supplier_json(s) order by lower(s.name)) from suppliers s), '[]'::jsonb));
end $$;

-- the emails on file (inbound_emails, REQ-999) that read like a supplier's quote and belong to no customer; with id, one with its text
create function app.supplier_quote_emails(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := app.sourcing_id(p, 'id');
begin
  perform app.assert_admin(p_by);
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'from', coalesce(e.from_name, e.from_address), 'from_address', e.from_address, 'subject', e.subject, 'received_at', e.received_at,
             'supplier_id', (select s.id from suppliers s where s.contact_email = lower(e.from_address) order by s.created_at limit 1),
             'quotes', (select count(*) from supplier_quotes q where q.inbound_email_id = e.id and q.discarded_at is null))
             || case when v_id is not null then jsonb_build_object('body', e.body) else '{}'::jsonb end order by e.received_at desc)
    from (select * from inbound_emails m
           where m.renter_id is null and m.owner_id is null and m.booking_id is null and m.insurer_id is null
             and (v_id is null and m.received_at > now() - interval '90 days' or m.id = v_id)
             and (m.id = v_id or concat_ws(' ', m.subject, m.body) ~* '\m(quotation|moq|exw|ex-works|fob|unit price|proforma|lead time|alibaba|made-in-china)\M'
                  or exists (select 1 from suppliers s where s.contact_email = lower(m.from_address)))
           order by m.received_at desc limit 30) e), '[]'::jsonb);
end $$;

-- ================================================================ the door and the connector, each branch added in place
create function pg_temp.body_add(p_fn regprocedure, p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn); n integer := position(E'\nbegin\n' in d);
begin
  if n = 0 then raise exception '% has no begin line: add the branch by hand', p_fn; end if;
  execute overlay(d placing E'\nbegin\n' || p_branch from n for 7);
end $f$;

select pg_temp.body_add('app.door(uuid, text, text, text, jsonb)', $b$  if (p_call = 'admin_read' and p_name in ('supplier_quotes', 'supplier_quote_emails'))
     or (p_call = 'admin_do' and p_name in ('sourcing_item_save', 'supplier_save', 'supplier_quote_save', 'supplier_quote_take', 'supplier_quote_confirm', 'supplier_quote_discard')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'supplier_quotes' then app.supplier_quotes_board(p_user, coalesce(p, '{}'::jsonb))
      when 'supplier_quote_emails' then app.supplier_quote_emails(p_user, coalesce(p, '{}'::jsonb))
      when 'sourcing_item_save' then app.sourcing_item_save(p_user, coalesce(p, '{}'::jsonb))
      when 'supplier_save' then app.supplier_save(p_user, coalesce(p, '{}'::jsonb))
      when 'supplier_quote_save' then app.supplier_quote_save(p_user, coalesce(p, '{}'::jsonb) - '_source', coalesce(p ->> '_source', 'manual'))
      when 'supplier_quote_take' then app.supplier_quote_save(p_user, coalesce(p, '{}'::jsonb) - 'file', 'connector')
      when 'supplier_quote_confirm' then app.supplier_quote_confirm(p_user, coalesce(p, '{}'::jsonb))
      else app.supplier_quote_discard(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
$b$);

do $do$
declare d text := pg_get_functiondef('app.api_action(text)'::regprocedure); n integer := position(E'select case p_tool\n' in d);
begin
  if n = 0 then raise exception 'app.api_action has no case line: add the tools by hand'; end if;
  execute overlay(d placing E'select case p_tool\n'
    || E'    when ''save_sourcing_item'' then ''{"call":"admin_do","name":"sourcing_item_save","target":"sourcing_item"}''::jsonb\n'
    || E'    when ''save_supplier'' then ''{"call":"admin_do","name":"supplier_save","target":"supplier"}''::jsonb\n'
    || E'    when ''save_supplier_quote'' then ''{"call":"admin_do","name":"supplier_quote_take","target":"supplier_quote"}''::jsonb\n' from n for 19);
end $do$;

select pg_temp.body_add('app.api_target(text, jsonb)', $b$  if p_target in ('sourcing_item', 'supplier', 'supplier_quote') then
    return case p_target
      when 'sourcing_item' then (select to_jsonb(i) - array['created_by', 'created_at', 'updated_at'] from sourcing_items i
        where i.id::text = p ->> 'id' or (nullif(p ->> 'id', '') is null and lower(btrim(i.title)) = lower(btrim(p ->> 'title'))))
      when 'supplier' then (select app.supplier_json(s) from suppliers s
        where s.id::text = p ->> 'id' or (nullif(p ->> 'id', '') is null and lower(btrim(s.name)) = lower(btrim(p ->> 'name')) and s.platform = coalesce(nullif(p ->> 'platform', ''), s.platform)) limit 1)
      else (select app.supplier_quote_json(q) from supplier_quotes q where q.id::text = p ->> 'id') end;
  end if;
$b$);

create function app.supplier_quotes_api(p_hash text, p_tool text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  k api_keys;
  v_result jsonb;
begin
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := case p_tool when 'list_supplier_quotes' then app.supplier_quotes_board(k.user_id, a)
                            else jsonb_build_object('emails', app.supplier_quote_emails(k.user_id, a)) end;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', sqlerrm);
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.body_add('app.api_call(text, text, jsonb, text)', $b$  if p_tool in ('list_supplier_quotes', 'list_supplier_quote_emails') then return app.supplier_quotes_api(p_hash, p_tool, p_args, p_client); end if;
$b$);

-- ================================================================ privileges: the server only
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'app'::regnamespace and proname in ('sourcing_txt', 'sourcing_id', 'supplier_json', 'supplier_quote_json', 'sourcing_item_save',
      'supplier_save', 'supplier_quote_save', 'supplier_quote_confirm', 'supplier_quote_discard', 'supplier_quotes_board', 'supplier_quote_emails', 'supplier_quotes_api') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
