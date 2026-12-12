-- 6433 (REQ-989, Mahad doc 2 edit 31, Dec 11 2026): partner portals for partner rental companies (01 Motors, Blind Spot Car
-- Rental and others). SCHEMA_MARKER stays 6480 (a higher migration is already on the train).
--
-- What already existed and stays the one implementation: a partner is an owners row of kind partner with a partners record
-- (0046); its portal is the owner portal with that kind (Cars, Bookings, Money, Documents, the partner agreement); its rates
-- (0093, 0361); its rental agreement uploaded by Admin, filled and e-signed by the renter with the rental agreement (5280).
-- This migration adds what edit 31 asks for and did not exist:
--   1. invite links       partner_invites: an Admin makes a one-use link (it expires); the company registers in a minute
--                         (its name, contact, email, phone) and gets its portal sign-in. The link may name a partner on file or
--                         make a new one. Only the SHA-256 of the token is kept.
--   2. minimal listing    a partner adds a car from the portal (plate or VIN, year, make, model, colour, daily price) or a
--                         spreadsheet of cars: the car waits in review (status onboarding, off the site and off Sales) with an
--                         Admin To do; photos go through the car page's listing capture, as for every owner.
--   3. price requests     partner_price_requests: the partner asks a price per car; Admin approves (optionally with an upcharge
--                         a day, vehicles.partner_upcharge_cents, added to the renter's rates), or denies. The renter only ever
--                         sees the final rate.
--   4. availability       the partner blocks dates on its own cars (vehicle_calendar_blocks, reason owner_unavailable, source
--                         partner); never over a booking.
--   5. agreements         the partner reads its rental agreement as filled for each booking and signs its side (drawn
--                         signature, IP address, the document's SHA-256), after the renter has signed.
--   6. requirements       partner_requirements per partner, with a per-car override: minimum age (enforced on every driver),
--                         licence years, deposit and kilometres a day (written on the car's rate card), area, extra documents
--                         and cancellation rules (shown to the renter on that car only; a To do for staff to check).
--   7. insurance          partner_policies per partner or per car (holder, insurer, number, dates, coverage, limits): verified
--                         by Admin, warned before expiry (To do, email, portal alert); a policy that covers renters marks its
--                         cars insurance included. Every booking, rental agreement, receipt and statement of a partner car
--                         names the car's owner, the contracting party and whose policy applies (app.booking_parties).
--   8. kept apart         partner cars leave the town hall deck numbers and the company model's car count.
-- No applied migration is edited: functions are wrapped (renamed _pre6433) or patched with pg_temp.patch_fn.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6433: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. tables and columns
alter table vehicles add column if not exists partner_upcharge_cents bigint check (partner_upcharge_cents between 0 and 1000000);
comment on column vehicles.partner_upcharge_cents is '6433 (REQ-989): what Admin adds a day to a partner car''s renter rates when approving its price request; empty: none';

create table if not exists partner_invites (
  id            uuid primary key default gen_random_uuid(),
  partner_id    uuid references partners (id) on delete cascade,
  business_name text check (business_name is null or char_length(btrim(business_name)) between 2 and 200),
  email         text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  token_sha256  text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at    timestamptz not null,
  owner_id      uuid references owners (id),
  used_at       timestamptz,
  used_by       uuid references users (id),
  revoked_at    timestamptz,
  revoked_by    uuid references users (id),
  note          text check (note is null or char_length(note) <= 500),
  created_by    uuid not null references users (id),
  created_at    timestamptz not null default now(),
  check (partner_id is not null or business_name is not null)
);
create index if not exists partner_invites_partner on partner_invites (partner_id);
create index if not exists partner_invites_owner on partner_invites (owner_id);
comment on table partner_invites is '6433 (REQ-989): one-use links an Admin makes for a partner rental company to register its portal sign-in; only the SHA-256 of the token is kept';

create table if not exists partner_price_requests (
  id              uuid primary key default gen_random_uuid(),
  partner_id      uuid not null references partners (id) on delete cascade,
  vehicle_id      uuid not null references vehicles (id) on delete cascade,
  base_cents      bigint not null check (base_cents between 100 and 10000000),
  multi_day_cents bigint not null check (multi_day_cents between 100 and 10000000),
  long_term_cents bigint not null check (long_term_cents between 100 and 10000000),
  note            text check (note is null or char_length(note) <= 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'withdrawn')),
  upcharge_cents  bigint check (upcharge_cents between 0 and 1000000),
  decision_note   text check (decision_note is null or char_length(decision_note) <= 1000),
  decided_by      uuid references users (id),
  decided_at      timestamptz,
  requested_by    uuid references users (id),
  task_id         uuid references tasks (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (multi_day_cents <= base_cents and long_term_cents <= multi_day_cents),
  check (status = 'pending' or decided_at is not null)
);
create index if not exists partner_price_requests_partner on partner_price_requests (partner_id, created_at desc);
create index if not exists partner_price_requests_vehicle on partner_price_requests (vehicle_id, created_at desc);
create index if not exists partner_price_requests_task on partner_price_requests (task_id);
create unique index if not exists partner_price_requests_one_open on partner_price_requests (vehicle_id) where status = 'pending';
comment on table partner_price_requests is '6433 (REQ-989): a partner''s asked price for one of its cars (its rates a day: 1 to 2 days, 3 or more, 7 or more); Admin approves (with an optional upcharge a day) or denies';

create table if not exists partner_requirements (
  id                uuid primary key default gen_random_uuid(),
  partner_id        uuid not null references partners (id) on delete cascade,
  vehicle_id        uuid references vehicles (id) on delete cascade,
  min_age           integer check (min_age between 18 and 99),
  min_licence_years integer check (min_licence_years between 0 and 50),
  deposit_cents     bigint check (deposit_cents between 0 and 10000000),
  km_per_day        integer check (km_per_day between 50 and 5000),
  area              text check (area is null or char_length(area) <= 500),
  extra_documents   text[] not null default '{}' check (cardinality(extra_documents) <= 10),
  cancellation      text check (cancellation is null or char_length(cancellation) <= 1000),
  updated_by        uuid references users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists partner_requirements_partner on partner_requirements (partner_id) where vehicle_id is null;
create unique index if not exists partner_requirements_vehicle on partner_requirements (vehicle_id) where vehicle_id is not null;
comment on table partner_requirements is '6433 (REQ-989): a partner''s rules for renting its cars (a row for the partner, and a row per car that differs; the car''s value wins field by field), set by Admin';

create table if not exists partner_policies (
  id                     uuid primary key default gen_random_uuid(),
  partner_id             uuid not null references partners (id) on delete cascade,
  vehicle_id             uuid references vehicles (id) on delete cascade,
  holder                 text not null check (char_length(btrim(holder)) between 2 and 200),
  insurer                text not null check (char_length(btrim(insurer)) between 2 and 200),
  policy_number          text not null check (char_length(btrim(policy_number)) between 2 and 80),
  starts_on              date,
  ends_on                date not null,
  coverage               text check (coverage is null or char_length(coverage) <= 1000),
  liability_limit_cents  bigint check (liability_limit_cents between 0 and 100000000000),
  deductible_cents       bigint check (deductible_cents between 0 and 100000000),
  covers_renters         boolean not null default false,
  document_id            uuid references documents (id),
  added_by               uuid references users (id),
  verified_by            uuid references users (id),
  verified_at            timestamptz,
  removed_at             timestamptz,
  removed_by             uuid references users (id),
  task_id                uuid references tasks (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (starts_on is null or starts_on <= ends_on)
);
create index if not exists partner_policies_partner on partner_policies (partner_id);
create index if not exists partner_policies_vehicle on partner_policies (vehicle_id);
create index if not exists partner_policies_document on partner_policies (document_id);
create index if not exists partner_policies_task on partner_policies (task_id);
comment on table partner_policies is '6433 (REQ-989): a partner''s insurance policy, for all its cars (vehicle_id empty) or one car; Admin verifies a policy the partner sends';

alter table booking_partner_agreements
  add column if not exists partner_signed_at timestamptz,
  add column if not exists partner_signer_name text,
  add column if not exists partner_record_id uuid references signature_records (id);
create index if not exists booking_partner_agreements_partner_record on booking_partner_agreements (partner_record_id);
comment on column booking_partner_agreements.partner_signed_at is '6433 (REQ-989): the partner signed its side of this booking''s copy in the partner portal';

do $$
declare t text;
begin
  foreach t in array array['partner_invites', 'partner_price_requests', 'partner_requirements', 'partner_policies'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('drop trigger if exists audit_%s on %I', t, t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
  end loop;
end $$;
create trigger partner_requirements_updated before update on partner_requirements for each row execute function app.set_updated_at();
create trigger partner_policies_updated before update on partner_policies for each row execute function app.set_updated_at();

-- a date block the partner made itself
do $$
declare d text; v text[];
begin
  select pg_get_constraintdef(oid) into d from pg_constraint where conrelid = 'vehicle_calendar_blocks'::regclass and conname = 'vehicle_calendar_blocks_source_check';
  select array_agg(m[1]) into v from regexp_matches(coalesce(d, ''), '''([a-z_]+)''', 'g') m;
  if v is null then v := array['staff', 'turnaround', 'external', 'rolling']; end if;
  if not 'partner' = any (v) then v := v || 'partner'::text; end if;
  execute 'alter table vehicle_calendar_blocks drop constraint if exists vehicle_calendar_blocks_source_check';
  execute format('alter table vehicle_calendar_blocks add constraint vehicle_calendar_blocks_source_check check (source = any (%L::text[]))', v);
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('partner_price_request', 'admin', 'Partner price request', 'normal', 'opening_minutes', 480,
   'A partner asked a price for one of its cars in the partner portal. Approve it (with an upcharge a day if wanted) or deny it on the partner''s page (Admin > Partners) (6433, REQ-989)'),
  ('partner_car_review', 'admin', 'Partner car to review', 'normal', 'opening_minutes', 480,
   'A partner added a car in the partner portal. Complete its details and photos, confirm its insurance and plate, then approve it on the partner''s page (6433, REQ-989)'),
  ('partner_policy_review', 'admin', 'Partner insurance to verify', 'high', 'opening_minutes', 240,
   'A partner sent an insurance policy in the partner portal. Check the certificate against the details and verify it on the partner''s page (6433, REQ-989)'),
  ('partner_requirements_check', 'cs', 'Partner car rules to check', 'normal', 'opening_minutes', 240,
   'A confirmed booking on a partner''s car whose rules ask for licence years or extra documents. Check them before pickup (6433, REQ-989)'),
  ('partner_invite_used', 'admin', 'Partner registered', 'normal', 'opening_minutes', 480,
   'A partner rental company registered with an invite link. Check its record, commission and agreement on the partner''s page (6433, REQ-989)')
on conflict (task_type) do nothing;

-- ================================================================ 2. small reads
create function app.partner_upcharge_cents(p_vehicle uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select v.partner_upcharge_cents from vehicles v where v.id = p_vehicle), 0)
$$;

-- the partner of a portal user (null when the account is not a partner's)
create function app.partner_of_user(p_by uuid) returns partners
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r partners;
begin
  select pr.* into r from partners pr join owners o on o.id = pr.owner_id where o.user_id = p_by and o.kind = 'partner' order by pr.created_at limit 1;
  return r;
end $$;

create function app.partner_assert(p_by uuid) returns partners
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r partners := app.partner_of_user(p_by);
begin
  if r.id is null then raise exception 'Only a partner account can do this' using errcode = '42501'; end if;
  if r.status = 'ended' then raise exception 'This partnership has ended' using errcode = '42501'; end if;
  return r;
end $$;

create function app.partner_car_of(p_partner uuid, p_vehicle uuid) returns vehicles
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v vehicles;
begin
  select * into v from vehicles where id = p_vehicle and partner_id = p_partner and supply_type = 'partner';
  if v.id is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
  return v;
end $$;

-- the effective rules of a car: the car's own row field by field, then the partner's row
create function app.partner_requirements_for(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when v.id is null or v.supply_type <> 'partner' or (c.id is null and p.id is null) then null else jsonb_strip_nulls(jsonb_build_object(
    'min_age', coalesce(c.min_age, p.min_age), 'min_licence_years', coalesce(c.min_licence_years, p.min_licence_years),
    'deposit_cents', coalesce(c.deposit_cents, p.deposit_cents), 'km_per_day', coalesce(c.km_per_day, p.km_per_day),
    'area', coalesce(c.area, p.area),
    'extra_documents', case when cardinality(coalesce(nullif(c.extra_documents, '{}'), p.extra_documents, '{}')) > 0 then to_jsonb(coalesce(nullif(c.extra_documents, '{}'), p.extra_documents)) end,
    'cancellation', coalesce(c.cancellation, p.cancellation))) end
    from (select 1) one
    left join vehicles v on v.id = p_vehicle
    left join partner_requirements c on c.vehicle_id = v.id
    left join partner_requirements p on p.partner_id = v.partner_id and p.vehicle_id is null
$$;

-- the policy that applies to a car on a day: its own verified policy, else its partner's
create function app.partner_policy_for(p_vehicle uuid, p_on date default app.today()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', x.id, 'holder', x.holder, 'insurer', x.insurer, 'policy_number', x.policy_number, 'starts_on', x.starts_on, 'ends_on', x.ends_on,
           'coverage', x.coverage, 'liability_limit_cents', x.liability_limit_cents, 'deductible_cents', x.deductible_cents, 'covers_renters', x.covers_renters,
           'expired', x.ends_on < p_on, 'scope', case when x.vehicle_id is null then 'partner' else 'car' end)
    from vehicles v
    join partner_policies x on x.partner_id = v.partner_id and (x.vehicle_id = v.id or x.vehicle_id is null)
   where v.id = p_vehicle and v.supply_type = 'partner' and x.removed_at is null and x.verified_at is not null
     and (x.starts_on is null or x.starts_on <= p_on)
   order by (x.vehicle_id is not null) desc, (x.ends_on >= p_on) desc, x.ends_on desc
   limit 1
$$;

-- Who is who on a booking: the car's owner, the contracting party (always the company, 18122211 Canada Inc. in Program settings)
-- and whose policy applies. A partner's name is shown to the renter; a program owner's name never is (only to staff).
create function app.booking_parties(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('supply_type', v.supply_type,
           'owner_name', case when v.supply_type = 'partner' then coalesce(pr.legal_name, pr.business_name) when v.supply_type = 'company' then (app.doc_company() ->> 'legal_name') else o.legal_name end,
           'owner_label', case v.supply_type when 'partner' then 'Partner rental company' when 'company' then 'CarmaCars fleet' else 'Program owner' end,
           'partner_number', pr.partner_number,
           'contracting_party', coalesce(app.doc_company() ->> 'legal_name', 'CarmaCars'),
           'brand', app.doc_company() ->> 'brand',
           'policy', case when v.supply_type = 'partner' then app.partner_policy_for(v.id, app.local_date(b.pickup_at)) end,
           'policy_source', case when v.supply_type <> 'partner' then 'company' when app.partner_policy_for(v.id, app.local_date(b.pickup_at)) is not null then 'partner' else 'partner_missing' end)
    from bookings b join vehicles v on v.id = b.vehicle_id
    left join partners pr on pr.id = v.partner_id
    left join owners o on o.id = v.owner_id
   where b.id = p_booking
$$;

-- what a renter's page, agreement, receipt and statement show: the insurer and whose policy, never its number or limits
create function app.booking_parties_renter(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when q is null or q ->> 'supply_type' <> 'partner' then null else
    q || jsonb_build_object('policy', case when jsonb_typeof(q -> 'policy') = 'object'
                                           then jsonb_build_object('holder', q #>> '{policy,holder}', 'insurer', q #>> '{policy,insurer}', 'covers_renters', (q #>> '{policy,covers_renters}')::boolean) end,
                            'rules', app.partner_requirements_for((select b.vehicle_id from bookings b where b.id = p_booking))) end
    from (select app.booking_parties(p_booking) q) x
$$;

-- ================================================================ 3. invite links
create function app.partner_invite_row(i partner_invites) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', i.id, 'partner_id', i.partner_id, 'business_name', coalesce(i.business_name, (select p.business_name from partners p where p.id = i.partner_id)),
    'email', i.email, 'expires_at', i.expires_at, 'used_at', i.used_at, 'revoked_at', i.revoked_at, 'note', i.note, 'created_at', i.created_at,
    'state', case when i.used_at is not null then 'used' when i.revoked_at is not null then 'revoked' when i.expires_at <= now() then 'expired' else 'open' end,
    'created_by', (select coalesce(u.full_name, u.email) from users u where u.id = i.created_by))
$$;

-- Admin: a link for a partner on file (partner_id) or a new one (business_name). Returns the token once; it is never stored.
create function app.partner_invite_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_partner uuid := nullif(p ->> 'partner_id', '')::uuid;
  v_name text := nullif(btrim(coalesce(p ->> 'business_name', '')), '');
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
  v_days integer := coalesce(nullif(p ->> 'days', '')::integer, 7);
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  pr partners;
  i partner_invites;
  c notification_catalogue;
begin
  perform app.assert_admin(p_by);
  if v_partner is not null then
    select * into pr from partners where id = v_partner;
    if pr.id is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
    if pr.status = 'ended' then raise exception 'This partnership has ended' using errcode = '23514'; end if;
    if exists (select 1 from owners o where o.id = pr.owner_id and o.user_id is not null) then
      raise exception '% already signs in to the partner portal. Send them a password link instead.', pr.business_name using errcode = '23514';
    end if;
    v_email := coalesce(v_email, lower(pr.email));
  elsif v_name is null or char_length(v_name) < 2 then
    raise exception 'Enter the company''s name, or open the link from the partner''s page' using errcode = '22023';
  elsif exists (select 1 from partners x where lower(x.business_name) = lower(v_name)) then
    raise exception 'A partner named % is already on file: make the link from its page', v_name using errcode = '23505';
  end if;
  if v_days < 1 or v_days > 90 then raise exception 'The link lasts 1 to 90 days' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  insert into partner_invites (partner_id, business_name, email, token_sha256, expires_at, note, created_by)
  values (v_partner, case when v_partner is null then v_name end, v_email, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + make_interval(days => v_days),
          nullif(btrim(coalesce(p ->> 'note', '')), ''), p_by)
  returning * into i;
  if v_email is not null and coalesce((p ->> 'send_email')::boolean, true) and not app.email_is_test(v_email) then
    select * into c from notification_catalogue where code = 'partner_invite';
    insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
    values ('partner_invite', 'transactional', coalesce(c.priority, 2), 'owner', v_email, coalesce(pr.contact_name, pr.business_name, v_name), 'partner_invite', i.id,
            jsonb_build_object('company_name', coalesce(pr.business_name, v_name), 'invite_url', coalesce((app.doc_company() ->> 'site'), 'https://carmacars.ca') || '/partner-invite/' || v_token,
                               'expires_on', app.fmt_day(app.local_date(i.expires_at))),
            'partner-invite:' || i.id, 'queued', now());
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_invite_create', 'partner_invites', i.id::text, jsonb_build_object('partner_id', v_partner, 'business_name', v_name, 'email', v_email, 'expires_at', i.expires_at));
  return app.partner_invite_row(i) || jsonb_build_object('token', v_token, 'path', '/partner-invite/' || v_token, 'emailed', v_email is not null and coalesce((p ->> 'send_email')::boolean, true));
end $$;

create function app.partner_invite_revoke(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i partner_invites;
begin
  perform app.assert_admin(p_by);
  select * into i from partner_invites where id = nullif(p ->> 'id', '')::uuid for update;
  if i.id is null then raise exception 'Invite link not found' using errcode = 'P0002'; end if;
  if i.used_at is not null then raise exception 'This link was already used' using errcode = '23514'; end if;
  update partner_invites set revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, p_by) where id = i.id returning * into i;
  -- the link itself is in the queued email only until the link is spent or stopped (only its hash is kept)
  update notification_outbox set payload = jsonb_set(payload, '{invite_url}', to_jsonb('(link spent)'::text)) where entity = 'partner_invite' and entity_id = i.id and payload ? 'invite_url';
  return app.partner_invite_row(i);
end $$;

create function app.partner_invite_find(p_token text) returns partner_invites
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare i partner_invites;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return i; end if;
  select * into i from partner_invites where token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  return i;
end $$;

-- The invite page: what the link is for, or why it no longer works. Nothing private (the email only as a hint).
create function app.partner_invite_peek(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare i partner_invites := app.partner_invite_find(p_token); pr partners;
begin
  if i.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if i.used_at is not null then return jsonb_build_object('ok', false, 'reason', 'used'); end if;
  if i.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if i.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  select * into pr from partners where id = i.partner_id;
  return jsonb_build_object('ok', true, 'business_name', coalesce(pr.business_name, i.business_name), 'new_partner', i.partner_id is null,
    'contact_name', pr.contact_name, 'phone', pr.phone, 'email', coalesce(i.email, pr.email), 'expires_at', i.expires_at);
end $$;

-- Step 1 of registering (the website, after Turnstile): the partner record is made or completed and the link remembers it.
-- Returns what the sign-in invitation needs (the Admin who made the link sends it, as Admin > Invite does). The link is used
-- once step 3 records the sign-in; a retry after a failed step 2 finds the same partner.
create function app.partner_invite_claim(p_token text, p jsonb, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invites;
  pr partners;
  v_contact text := nullif(btrim(coalesce(p ->> 'contact_name', '')), '');
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_name text := nullif(btrim(coalesce(p ->> 'business_name', '')), '');
  v_out jsonb;
begin
  if nullif(btrim(p_ip), '') is not null and not app.rate_limit('partner_invite:ip:' || btrim(p_ip), 10, interval '1 hour') then
    raise exception 'Too many tries. Please wait and try again.' using errcode = '53400';
  end if;
  i := app.partner_invite_find(p_token);
  if i.id is null or i.used_at is not null or i.revoked_at is not null or i.expires_at <= now() then
    raise exception 'This invite link no longer works. Ask CarmaCars for a new one.' using errcode = '23514';
  end if;
  select * into i from partner_invites where id = i.id for update;
  if v_contact is null or char_length(v_contact) < 2 then raise exception 'Enter your name' using errcode = '22023'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  if v_phone is null or char_length(regexp_replace(v_phone, '\D', '', 'g')) not between 10 and 15 then raise exception 'Enter a phone number' using errcode = '22023'; end if;
  -- a link sent to an address registers that address only (anyone else who got the link cannot take the portal)
  if i.email is not null and v_email <> lower(i.email) then raise exception 'Use the email address the invite was sent to' using errcode = '23514'; end if;
  if i.partner_id is null and i.owner_id is null then
    v_out := app.partner_save(i.created_by, jsonb_build_object('business_name', coalesce(v_name, i.business_name), 'contact_name', v_contact, 'email', v_email, 'phone', v_phone,
                              'notes', 'Registered with an invite link (6433, REQ-989).'));
    select * into pr from partners where id = (v_out ->> 'id')::uuid;
    update partner_invites set partner_id = pr.id, owner_id = pr.owner_id where id = i.id;
  else
    select * into pr from partners where id = coalesce(i.partner_id, (select x.id from partners x where x.owner_id = i.owner_id));
    if exists (select 1 from owners o where o.id = pr.owner_id and o.user_id is not null) then
      raise exception '% already signs in to the partner portal. Use Sign in or Forgot password.', pr.business_name using errcode = '23514';
    end if;
    update partners set contact_name = coalesce(contact_name, v_contact), email = coalesce(email, v_email), phone = coalesce(phone, v_phone) where id = pr.id returning * into pr;
    update owners set email = coalesce(email, pr.email), phone = coalesce(phone, pr.phone) where id = pr.owner_id;
    update partner_invites set owner_id = pr.owner_id where id = i.id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'partner_invite_claim', 'partner_invites', i.id::text, jsonb_build_object('partner_id', pr.id, 'email', v_email));
  return jsonb_build_object('invite_id', i.id, 'partner_id', pr.id, 'owner_id', pr.owner_id, 'admin_id', i.created_by, 'email', v_email, 'full_name', v_contact,
                            'business_name', pr.business_name);
end $$;

-- Step 3: the sign-in exists and has the owner role on the partner's owners row: the link is spent, Admin is told.
create function app.partner_invite_done(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i partner_invites := app.partner_invite_find(p_token); pr partners;
begin
  if i.id is null or i.owner_id is null then raise exception 'This invite link no longer works' using errcode = '23514'; end if;
  if i.used_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  if i.revoked_at is not null or i.expires_at <= now() then raise exception 'This invite link no longer works. Ask CarmaCars for a new one.' using errcode = '23514'; end if;
  if not exists (select 1 from owners o where o.id = i.owner_id and o.user_id = p_user) then
    raise exception 'The sign-in is not linked to this partner yet' using errcode = '23514';
  end if;
  update partner_invites set used_at = now(), used_by = p_user where id = i.id;
  -- the link itself is in the queued email only until the link is spent or stopped (only its hash is kept)
  update notification_outbox set payload = jsonb_set(payload, '{invite_url}', to_jsonb('(link spent)'::text)) where entity = 'partner_invite' and entity_id = i.id and payload ? 'invite_url';
  select * into pr from partners where owner_id = i.owner_id;
  perform app.raise_task(p_type => 'partner_invite_used', p_queue => 'admin',
    p_title => format('%s registered for the partner portal', pr.business_name),
    p_detail => 'Check the partner''s record, commission and agreement. Their cars, prices and insurance come in through the portal for your review.',
    p_owner => pr.owner_id, p_related_table => 'partners', p_related_id => pr.id, p_dedupe => 'partner-invite-used:' || i.id);
  return jsonb_build_object('ok', true, 'partner_id', pr.id);
end $$;

-- ================================================================ 4. notices to Admins and to the partner
create function app.partner_notify_admins(p_code text, p_title text, p_body text, p_url text, p_entity text, p_id uuid, p_dedupe text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  insert into notifications (user_id, code, title, body, url, entity, entity_id, dedupe_key)
  select ur.user_id, p_code, left(p_title, 200), left(p_body, 500), p_url, p_entity, p_id, p_dedupe || ':' || ur.user_id
    from user_roles ur join users u on u.id = ur.user_id
   where ur.role = 'admin' and u.status = 'active'
  on conflict (dedupe_key) do nothing
$$;

create function app.partner_notify(pr partners, p_code text, p_title text, p_body text, p_url text, p_entity text, p_id uuid, p_dedupe text, p_email_payload jsonb default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := (select o.user_id from owners o where o.id = pr.owner_id);
  v_email text := lower(coalesce(pr.email, (select o.email from owners o where o.id = pr.owner_id)));
  c notification_catalogue;
begin
  if v_user is not null then
    insert into notifications (user_id, code, title, body, url, entity, entity_id, dedupe_key)
    values (v_user, p_code, left(p_title, 200), left(p_body, 500), p_url, p_entity, p_id, p_dedupe)
    on conflict (dedupe_key) do nothing;
  end if;
  if p_email_payload is not null and v_email is not null and not app.email_is_test(v_email) then
    select * into c from notification_catalogue where code = p_code;
    if c.code is not null then
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, owner_id, entity, entity_id, payload, dedupe_key, status, send_after)
      values (p_code, 'transactional', coalesce(c.priority, 2), 'owner', v_email, coalesce(pr.contact_name, pr.business_name), pr.owner_id, p_entity, p_id,
              jsonb_build_object('first_name', split_part(coalesce(pr.contact_name, pr.business_name), ' ', 1), 'company_name', pr.business_name) || p_email_payload,
              p_dedupe, 'queued', now())
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
end $$;

-- ================================================================ 5. cars and prices from the partner
create function app.partner_cents(p jsonb, p_key text) returns bigint
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare v numeric;
begin
  if nullif(btrim(coalesce(p ->> p_key, '')), '') is null then return null; end if;
  begin v := (p ->> p_key)::numeric; exception when others then raise exception 'Enter the price as a number of cents' using errcode = '22023'; end;
  return round(v)::bigint;
end $$;

-- The partner asks a price for one of its cars: a pending request replaces the one before it for that car.
create function app.partner_price_request_add(pr partners, p_by uuid, p_vehicle uuid, p_base bigint, p_multi bigint, p_long bigint, p_note text) returns partner_price_requests
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles := app.partner_car_of(pr.id, p_vehicle);
  r partner_price_requests;
  v_m bigint := coalesce(p_multi, p_base);
  v_l bigint := coalesce(p_long, coalesce(p_multi, p_base));
  v_task uuid;
begin
  if p_base is null or p_base < 100 then raise exception 'Enter your price a day for 1 to 2 days' using errcode = '22023'; end if;
  if p_base > 10000000 or v_m > 10000000 or v_l > 10000000 then raise exception 'That price is too high' using errcode = '22023'; end if;
  if v_m > p_base or v_l > v_m then raise exception 'The price a day goes down with the length: 1 to 2 days, then 3 or more, then 7 or more' using errcode = '22023'; end if;
  if v.retired_at is not null or v.status in ('exited', 'declined', 'total_loss') then raise exception 'This car is no longer listed with us' using errcode = '23514'; end if;
  update partner_price_requests set status = 'withdrawn', decided_at = now(), decided_by = p_by, decision_note = 'Replaced by a newer request'
   where vehicle_id = v.id and status = 'pending';
  update tasks set status = 'done', completed_at = now(), completion_note = 'Replaced by a newer price request'
   where related_table = 'vehicles' and related_id = v.id and task_type = 'partner_price_request' and status in ('open', 'in_progress', 'waiting');
  insert into partner_price_requests (partner_id, vehicle_id, base_cents, multi_day_cents, long_term_cents, note, requested_by)
  values (pr.id, v.id, p_base, v_m, v_l, nullif(btrim(coalesce(p_note, '')), ''), p_by) returning * into r;
  v_task := app.raise_task(p_type => 'partner_price_request', p_queue => 'admin',
    p_title => format('%s asks %s a day for the %s', pr.business_name, app.fmt_money(p_base), app.vehicle_name(v.id)),
    p_detail => format('Their rates a day: %s (1 to 2 days), %s (3 or more), %s (7 or more).%s Approve, add an upcharge, or deny on the partner''s page.',
                       app.fmt_money(p_base), app.fmt_money(v_m), app.fmt_money(v_l), coalesce(' Note: ' || r.note || '.', '')),
    p_vehicle => v.id, p_owner => pr.owner_id, p_related_table => 'vehicles', p_related_id => v.id, p_dedupe => 'partner-price:' || r.id);
  update partner_price_requests set task_id = v_task where id = r.id returning * into r;
  perform app.partner_notify_admins('partner_price_request', format('%s asks a new price', pr.business_name),
    format('%s: %s a day. Approve or deny it on the partner''s page.', app.vehicle_name(v.id), app.fmt_money(p_base)),
    '/admin/partners/' || pr.id, 'partner_price_request', r.id, 'partner-price:' || r.id);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_price_request', 'partner_price_requests', r.id::text, jsonb_build_object('vehicle_id', v.id, 'base_cents', p_base, 'multi_day_cents', v_m, 'long_term_cents', v_l));
  return r;
end $$;

create function app.partner_portal_price(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pr partners := app.partner_assert(p_by); r partner_price_requests;
begin
  r := app.partner_price_request_add(pr, p_by, nullif(p ->> 'vehicle_id', '')::uuid, app.partner_cents(p, 'base_cents'), app.partner_cents(p, 'multi_day_cents'),
                                     app.partner_cents(p, 'long_term_cents'), p ->> 'note');
  return to_jsonb(r);
end $$;

create function app.partner_portal_price_withdraw(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pr partners := app.partner_assert(p_by); r partner_price_requests;
begin
  select * into r from partner_price_requests where id = nullif(p ->> 'id', '')::uuid and partner_id = pr.id for update;
  if r.id is null then raise exception 'Price request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = '23514'; end if;
  update partner_price_requests set status = 'withdrawn', decided_at = now(), decided_by = p_by, decision_note = 'Withdrawn by the partner' where id = r.id returning * into r;
  update tasks set status = 'done', completed_at = now(), completion_note = 'The partner withdrew the request' where id = r.task_id and status in ('open', 'in_progress', 'waiting');
  return to_jsonb(r);
end $$;

-- One car from the partner: plate or VIN, year, make, model, colour, its price a day. It waits for Admin's review.
create function app.partner_car_add_one(pr partners, p_by uuid, c jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := gen_random_uuid();
  v_plate text := upper(nullif(regexp_replace(coalesce(c ->> 'plate', ''), '\s+', '', 'g'), ''));
  v_vin text := upper(nullif(regexp_replace(coalesce(c ->> 'vin', ''), '\s+', '', 'g'), ''));
  v_year integer;
  v_make text := nullif(btrim(coalesce(c ->> 'make', '')), '');
  v_model text := nullif(btrim(coalesce(c ->> 'model', '')), '');
  v_colour text := nullif(btrim(coalesce(c ->> 'colour', '')), '');
  v_base bigint := app.partner_cents(c, 'daily_cents');
  r partner_price_requests;
  v_task uuid;
begin
  begin v_year := nullif(btrim(coalesce(c ->> 'year', '')), '')::integer; exception when others then v_year := null; end;
  if v_plate is null and v_vin is null then raise exception 'Enter the plate or the VIN' using errcode = '22023'; end if;
  if v_vin is not null and v_vin !~ '^[A-HJ-NPR-Z0-9]{17}$' then raise exception 'A VIN has 17 letters and numbers (no I, O or Q)' using errcode = '22023'; end if;
  if v_plate is not null and v_plate !~ '^[A-Z0-9-]{2,10}$' then raise exception 'Enter the plate as on the car (2 to 10 letters and numbers)' using errcode = '22023'; end if;
  if v_year is null or v_year < 1980 or v_year > extract(year from app.today())::integer + 2 then raise exception 'Enter the model year' using errcode = '22023'; end if;
  if v_make is null or v_model is null then raise exception 'Enter the make and the model' using errcode = '22023'; end if;
  if char_length(v_make) > 40 or char_length(v_model) > 60 or char_length(coalesce(v_colour, '')) > 30 then raise exception 'The make, model or colour is too long' using errcode = '22023'; end if;
  if v_base is null or v_base < 100 then raise exception 'Enter your price a day' using errcode = '22023'; end if;
  if v_vin is not null and exists (select 1 from vehicles x where upper(x.vin) = v_vin and x.retired_at is null) then raise exception 'This VIN is already on file: call us to add the car' using errcode = '23505'; end if;
  if v_plate is not null and exists (select 1 from vehicles x where upper(regexp_replace(coalesce(x.plate, ''), '\s+', '', 'g')) = v_plate and x.retired_at is null and x.partner_id = pr.id) then
    raise exception 'Your car with plate % is already on file', v_plate using errcode = '23505';
  end if;
  insert into vehicles (id, owner_id, supply_type, partner_id, year, make, model, colour, class, status, management_mode, enrollment_date, fuel, vin, plate,
                        allows_18_to_20, title_brand_clear, price_on_request, price_note, added_by)
  values (v_id, pr.owner_id, 'partner', pr.id, v_year, app.car_name_case(v_make, null), app.car_name_case(v_model, null), v_colour, 'standard', 'onboarding', 'managed', app.today(),
          'gasoline', v_vin, v_plate, false, true, true, 'Added by the partner in the portal: price waiting for Admin', p_by);
  perform app.vehicle_after_add(v_id, p_by, jsonb_build_object('class', 'standard'));
  r := app.partner_price_request_add(pr, p_by, v_id, v_base, app.partner_cents(c, 'multi_day_cents'), app.partner_cents(c, 'long_term_cents'), c ->> 'note');
  v_task := app.raise_task(p_type => 'partner_car_review', p_queue => 'admin',
    p_title => format('%s added the %s: review it', pr.business_name, app.vehicle_name(v_id)),
    p_detail => format('Plate %s, VIN %s. Complete the trim, class, photos and listing, confirm the partner''s insurance covers it, decide its price, then approve the car on the partner''s page.',
                       coalesce(v_plate, 'not given'), coalesce(v_vin, 'not given')),
    p_vehicle => v_id, p_owner => pr.owner_id, p_related_table => 'vehicles', p_related_id => v_id, p_dedupe => 'partner-car:' || v_id);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_car_add', 'vehicles', v_id::text, jsonb_build_object('partner_id', pr.id, 'plate', v_plate, 'vin', v_vin, 'year', v_year, 'make', v_make, 'model', v_model));
  return jsonb_build_object('vehicle_id', v_id, 'name', app.vehicle_name(v_id), 'request_id', r.id);
end $$;

create function app.partner_portal_car_add(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pr partners := app.partner_assert(p_by); v_out jsonb;
begin
  v_out := app.partner_car_add_one(pr, p_by, p);
  perform app.partner_notify_admins('partner_car_added', format('%s added a car', pr.business_name), format('%s is waiting for your review.', v_out ->> 'name'),
    '/admin/partners/' || pr.id, 'vehicle', (v_out ->> 'vehicle_id')::uuid, 'partner-car:' || (v_out ->> 'vehicle_id'));
  return v_out;
end $$;

-- A spreadsheet of cars (the site reads the CSV and sends its rows): each row on its own, so one bad row does not stop the rest.
create function app.partner_portal_cars_import(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  c jsonb;
  n integer := 0;
  v_out jsonb := '[]'::jsonb;
  v_row jsonb;
  v_ok integer := 0;
begin
  if jsonb_typeof(p -> 'rows') <> 'array' then raise exception 'The spreadsheet has no rows' using errcode = '22023'; end if;
  if jsonb_array_length(p -> 'rows') > 200 then raise exception 'Send at most 200 cars at a time' using errcode = '22023'; end if;
  for c in select x from jsonb_array_elements(p -> 'rows') x loop
    n := n + 1;
    begin
      v_row := app.partner_car_add_one(pr, p_by, c);
      v_out := v_out || jsonb_build_array(jsonb_build_object('row', n, 'ok', true, 'name', v_row ->> 'name', 'vehicle_id', v_row ->> 'vehicle_id'));
      v_ok := v_ok + 1;
    exception when others then
      v_out := v_out || jsonb_build_array(jsonb_build_object('row', n, 'ok', false, 'error', sqlerrm));
    end;
  end loop;
  if v_ok > 0 then
    perform app.partner_notify_admins('partner_car_added', format('%s added %s cars', pr.business_name, v_ok), 'They are waiting for your review on the partner''s page.',
      '/admin/partners/' || pr.id, 'partner', pr.id, 'partner-cars:' || pr.id || ':' || to_char(now(), 'YYYYMMDDHH24MISS'));
  end if;
  return jsonb_build_object('added', v_ok, 'rows', v_out);
end $$;

-- Admin decides a price request: approved, the partner's rates are the asked ones and the upcharge is added to the renter's.
create function app.partner_price_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r partner_price_requests;
  pr partners;
  v_ok boolean := coalesce(p ->> 'decision', '') = 'approve';
  v_up bigint := app.partner_cents(p, 'upcharge_cents');
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
begin
  perform app.assert_admin(p_by);
  if coalesce(p ->> 'decision', '') not in ('approve', 'deny') then raise exception 'Choose approve or deny' using errcode = '22023'; end if;
  select * into r from partner_price_requests where id = nullif(p ->> 'id', '')::uuid for update;
  if r.id is null then raise exception 'Price request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = '23514'; end if;
  if v_up is not null and (v_up < 0 or v_up > 1000000) then raise exception 'The upcharge is between $0 and $10,000 a day' using errcode = '22023'; end if;
  if not v_ok and v_note is null then raise exception 'Say why, for the partner' using errcode = '22023'; end if;
  select * into pr from partners where id = r.partner_id;
  update partner_price_requests set status = case when v_ok then 'approved' else 'denied' end, upcharge_cents = case when v_ok then coalesce(v_up, 0) end,
         decision_note = v_note, decided_by = p_by, decided_at = now() where id = r.id returning * into r;
  if v_ok then
    insert into partner_rates (vehicle_id, base_cents, multi_day_cents, long_term_cents, source, updated_by)
    values (r.vehicle_id, r.base_cents, r.multi_day_cents, r.long_term_cents, format('Partner price request of %s, approved', app.fmt_day(app.local_date(r.created_at))), p_by)
    on conflict (vehicle_id) do update set base_cents = excluded.base_cents, multi_day_cents = excluded.multi_day_cents, long_term_cents = excluded.long_term_cents,
      source = excluded.source, updated_by = excluded.updated_by;
    update vehicles set partner_upcharge_cents = nullif(coalesce(v_up, 0), 0), price_on_request = false,
           price_note = case when price_note = 'Added by the partner in the portal: price waiting for Admin' then null else price_note end
     where id = r.vehicle_id;
    perform app.partner_rates_apply(r.vehicle_id, p_by);
  end if;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = case when v_ok then 'Price approved' else 'Price denied' end
   where id = r.task_id and status in ('open', 'in_progress', 'waiting');
  perform app.partner_notify(pr, 'partner_price_decided',
    case when v_ok then format('Your price for the %s is approved', app.vehicle_name(r.vehicle_id)) else format('Your price for the %s was not approved', app.vehicle_name(r.vehicle_id)) end,
    case when v_ok then format('%s a day (1 to 2 days) is now your rate for this car.', app.fmt_money(r.base_cents)) else coalesce(v_note, '') end,
    '/owner/partner', 'partner_price_request', r.id, 'partner-price-decided:' || r.id,
    jsonb_build_object('vehicle_name', app.vehicle_name(r.vehicle_id), 'approved', case when v_ok then 'yes' else '' end,
                       'base_rate', app.fmt_money(r.base_cents), 'multi_day_rate', app.fmt_money(r.multi_day_cents), 'long_term_rate', app.fmt_money(r.long_term_cents),
                       'decision_note', coalesce(v_note, '')));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_price_decide', 'partner_price_requests', r.id::text, jsonb_build_object('status', r.status, 'upcharge_cents', r.upcharge_cents, 'note', v_note));
  return to_jsonb(r);
end $$;

-- Admin decides a car the partner added: approved, it may be listed and booked like the partner's other cars.
create function app.partner_car_review(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  pr partners;
  v_ok boolean := coalesce(p ->> 'decision', '') = 'approve';
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
begin
  perform app.assert_admin(p_by);
  if coalesce(p ->> 'decision', '') not in ('approve', 'decline') then raise exception 'Choose approve or decline' using errcode = '22023'; end if;
  select * into v from vehicles where id = nullif(p ->> 'vehicle_id', '')::uuid and supply_type = 'partner' for update;
  if v.id is null then raise exception 'Choose a partner car' using errcode = 'P0002'; end if;
  if v.status <> 'onboarding' then raise exception 'This car is not waiting for review' using errcode = '23514'; end if;
  if v_ok and not exists (select 1 from partner_rates r where r.vehicle_id = v.id) then raise exception 'Approve or set its price first' using errcode = '23514'; end if;
  if v_ok and v.vin is null and nullif(btrim(coalesce(v.plate, '')), '') is null then raise exception 'Add its plate or VIN first' using errcode = '23514'; end if;
  if not v_ok and v_note is null then raise exception 'Say why, for the partner' using errcode = '22023'; end if;
  select * into pr from partners where id = v.partner_id;
  update vehicles set status = case when v_ok then 'available' else 'declined' end::vehicle_status where id = v.id;
  if not v_ok then
    update partner_price_requests set status = 'withdrawn', decided_at = now(), decided_by = p_by, decision_note = 'The car was declined' where vehicle_id = v.id and status = 'pending';
  end if;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = case when v_ok then 'Car approved' else 'Car declined' end
   where related_table = 'vehicles' and related_id = v.id and task_type in ('partner_car_review') and status in ('open', 'in_progress', 'waiting');
  perform app.partner_notify(pr, 'partner_car_reviewed',
    case when v_ok then format('The %s is approved', app.vehicle_name(v.id)) else format('The %s was not accepted', app.vehicle_name(v.id)) end,
    case when v_ok then 'It goes on the site once its listing photos are approved.' else coalesce(v_note, '') end, '/owner/vehicles/' || v.id, 'vehicle', v.id,
    'partner-car-reviewed:' || v.id, null);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_car_review', 'vehicles', v.id::text, jsonb_build_object('decision', p ->> 'decision', 'note', v_note));
  return jsonb_build_object('vehicle_id', v.id, 'status', case when v_ok then 'available' else 'declined' end);
end $$;

-- ================================================================ 6. the renter's rates: the upcharge and the rules
select pg_temp.patch_fn('app.partner_rates_apply(uuid, uuid)'::regprocedure,
  'd := app.partner_selling_cents(r.base_cents, m);', 'd := app.partner_selling_cents(r.base_cents, m) + app.partner_upcharge_cents(p_vehicle);');
select pg_temp.patch_fn('app.partner_rates_apply(uuid, uuid)'::regprocedure,
  'mu := least(app.partner_selling_cents(r.multi_day_cents, m), d);', 'mu := least(app.partner_selling_cents(r.multi_day_cents, m) + app.partner_upcharge_cents(p_vehicle), d);');
select pg_temp.patch_fn('app.partner_rates_apply(uuid, uuid)'::regprocedure,
  'l := app.partner_selling_cents(r.long_term_cents, m);', 'l := app.partner_selling_cents(r.long_term_cents, m) + app.partner_upcharge_cents(p_vehicle);');

-- the rules' deposit and kilometres a day go on the car's current rate card (what a booking copies when it is priced). The value
-- the card had before is kept with it, so a rule that is cleared puts the card back.
create function app.partner_requirements_apply(p_vehicle uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(app.partner_requirements_for(p_vehicle), '{}'::jsonb);
  rc rate_cards;
  src constant text := 'The partner''s rules (Admin > Partners)';
  a jsonb;
  v_dep bigint;
  v_km integer;
  v_kmdef boolean;
begin
  select * into rc from rate_cards x where x.vehicle_id = p_vehicle and x.effective_from <= now() and (x.effective_to is null or x.effective_to > now())
   order by x.effective_from desc limit 1;
  if rc.id is null then return; end if;
  a := coalesce(rc.auto_defaults, '{}'::jsonb);
  v_dep := rc.deposit_cents; v_km := rc.km_allowance_per_day; v_kmdef := rc.km_uses_defaults;
  if q ? 'deposit_cents' and q ->> 'deposit_cents' is not null then
    a := a || jsonb_build_object('deposit', jsonb_build_object('value', (q ->> 'deposit_cents')::bigint, 'source', src,
           'before', case when a -> 'deposit' ->> 'source' = src then a -> 'deposit' -> 'before' else to_jsonb(rc.deposit_cents) end));
    v_dep := (q ->> 'deposit_cents')::bigint;
  elsif a -> 'deposit' ->> 'source' = src then
    v_dep := coalesce((a -> 'deposit' ->> 'before')::bigint, rc.deposit_cents); a := a - 'deposit';
  end if;
  if q ? 'km_per_day' and q ->> 'km_per_day' is not null then
    a := a || jsonb_build_object('km', jsonb_build_object('value', (q ->> 'km_per_day')::integer, 'source', src,
           'before', case when a -> 'km' ->> 'source' = src then a -> 'km' -> 'before' else jsonb_build_object('km', rc.km_allowance_per_day, 'defaults', rc.km_uses_defaults) end));
    v_km := (q ->> 'km_per_day')::integer; v_kmdef := false;
  elsif a -> 'km' ->> 'source' = src then
    v_km := (a -> 'km' -> 'before' ->> 'km')::integer; v_kmdef := coalesce((a -> 'km' -> 'before' ->> 'defaults')::boolean, rc.km_uses_defaults); a := a - 'km';
  end if;
  if rc.deposit_cents is not distinct from v_dep and rc.km_allowance_per_day is not distinct from v_km and rc.km_uses_defaults is not distinct from v_kmdef
     and coalesce(rc.auto_defaults, '{}'::jsonb) = a then return; end if;
  update rate_cards set deposit_cents = v_dep, km_allowance_per_day = v_km, km_uses_defaults = v_kmdef, auto_defaults = a where id = rc.id;
end $$;

alter function app.partner_rates_apply(uuid, uuid) rename to partner_rates_apply_pre6433;
create function app.partner_rates_apply(p_vehicle uuid, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := app.partner_rates_apply_pre6433(p_vehicle, p_by);
begin
  perform app.partner_requirements_apply(p_vehicle);
  return v_id;
end $$;
select pg_temp.copy_grants('app.partner_rates_apply(uuid, uuid)'::regprocedure, 'app.partner_rates_apply_pre6433(uuid, uuid)'::regprocedure);

-- Admin sets the rules for a partner (vehicle_id empty) or one of its cars. An empty field: the partner's (or none).
create function app.partner_requirements_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners;
  v_vehicle uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_docs text[];
  v_age integer := nullif(p ->> 'min_age', '')::integer;
  v_years integer := nullif(p ->> 'min_licence_years', '')::integer;
  v_km integer := nullif(p ->> 'km_per_day', '')::integer;
  v_dep bigint := app.partner_cents(p, 'deposit_cents');
  v_area text := nullif(btrim(coalesce(p ->> 'area', '')), '');
  v_cancel text := nullif(btrim(coalesce(p ->> 'cancellation', '')), '');
  q partner_requirements;
  c record;
begin
  perform app.assert_admin(p_by);
  select * into pr from partners where id = nullif(p ->> 'partner_id', '')::uuid;
  if pr.id is null and v_vehicle is not null then select x.* into pr from partners x join vehicles v on v.partner_id = x.id where v.id = v_vehicle; end if;
  if pr.id is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
  if v_vehicle is not null then perform app.partner_car_of(pr.id, v_vehicle); end if;
  if v_age is not null and v_age not between 18 and 99 then raise exception 'The minimum age is 18 to 99' using errcode = '22023'; end if;
  if v_years is not null and v_years not between 0 and 50 then raise exception 'Licence years are 0 to 50' using errcode = '22023'; end if;
  if v_km is not null and v_km not between 50 and 5000 then raise exception 'Kilometres a day are 50 to 5,000' using errcode = '22023'; end if;
  if v_dep is not null and v_dep not between 0 and 10000000 then raise exception 'The deposit is $0 to $100,000' using errcode = '22023'; end if;
  if char_length(coalesce(v_area, '')) > 500 or char_length(coalesce(v_cancel, '')) > 1000 then raise exception 'The area or cancellation text is too long' using errcode = '22023'; end if;
  v_docs := coalesce((select array_agg(btrim(x)) from regexp_split_to_table(coalesce(p ->> 'extra_documents', ''), E'\\s*(\\n|;)\\s*') x where btrim(x) <> ''), '{}');
  if cardinality(v_docs) > 10 or exists (select 1 from unnest(v_docs) d where char_length(d) > 120) then raise exception 'List up to 10 documents, one a line' using errcode = '22023'; end if;
  if v_vehicle is null then
    select * into q from partner_requirements where partner_id = pr.id and vehicle_id is null for update;
  else
    select * into q from partner_requirements where vehicle_id = v_vehicle for update;
  end if;
  if q.id is null then
    insert into partner_requirements (partner_id, vehicle_id, min_age, min_licence_years, deposit_cents, km_per_day, area, extra_documents, cancellation, updated_by)
    values (pr.id, v_vehicle, v_age, v_years, v_dep, v_km, v_area, v_docs, v_cancel, p_by) returning * into q;
  else
    update partner_requirements set min_age = v_age, min_licence_years = v_years, deposit_cents = v_dep, km_per_day = v_km, area = v_area, extra_documents = v_docs,
           cancellation = v_cancel, updated_by = p_by where id = q.id returning * into q;
  end if;
  -- every car the change reaches gets the deposit and kilometres on its rate card now
  for c in select v.id from vehicles v where v.partner_id = pr.id and (v_vehicle is null or v.id = v_vehicle) and v.retired_at is null loop
    perform app.partner_requirements_apply(c.id);
  end loop;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_requirements_save', 'partners', pr.id::text, to_jsonb(q));
  return to_jsonb(q);
end $$;

create function app.partner_requirements_clear(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_vehicle uuid := nullif(p ->> 'vehicle_id', '')::uuid;
begin
  perform app.assert_admin(p_by);
  if v_vehicle is null then raise exception 'Choose the car whose own rules to remove' using errcode = '22023'; end if;
  delete from partner_requirements where vehicle_id = v_vehicle;
  perform app.partner_requirements_apply(v_vehicle);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'partner_requirements_clear', 'vehicles', v_vehicle::text, '{}'::jsonb);
  return jsonb_build_object('vehicle_id', v_vehicle, 'cleared', true);
end $$;

-- every driver on a partner car meets its minimum age (the same refusal as the company's own age rules)
create function app.partner_driver_age_check() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  q jsonb;
  v_age integer;
begin
  select * into b from bookings where id = new.booking_id;
  if b.id is null or b.booking_type = 'owner' then return new; end if;
  -- only before the car goes out: a driver on a booking already on rent or finished can still be corrected
  if b.status not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') then return new; end if;
  q := app.partner_requirements_for(b.vehicle_id);
  if q is null or not (q ? 'min_age') then return new; end if;
  v_age := coalesce(new.age_at_pickup, case when new.date_of_birth is not null then app.age_on(new.date_of_birth, app.local_date(b.pickup_at)) end);
  if v_age is not null and v_age < (q ->> 'min_age')::integer then
    raise exception 'This car''s owner rents it only to drivers % or older: choose another car', q ->> 'min_age' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger booking_drivers_partner_age before insert or update of date_of_birth, age_at_pickup on booking_drivers
  for each row execute function app.partner_driver_age_check();

-- a confirmed booking on a partner car whose rules need a person to check something: a To do
create function app.partner_booking_confirmed() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare q jsonb;
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') and new.booking_type <> 'owner' then
    q := app.partner_requirements_for(new.vehicle_id);
    if q is not null and (q ? 'min_licence_years' or q ? 'extra_documents') then
      perform app.raise_task(p_type => 'partner_requirements_check', p_queue => 'cs', p_booking => new.id, p_vehicle => new.vehicle_id,
        p_title => format('%s: check the partner''s rules before pickup', new.booking_number),
        p_detail => concat_ws(' ', case when q ? 'min_licence_years' then format('Every driver licensed %s years or more (check the licence history).', q ->> 'min_licence_years') end,
                                   case when q ? 'extra_documents' then 'Documents to collect: ' || (select string_agg(x, '; ') from jsonb_array_elements_text(q -> 'extra_documents') x) || '.' end),
        p_dedupe => 'partner-rules:' || new.id);
    end if;
  end if;
  return new;
end $$;
create trigger bookings_partner_rules after insert or update of status on bookings for each row execute function app.partner_booking_confirmed();

-- ================================================================ 7. availability: the partner blocks dates
create function app.partner_portal_block(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  v vehicles := app.partner_car_of(pr.id, nullif(p ->> 'vehicle_id', '')::uuid);
  v_from date := nullif(p ->> 'starts_on', '')::date;
  v_to date := nullif(p ->> 'ends_on', '')::date;
  v_s timestamptz; v_e timestamptz;
  v_clash text;
  v_id uuid;
begin
  if v_from is null or v_to is null then raise exception 'Choose the first and the last day' using errcode = '22023'; end if;
  if v_to < v_from then raise exception 'The last day is on or after the first' using errcode = '22023'; end if;
  if v_from < app.today() then raise exception 'Choose days from today on' using errcode = '22023'; end if;
  if v_to > app.today() + 730 then raise exception 'Block at most two years ahead' using errcode = '22023'; end if;
  v_s := app.local_midnight(v_from); v_e := app.local_midnight(v_to + 1);
  select string_agg(b.booking_number, ', ') into v_clash from bookings b
   where b.vehicle_id = v.id and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
     and b.pickup_at < v_e and b.return_at > v_s and not coalesce(b.is_placeholder, false);
  if v_clash is not null then raise exception 'The car is booked on those days (%): call CarmaCars to change a booking', v_clash using errcode = '23514'; end if;
  insert into vehicle_calendar_blocks (vehicle_id, reason, starts_at, ends_at, note, created_by, source)
  values (v.id, 'owner_unavailable', v_s, v_e, coalesce(nullif(btrim(coalesce(p ->> 'note', '')), ''), 'Blocked by the partner'), p_by, 'partner') returning id into v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_block_add', 'vehicle_calendar_blocks', v_id::text, jsonb_build_object('vehicle_id', v.id, 'starts_on', v_from, 'ends_on', v_to));
  return jsonb_build_object('id', v_id, 'vehicle_id', v.id, 'starts_at', v_s, 'ends_at', v_e);
end $$;

create function app.partner_portal_unblock(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  k vehicle_calendar_blocks;
begin
  select k2.* into k from vehicle_calendar_blocks k2 join vehicles v on v.id = k2.vehicle_id
   where k2.id = nullif(p ->> 'id', '')::uuid and v.partner_id = pr.id and k2.source = 'partner' and k2.removed_at is null for update of k2;
  if k.id is null then raise exception 'Only the dates you blocked can be opened here' using errcode = 'P0002'; end if;
  update vehicle_calendar_blocks set removed_at = now(), removed_by = p_by, removed_reason = 'Opened by the partner' where id = k.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'partner_block_remove', 'vehicle_calendar_blocks', k.id::text, '{}'::jsonb);
  return jsonb_build_object('id', k.id, 'removed', true);
end $$;

-- ================================================================ 8. insurance policies
create function app.partner_policy_row(x partner_policies) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', x.id, 'vehicle_id', x.vehicle_id, 'vehicle', case when x.vehicle_id is not null then app.vehicle_name(x.vehicle_id) end,
    'holder', x.holder, 'insurer', x.insurer, 'policy_number', x.policy_number, 'starts_on', x.starts_on, 'ends_on', x.ends_on, 'coverage', x.coverage,
    'liability_limit_cents', x.liability_limit_cents, 'deductible_cents', x.deductible_cents, 'covers_renters', x.covers_renters, 'document_id', x.document_id,
    'verified', x.verified_at is not null, 'verified_at', x.verified_at, 'created_at', x.created_at,
    'state', case when x.ends_on < app.today() then 'expired' when x.ends_on <= app.today() + (app.settings()).partner_insurance_warn_days then 'expiring' else 'current' end)
$$;

-- The partner-wide verified policy that runs longest is the partner's summary (partners.insurance_*: the agreement, the old screens);
-- a verified policy that covers renters marks its cars insurance included (option 4: no personal policy needed).
create function app.partner_policy_sync(p_partner uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x partner_policies;
begin
  select * into x from partner_policies where partner_id = p_partner and vehicle_id is null and removed_at is null and verified_at is not null order by ends_on desc limit 1;
  if x.id is not null then
    update partners set insurance_company = x.insurer, insurance_policy = x.policy_number, insurance_expiry = x.ends_on,
           insurance_document_id = coalesce(x.document_id, insurance_document_id)
     where id = p_partner and (insurance_company, insurance_policy, insurance_expiry) is distinct from (x.insurer, x.policy_number, x.ends_on);
  end if;
  -- the flag a policy set (marked in auto_defaults) comes off again when no verified, current policy covers renters; a car an
  -- Admin marked insurance included by hand keeps it
  update vehicles v set insurance_included = true, auto_defaults = v.auto_defaults || '{"insurance_included_by_policy": true}'::jsonb
   where v.partner_id = p_partner and v.retired_at is null and not v.insurance_included
     and coalesce((app.partner_policy_for(v.id) ->> 'covers_renters')::boolean, false) and not coalesce((app.partner_policy_for(v.id) ->> 'expired')::boolean, true);
  update vehicles v set insurance_included = false, auto_defaults = v.auto_defaults - 'insurance_included_by_policy'
   where v.partner_id = p_partner and v.insurance_included and coalesce((v.auto_defaults ->> 'insurance_included_by_policy')::boolean, false)
     and not (coalesce((app.partner_policy_for(v.id) ->> 'covers_renters')::boolean, false) and not coalesce((app.partner_policy_for(v.id) ->> 'expired')::boolean, true));
end $$;

-- Admin (verified at once) or the partner (waits for Admin) adds or changes a policy. document: {path, sha256, mime} once uploaded.
create function app.partner_policy_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_admin boolean := app.user_is_admin(p_by) or coalesce(current_setting('app.staff_view', true), '') = p_by::text;
  pr partners;
  x partner_policies;
  v_vehicle uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_doc uuid;
  v_task uuid;
  v_ends date := nullif(p ->> 'ends_on', '')::date;
  v_starts date := nullif(p ->> 'starts_on', '')::date;
begin
  if v_admin then
    select * into pr from partners where id = nullif(p ->> 'partner_id', '')::uuid;
    if pr.id is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
  else
    pr := app.partner_assert(p_by);
  end if;
  if nullif(p ->> 'id', '') is not null then
    select * into x from partner_policies where id = (p ->> 'id')::uuid and partner_id = pr.id and removed_at is null for update;
    if x.id is null then raise exception 'Policy not found' using errcode = 'P0002'; end if;
  end if;
  if v_vehicle is not null then perform app.partner_car_of(pr.id, v_vehicle); end if;
  if nullif(btrim(coalesce(p ->> 'insurer', '')), '') is null or nullif(btrim(coalesce(p ->> 'policy_number', '')), '') is null then
    raise exception 'Enter the insurer and the policy number' using errcode = '22023';
  end if;
  if v_ends is null then raise exception 'Enter the date the policy ends' using errcode = '22023'; end if;
  if v_starts is not null and v_starts > v_ends then raise exception 'The policy starts before it ends' using errcode = '22023'; end if;
  if nullif(p #>> '{document,path}', '') is not null then
    if lower(coalesce(p #>> '{document,sha256}', '')) !~ '^[0-9a-f]{64}$' or (p #>> '{document,path}') !~ ('^partners/' || pr.id || '/') then
      raise exception 'The certificate did not upload: choose it again' using errcode = '22023';
    end if;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, owner_id, vehicle_id, uploaded_by)
    values ('partner_insurance'::document_kind, 'Insurance certificate, ' || pr.business_name, 'documents', p #>> '{document,path}',
            coalesce(nullif(p #>> '{document,mime}', ''), 'application/pdf'), lower(p #>> '{document,sha256}'), pr.owner_id, v_vehicle, p_by)
    returning id into v_doc;
  end if;
  if x.id is null then
    insert into partner_policies (partner_id, vehicle_id, holder, insurer, policy_number, starts_on, ends_on, coverage, liability_limit_cents, deductible_cents,
                                  covers_renters, document_id, added_by, verified_by, verified_at)
    values (pr.id, v_vehicle, coalesce(nullif(btrim(coalesce(p ->> 'holder', '')), ''), coalesce(pr.legal_name, pr.business_name)), btrim(p ->> 'insurer'), btrim(p ->> 'policy_number'),
            v_starts, v_ends, nullif(btrim(coalesce(p ->> 'coverage', '')), ''), app.partner_cents(p, 'liability_limit_cents'), app.partner_cents(p, 'deductible_cents'),
            coalesce((p ->> 'covers_renters')::boolean, false), v_doc, p_by, case when v_admin then p_by end, case when v_admin then now() end)
    returning * into x;
  else
    update partner_policies set vehicle_id = v_vehicle, holder = coalesce(nullif(btrim(coalesce(p ->> 'holder', '')), ''), holder), insurer = btrim(p ->> 'insurer'),
           policy_number = btrim(p ->> 'policy_number'), starts_on = v_starts, ends_on = v_ends, coverage = nullif(btrim(coalesce(p ->> 'coverage', '')), ''),
           liability_limit_cents = app.partner_cents(p, 'liability_limit_cents'), deductible_cents = app.partner_cents(p, 'deductible_cents'),
           covers_renters = coalesce((p ->> 'covers_renters')::boolean, covers_renters), document_id = coalesce(v_doc, document_id),
           verified_by = case when v_admin then p_by end, verified_at = case when v_admin then now() end
     where id = x.id returning * into x;
  end if;
  if v_admin then
    update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Policy verified' where id = x.task_id and status in ('open', 'in_progress', 'waiting');
    perform app.partner_policy_sync(pr.id);
  else
    v_task := app.raise_task(p_type => 'partner_policy_review', p_queue => 'admin',
      p_title => format('%s sent insurance: verify it', pr.business_name),
      p_detail => format('%s policy %s, ends %s%s. Check the certificate, then verify it on the partner''s page.', x.insurer, x.policy_number, app.fmt_day(x.ends_on),
                         case when x.vehicle_id is not null then ', for the ' || app.vehicle_name(x.vehicle_id) else ', for all its cars' end),
      p_owner => pr.owner_id, p_related_table => 'partner_policies', p_related_id => x.id, p_dedupe => 'partner-policy:' || x.id || ':' || x.updated_at);
    update partner_policies set task_id = v_task where id = x.id returning * into x;
    perform app.partner_notify_admins('partner_policy_sent', format('%s sent insurance', pr.business_name), format('%s policy %s: verify it.', x.insurer, x.policy_number),
      '/admin/partners/' || pr.id, 'partner_policy', x.id, 'partner-policy:' || x.id || ':' || x.updated_at);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_policy_save', 'partner_policies', x.id::text, app.partner_policy_row(x) - 'vehicle');
  return app.partner_policy_row(x);
end $$;

create function app.partner_policy_verify(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x partner_policies;
begin
  perform app.assert_admin(p_by);
  select * into x from partner_policies where id = nullif(p ->> 'id', '')::uuid and removed_at is null for update;
  if x.id is null then raise exception 'Policy not found' using errcode = 'P0002'; end if;
  update partner_policies set verified_at = now(), verified_by = p_by where id = x.id returning * into x;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Policy verified' where id = x.task_id and status in ('open', 'in_progress', 'waiting');
  perform app.partner_policy_sync(x.partner_id);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'partner_policy_verify', 'partner_policies', x.id::text, '{}'::jsonb);
  return app.partner_policy_row(x);
end $$;

create function app.partner_policy_remove(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x partner_policies;
begin
  perform app.assert_admin(p_by);
  if nullif(btrim(coalesce(p ->> 'reason', '')), '') is null then raise exception 'Say why the policy is removed' using errcode = '22023'; end if;
  select * into x from partner_policies where id = nullif(p ->> 'id', '')::uuid and removed_at is null for update;
  if x.id is null then raise exception 'Policy not found' using errcode = 'P0002'; end if;
  update partner_policies set removed_at = now(), removed_by = p_by where id = x.id returning * into x;
  perform app.partner_policy_sync(x.partner_id);
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Policy removed' where id = x.task_id and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'partner_policy_remove', 'partner_policies', x.id::text, jsonb_build_object('reason', p ->> 'reason'));
  return jsonb_build_object('id', x.id, 'removed', true);
end $$;

-- The daily check (0049's, called by app.notify_daily_checks): a partner with policies on file is warned per policy (Admin To do,
-- the partner's email and portal alert); a partner without any keeps 0049's reminder on its summary expiry.
create or replace function app.partner_insurance_check(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := app.local_date(p_now);
  v_warn integer := (app.settings(v_today)).partner_insurance_warn_days;
  r record;
  x record;
  v_key text;
  v_n integer := 0;
begin
  -- a policy that ended takes off the insurance included it set on the partner's cars
  for r in select distinct pp.partner_id from partner_policies pp where pp.removed_at is null loop
    perform app.partner_policy_sync(r.partner_id);
  end loop;
  for x in select pp.*, p.business_name, p.owner_id from partner_policies pp join partners p on p.id = pp.partner_id
            where p.status = 'active' and pp.removed_at is null and pp.verified_at is not null and pp.ends_on <= v_today + v_warn
              -- a newer verified policy of the same scope that runs past it replaces it
              and not exists (select 1 from partner_policies n where n.partner_id = pp.partner_id and n.vehicle_id is not distinct from pp.vehicle_id and n.id <> pp.id
                                and n.removed_at is null and n.verified_at is not null and n.ends_on > v_today + v_warn)
              and exists (select 1 from vehicles v where v.partner_id = p.id and v.retired_at is null and v.status not in ('exited', 'declined')
                            and (pp.vehicle_id is null or v.id = pp.vehicle_id)) loop
    v_key := 'partner_policy:' || x.id || ':' || x.ends_on;
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);
    perform app.raise_task(p_type => 'partner_insurance', p_queue => 'admin', p_priority => case when x.ends_on < v_today then 'high' else 'normal' end,
      p_title => case when x.ends_on < v_today then format('%s''s policy %s expired %s: get the new certificate', x.business_name, x.policy_number, app.fmt_day(x.ends_on))
                      else format('%s''s policy %s expires %s: ask for the renewal', x.business_name, x.policy_number, app.fmt_day(x.ends_on)) end,
      p_detail => 'The partner was emailed too. Record the renewed policy on the partner''s page (Admin > Partners) and verify it.',
      p_owner => x.owner_id, p_vehicle => x.vehicle_id, p_related_table => 'partners', p_related_id => x.partner_id, p_dedupe => v_key,
      p_due_at => app.local_midnight(least(x.ends_on, v_today + 7)));
    perform app.partner_notify((select p from partners p where p.id = x.partner_id), 'partner_insurance_expiring',
      case when x.ends_on < v_today then 'Your insurance policy has expired' else 'Your insurance policy expires soon' end,
      format('%s policy %s ends %s. Send the renewal in the partner portal.', x.insurer, x.policy_number, app.fmt_day(x.ends_on)),
      '/owner/partner?tab=rules', 'partner_policy', x.id, v_key,
      jsonb_build_object('insurer', x.insurer, 'policy_number', x.policy_number, 'ends_on', app.fmt_day(x.ends_on),
                         'scope', case when x.vehicle_id is null then 'all your cars' else 'the ' || app.vehicle_name(x.vehicle_id) end,
                         'expired', case when x.ends_on < v_today then 'yes' else '' end));
    v_n := v_n + 1;
  end loop;
  for r in select p.id, p.business_name, p.insurance_expiry, p.insurance_company, p.owner_id
             from partners p
            where p.status = 'active'
              and not exists (select 1 from partner_policies pp where pp.partner_id = p.id and pp.removed_at is null)
              and exists (select 1 from vehicles v where v.partner_id = p.id and v.retired_at is null and v.status not in ('exited', 'declined'))
              and (p.insurance_expiry is null or p.insurance_expiry <= v_today + v_warn) loop
    v_key := 'partner_insurance:' || r.id || ':' || coalesce(r.insurance_expiry::text, 'none');
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);
    perform app.raise_task(p_type => 'partner_insurance', p_queue => 'admin', p_priority => case when r.insurance_expiry is null or r.insurance_expiry < v_today then 'high' else 'normal' end,
      p_title => case when r.insurance_expiry is null then format('Ask %s for their insurance: no expiry on file', r.business_name)
                      when r.insurance_expiry < v_today then format('%s''s insurance expired %s: get the new certificate', r.business_name, app.fmt_day(r.insurance_expiry))
                      else format('%s''s insurance expires %s: ask for the renewal', r.business_name, app.fmt_day(r.insurance_expiry)) end,
      p_detail => 'Partner rental companies insure their own cars. Record the policy on the partner''s page (Admin > Partners, Insurance) with its certificate.',
      p_owner => r.owner_id, p_related_table => 'partners', p_related_id => r.id, p_dedupe => v_key,
      p_due_at => app.local_midnight(coalesce(least(r.insurance_expiry, v_today + 7), v_today + 1)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ================================================================ 9. the partner's side of each booking's agreement
create function app.partner_booking_agreement_rows(p_partner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'booking_number', b.booking_number, 'booking_status', b.status, 'vehicle', app.vehicle_name(b.vehicle_id),
      'pickup_at', b.pickup_at, 'return_at', b.return_at, 'title', a.title, 'status', a.status, 'renter_signed_at', a.renter_signed_at,
      'partner_signed_at', a.partner_signed_at, 'partner_signer_name', a.partner_signer_name,
      'document_id', coalesce(a.signed_document_id, a.document_id), 'document_sha256', coalesce(a.signed_sha256, a.document_sha256),
      'can_sign', a.status in ('signed', 'completed') and a.partner_signed_at is null) order by b.pickup_at desc), '[]'::jsonb)
    from booking_partner_agreements a
    join bookings b on b.id = a.booking_id
    join vehicles v on v.id = b.vehicle_id
   where v.partner_id = p_partner and a.status <> 'superseded'
$$;

create function app.partner_portal_sign(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr partners := app.partner_assert(p_by);
  a booking_partner_agreements;
  v_sha text;
  v_doc uuid;
  v_req uuid;
  v_rec uuid;
  v_drawn text := nullif(btrim(coalesce(p ->> 'drawn_signature', '')), '');
  v_name text := nullif(btrim(coalesce(p ->> 'signer_name', '')), '');
  s esign_sessions;
begin
  select a2.* into a from booking_partner_agreements a2 join bookings b on b.id = a2.booking_id join vehicles v on v.id = b.vehicle_id
   where a2.id = nullif(p ->> 'id', '')::uuid and v.partner_id = pr.id for update of a2;
  if a.id is null then raise exception 'Agreement not found' using errcode = 'P0002'; end if;
  if a.status not in ('signed', 'completed') then raise exception 'The renter has not signed this agreement yet' using errcode = '23514'; end if;
  if a.partner_signed_at is not null then raise exception 'You already signed this agreement' using errcode = '23514'; end if;
  v_sha := coalesce(a.signed_sha256, a.document_sha256);
  v_doc := coalesce(a.signed_document_id, a.document_id);
  if lower(coalesce(p ->> 'document_sha256', '')) <> v_sha then raise exception 'The document changed after it was opened: reload and sign the current version' using errcode = '23514'; end if;
  -- REQ-334 rule: every e-sign flow makes the signer draw their signature (the signing session stores it: its storage path)
  if v_drawn is null or v_drawn !~ '^[A-Za-z0-9_./-]+$' or char_length(v_drawn) not between 5 and 300 then raise exception 'Draw your signature' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p ->> 'consent_text', '')), '') is null then raise exception 'The statement you agree to is recorded with the signature' using errcode = '22023'; end if;
  -- the signing session (code, reading, consents, the drawn signature) covers this agreement and this fingerprint, as every portal signature
  s := app.esign_ready_doc('documents', p_by, 'partner_booking', a.id::text, v_sha);
  if coalesce((app.settings()).esign_strict, true) then
    if s.id is null then raise exception '%', app.esign_documents_incomplete_message() using errcode = '23514'; end if;
    perform app.esign_signature_matches(s, v_drawn, null);
  end if;
  if s.id is not null then v_name := coalesce(s.full_name, s.signer_name, v_name); end if;
  if v_name is null or char_length(v_name) < 2 then raise exception 'Enter your full name' using errcode = '22023'; end if;
  insert into signature_requests (document_id, provider, status, sent_at, completed_at, created_by) values (v_doc, 'builtin', 'completed', now(), now(), p_by) returning id into v_req;
  insert into signature_records (signature_request_id, signer_role, signer_user_id, signer_name, signer_title, signer_email, status, signed_at, method,
                                 ip_address, user_agent, provider_signature, typed_name, consent_text, document_sha256)
  values (v_req, 'partner', p_by, v_name, 'for ' || coalesce(pr.legal_name, pr.business_name), pr.email, 'signed', now(), 'drawn',
          nullif(p ->> 'ip', '')::inet, left(nullif(p ->> 'user_agent', ''), 500), v_drawn, v_name, p ->> 'consent_text', v_sha)
  returning id into v_rec;
  update booking_partner_agreements set partner_signed_at = now(), partner_signer_name = v_name, partner_record_id = v_rec where id = a.id;
  if s.id is not null then perform app.esign_mark(s.id, array['partner_booking:' || a.id::text], v_rec, nullif(p ->> 'ip', '')::inet, p ->> 'user_agent'); end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'partner_booking_sign', 'booking_partner_agreements', a.id::text, jsonb_build_object('signature_record_id', v_rec, 'document_sha256', v_sha));
  return jsonb_build_object('id', a.id, 'partner_signed_at', now(), 'signature_record_id', v_rec);
end $$;

-- the signing session (the same steps as every portal signature, 0193): a booking agreement of the partner's own car, its SHA-256
alter function app.esign_start_documents(jsonb) rename to esign_start_documents_pre6433;
create function app.esign_start_documents(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_docs jsonb := coalesce(p -> 'documents', '[]'::jsonb);
  v_ref uuid := nullif(p ->> 'signer_ref', '')::uuid;
  v_n integer;
  v_all integer;
  d jsonb;
  a booking_partner_agreements;
  pr partners;
  u users;
  s esign_sessions;
begin
  if coalesce(p ->> 'context', '') <> 'documents' or jsonb_typeof(v_docs) <> 'array' then return app.esign_start_documents_pre6433(p); end if;
  select count(*) filter (where x ->> 'kind' = 'partner_booking'), count(*) into v_n, v_all from jsonb_array_elements(v_docs) x;
  if v_n = 0 then return app.esign_start_documents_pre6433(p); end if;
  if v_n <> v_all then raise exception 'A booking agreement is signed on its own' using errcode = '22023'; end if;
  select * into u from users where id = v_ref;
  pr := app.partner_assert(v_ref);
  for d in select value from jsonb_array_elements(v_docs) loop
    select a2.* into a from booking_partner_agreements a2 join bookings b on b.id = a2.booking_id join vehicles v on v.id = b.vehicle_id
     where a2.id = nullif(d ->> 'ref', '')::uuid and v.partner_id = pr.id;
    if a.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
    if a.status not in ('signed', 'completed') then raise exception 'The renter has not signed this agreement yet' using errcode = '23514'; end if;
    if a.partner_signed_at is not null then raise exception 'You already signed this agreement' using errcode = '23514'; end if;
    if coalesce(a.signed_sha256, a.document_sha256) <> lower(btrim(coalesce(d ->> 'sha256', ''))) then
      raise exception 'The document changed after you opened it: reload and sign the current version' using errcode = '23514';
    end if;
  end loop;
  select * into s from esign_sessions where context = 'documents' and signer_ref = v_ref and method = 'remote' and signed_at is null
     and created_at > now() - interval '2 hours' and documents = v_docs
   order by created_at desc limit 1;
  if s.id is null then
    insert into esign_sessions (context, signer_ref, signer_role, signer_name, signer_user_id, owner_id, method, documents, email, mobile,
                                required_initials, required_consents, ip_address, user_agent)
    values ('documents', v_ref, 'partner', coalesce(pr.contact_name, u.full_name, pr.business_name), v_ref, pr.owner_id, 'remote', v_docs,
            coalesce(nullif(u.email, ''), nullif(pr.email, '')), coalesce(nullif(u.phone, ''), nullif(pr.phone, '')),
            '{}', array['esign', 'erecords'], nullif(p ->> 'ip', '')::inet, p ->> 'user_agent')
    returning * into s;
    insert into esign_events (session_id, kind, detail, ip_address, user_agent)
    values (s.id, 'started', jsonb_build_object('method', 'remote', 'documents', (select jsonb_agg(jsonb_build_object('title', y ->> 'title', 'sha256', y ->> 'sha256')) from jsonb_array_elements(v_docs) y)),
            nullif(p ->> 'ip', '')::inet, p ->> 'user_agent');
  end if;
  return app.esign_view(s.id);
end $$;
select pg_temp.copy_grants('app.esign_start_documents(jsonb)'::regprocedure, 'app.esign_start_documents_pre6433(jsonb)'::regprocedure);

-- the renter has signed a partner agreement: the partner is told it can sign its side
create function app.partner_agreement_renter_signed() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pr partners; b bookings;
begin
  if new.renter_signed_at is not null and old.renter_signed_at is null then
    select * into b from bookings where id = new.booking_id;
    select p.* into pr from partners p join vehicles v on v.partner_id = p.id where v.id = b.vehicle_id;
    if pr.id is not null then
      perform app.partner_notify(pr, 'partner_agreement_to_sign', format('%s: sign your side of the agreement', b.booking_number),
        format('The renter signed %s for the %s. Read it and sign your side in the partner portal.', new.title, app.vehicle_name(b.vehicle_id)),
        '/owner/partner?tab=agreements', 'booking_partner_agreement', new.id, 'partner-agreement-to-sign:' || new.id,
        jsonb_build_object('booking_number', b.booking_number, 'vehicle_name', app.vehicle_name(b.vehicle_id), 'agreement_title', new.title,
                           'pickup_on', app.fmt_day(app.local_date(b.pickup_at))));
    end if;
  end if;
  return new;
end $$;
create trigger booking_partner_agreements_partner_notice after update of renter_signed_at on booking_partner_agreements
  for each row execute function app.partner_agreement_renter_signed();

-- the partner opens its booking agreements and its policy certificates from the portal's document route
alter function app.owner_portal_documents(uuid) rename to owner_portal_documents_pre6433;
create function app.owner_portal_documents(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.owner_portal_documents_pre6433(p_by);
  pr partners := app.partner_of_user(p_by);
begin
  if pr.id is null then return v; end if;
  return coalesce(v, '[]'::jsonb) || coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'created_at', d.created_at))
    from documents d
   where d.purged_at is null and d.id in (
     select coalesce(a.signed_document_id, a.document_id) from booking_partner_agreements a join bookings b on b.id = a.booking_id join vehicles x on x.id = b.vehicle_id
      where x.partner_id = pr.id and a.status <> 'superseded'
     union select pp.document_id from partner_policies pp where pp.partner_id = pr.id and pp.removed_at is null and pp.document_id is not null)
     and not exists (select 1 from jsonb_array_elements(coalesce(v, '[]'::jsonb)) e where (e ->> 'id')::uuid = d.id)), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.owner_portal_documents(uuid)'::regprocedure, 'app.owner_portal_documents_pre6433(uuid)'::regprocedure);

-- ================================================================ 10. the partner portal's page and Admin's partner page
create function app.partner_desk(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare pr partners := app.partner_of_user(p_by);
begin
  if pr.id is null then raise exception 'Only a partner account opens this page' using errcode = '42501'; end if;
  return jsonb_build_object(
    'partner', jsonb_build_object('id', pr.id, 'business_name', pr.business_name, 'partner_number', pr.partner_number, 'status', pr.status),
    'warn_days', (app.settings()).partner_insurance_warn_days,
    'cars', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate, 'vin', v.vin, 'status', v.status,
        'review', case when v.retired_at is not null then 'retired' when v.status = 'declined' then 'declined' when v.status = 'onboarding' then 'in_review' else 'approved' end,
        'listed', exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.status = 'published'),
        'price_on_request', v.price_on_request,
        'base_cents', r.base_cents, 'multi_day_cents', r.multi_day_cents, 'long_term_cents', r.long_term_cents,
        'pending', (select jsonb_build_object('id', q.id, 'base_cents', q.base_cents, 'multi_day_cents', q.multi_day_cents, 'long_term_cents', q.long_term_cents, 'created_at', q.created_at)
                      from partner_price_requests q where q.vehicle_id = v.id and q.status = 'pending'),
        'rules', app.partner_requirements_for(v.id),
        'policy', app.partner_policy_for(v.id))
        order by v.retired_at nulls first, v.make, v.model, v.year)
      from vehicles v left join partner_rates r on r.vehicle_id = v.id
     where v.partner_id = pr.id and (v.retired_at is null or v.retired_at > now() - interval '90 days')), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
        select jsonb_build_object('id', q.id, 'vehicle_id', q.vehicle_id, 'vehicle', app.vehicle_name(q.vehicle_id), 'base_cents', q.base_cents, 'multi_day_cents', q.multi_day_cents,
          'long_term_cents', q.long_term_cents, 'note', q.note, 'status', q.status, 'decision_note', q.decision_note, 'created_at', q.created_at, 'decided_at', q.decided_at) x
          from partner_price_requests q where q.partner_id = pr.id order by q.created_at desc limit 50) s), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'vehicle_id', k.vehicle_id, 'vehicle', app.vehicle_name(k.vehicle_id), 'starts_at', k.starts_at,
        'ends_at', k.ends_at, 'note', case when k.source = 'partner' then k.note end, 'mine', k.source = 'partner', 'reason', k.reason) order by k.starts_at)
      from vehicle_calendar_blocks k join vehicles v on v.id = k.vehicle_id
     where v.partner_id = pr.id and k.removed_at is null and (k.ends_at is null or k.ends_at > now()) and k.reason in ('owner_unavailable', 'service', 'repair', 'admin')), '[]'::jsonb),
    'rules', (select to_jsonb(r) - 'id' - 'partner_id' - 'updated_by' - 'created_at' from partner_requirements r where r.partner_id = pr.id and r.vehicle_id is null),
    'policies', coalesce((select jsonb_agg(app.partner_policy_row(x) order by x.vehicle_id nulls first, x.ends_on desc) from partner_policies x where x.partner_id = pr.id and x.removed_at is null), '[]'::jsonb),
    'agreements', app.partner_booking_agreement_rows(pr.id));
end $$;

-- Admin's partner page gets the links, the requests, the rules, the policies, the cars in review, the blocks and the agreements
alter function app.partner_detail(uuid, uuid) rename to partner_detail_pre6433;
create function app.partner_detail(p_by uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d jsonb := app.partner_detail_pre6433(p_by, p_id);
begin
  if d is null then return d; end if;
  return d || jsonb_build_object(
    'invites', coalesce((select jsonb_agg(app.partner_invite_row(i) order by i.created_at desc) from partner_invites i where i.partner_id = p_id), '[]'::jsonb),
    'price_requests', coalesce((select jsonb_agg(x order by (x ->> 'pending') desc, (x ->> 'created_at') desc) from (
        select jsonb_build_object('id', q.id, 'vehicle_id', q.vehicle_id, 'vehicle', app.vehicle_name(q.vehicle_id), 'base_cents', q.base_cents, 'multi_day_cents', q.multi_day_cents,
          'long_term_cents', q.long_term_cents, 'note', q.note, 'status', q.status, 'pending', q.status = 'pending', 'upcharge_cents', q.upcharge_cents, 'decision_note', q.decision_note,
          'created_at', q.created_at, 'decided_at', q.decided_at,
          'current_base_cents', (select r.base_cents from partner_rates r where r.vehicle_id = q.vehicle_id),
          'discount_bps', app.partner_discount_bps(q.vehicle_id)) x
          from partner_price_requests q where q.partner_id = p_id order by q.created_at desc limit 60) s), '[]'::jsonb),
    'in_review', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate, 'vin', v.vin, 'created_at', v.created_at,
        'priced', exists (select 1 from partner_rates r where r.vehicle_id = v.id)) order by v.created_at)
      from vehicles v where v.partner_id = p_id and v.status = 'onboarding' and v.retired_at is null), '[]'::jsonb),
    'rules', (select to_jsonb(r) from partner_requirements r where r.partner_id = p_id and r.vehicle_id is null),
    'car_rules', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('vehicle', app.vehicle_name(r.vehicle_id)) order by r.created_at)
      from partner_requirements r where r.partner_id = p_id and r.vehicle_id is not null), '[]'::jsonb),
    'policies', coalesce((select jsonb_agg(app.partner_policy_row(x) order by x.verified_at nulls first, x.vehicle_id nulls first, x.ends_on desc)
      from partner_policies x where x.partner_id = p_id and x.removed_at is null), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'vehicle', app.vehicle_name(k.vehicle_id), 'starts_at', k.starts_at, 'ends_at', k.ends_at, 'note', k.note) order by k.starts_at)
      from vehicle_calendar_blocks k join vehicles v on v.id = k.vehicle_id
     where v.partner_id = p_id and k.source = 'partner' and k.removed_at is null and (k.ends_at is null or k.ends_at > now())), '[]'::jsonb),
    'booking_agreements', app.partner_booking_agreement_rows(p_id));
end $$;
select pg_temp.copy_grants('app.partner_detail(uuid, uuid)'::regprocedure, 'app.partner_detail_pre6433(uuid, uuid)'::regprocedure);

-- ================================================================ 11. the parties on the rental agreement, receipts and statements
alter function public.server_agreement_extra(uuid, uuid) rename to server_agreement_extra_pre6433;
create function public.server_agreement_extra(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := public.server_agreement_extra_pre6433(p_booking, p_by);
  q jsonb := app.booking_parties_renter(p_booking);
begin
  if v is null or q is null then return v; end if;
  return v || jsonb_build_object('parties', q, 'partner_rules', q -> 'rules');
end $$;
select pg_temp.copy_grants('public.server_agreement_extra(uuid, uuid)'::regprocedure, 'public.server_agreement_extra_pre6433(uuid, uuid)'::regprocedure);

alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre6433;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.pdf_facts_pre6433(p_kind, p_key, p_user);
  v_booking uuid;
  q jsonb;
begin
  if v is null or p_kind not in ('receipt', 'renter_statement') or nullif(v ->> 'booking_number', '') is null then return v; end if;
  select b.id into v_booking from bookings b where b.booking_number = v ->> 'booking_number';
  q := app.booking_parties_renter(v_booking);
  if q is null then return v; end if;
  return v || jsonb_build_object('parties', q);
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre6433(text, text, uuid)'::regprocedure);

-- ================================================================ 12. partner cars out of the investor and company numbers
-- patch_fn raises if the text is not found, so the rule can never quietly not apply
select pg_temp.patch_fn('app.townhall_slides_1505(date)'::regprocedure,
  'not coalesce(v.is_sample, false)', 'not coalesce(v.is_sample, false) and v.supply_type <> ''partner''');
select pg_temp.patch_fn('app.townhall_slides_pre1068(date)'::regprocedure,
  'and not coalesce(is_sample, false);', 'and not coalesce(is_sample, false) and supply_type <> ''partner'';');
select pg_temp.patch_fn('app.townhall_slides_pre1068(date)'::regprocedure,
  'and coalesce(is_sample, false) = false;', 'and coalesce(is_sample, false) = false and supply_type <> ''partner'';');
select pg_temp.patch_fn('app.finance_model_month(date)'::regprocedure,
  'where not ve.is_sample and ve.created_at < t1', 'where not ve.is_sample and ve.supply_type <> ''partner'' and ve.created_at < t1');

-- ================================================================ 13. the door and the website's calls
create or replace function app.partner_section_names() returns text[]
language sql immutable as $$
  select array['partners', 'partner', 'partner_save', 'partner_car_save', 'partner_billing_save', 'partner_pricing_save', 'partner_payout_verify',
               'partner_payout_account', 'partner_agreement_facts', 'partner_signup', 'chauffeur_vehicle_save', 'profit_cars', 'referral_partners', 'referral_partner',
               'referral_earnings', 'referral_partner_save', 'referral_partner_decide', 'referral_partner_credit', 'referral_partner_payout', 'referral_partner_link_new',
               'referral_earning_approve', 'referral_earning_reverse', 'partner_invoices', 'partner_invoice_car', 'partner_invoice_pay', 'partner_invoice_send',
               'partner_invoice_void',
               -- 6433
               'partner_invite_create', 'partner_invite_revoke', 'partner_price_decide', 'partner_car_review', 'partner_requirements_save', 'partner_requirements_clear',
               'partner_policy_save', 'partner_policy_verify', 'partner_policy_remove']
$$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6433;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
  v jsonb;
  v_fin boolean;
begin
  if p_call in ('ops_do', 'admin_do') and p_name in ('partner_invite_create', 'partner_invite_revoke', 'partner_price_decide', 'partner_car_review', 'partner_requirements_save',
                                                     'partner_requirements_clear', 'partner_policy_save', 'partner_policy_verify', 'partner_policy_remove')
     or p_call in ('ops_read', 'admin_read') and p_name = 'booking_parties' then
    perform app.door_begin(p_user, p_aal);
    if p_name = 'booking_parties' then
      if not app.user_is_staff(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
      return app.booking_parties(coalesce(nullif(p_ ->> 'booking', '')::uuid, (select b.id from bookings b where b.booking_number = p_ ->> 'booking_number')))
             || jsonb_build_object('rules', app.partner_requirements_for((select b.vehicle_id from bookings b where b.id = nullif(p_ ->> 'booking', '')::uuid
                                                                                                        or b.booking_number = p_ ->> 'booking_number' limit 1)));
    end if;
    -- Finance has the Admin's actions in the Partners section (1061): delegated for this one call
    v_fin := not app.user_is_admin(p_user) and app.user_va_has(p_user, 'finance');
    if v_fin then perform app.va_delegate(p_user); perform app.staff_view(p_user); end if;
    v := case p_name
      when 'partner_invite_create' then app.partner_invite_create(p_user, p_)
      when 'partner_invite_revoke' then app.partner_invite_revoke(p_user, p_)
      when 'partner_price_decide' then app.partner_price_decide(p_user, p_)
      when 'partner_car_review' then app.partner_car_review(p_user, p_)
      when 'partner_requirements_save' then app.partner_requirements_save(p_user, p_)
      when 'partner_requirements_clear' then app.partner_requirements_clear(p_user, p_)
      when 'partner_policy_save' then app.partner_policy_save(p_user, p_)
      when 'partner_policy_verify' then app.partner_policy_verify(p_user, p_)
      else app.partner_policy_remove(p_user, p_) end;
    if v_fin then perform app.staff_view(null); perform set_config('app.door_va', '', true); end if;
    return v;
  end if;
  return app.door_pre6433(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6433(uuid, text, text, text, jsonb)'::regprocedure);

-- the website's calls (service role only): the partner portal, the invite page, the public car page and the renter's booking
create function public.server_partner_desk(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.partner_desk(p_by) $$;
create function public.server_partner_portal(p_by uuid, p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return case p_action
    when 'car_add' then app.partner_portal_car_add(p_by, coalesce(p, '{}'::jsonb))
    when 'cars_import' then app.partner_portal_cars_import(p_by, coalesce(p, '{}'::jsonb))
    when 'price' then app.partner_portal_price(p_by, coalesce(p, '{}'::jsonb))
    when 'price_withdraw' then app.partner_portal_price_withdraw(p_by, coalesce(p, '{}'::jsonb))
    when 'block' then app.partner_portal_block(p_by, coalesce(p, '{}'::jsonb))
    when 'unblock' then app.partner_portal_unblock(p_by, coalesce(p, '{}'::jsonb))
    when 'policy' then app.partner_policy_save(p_by, coalesce(p, '{}'::jsonb) - 'partner_id')
    when 'sign' then app.partner_portal_sign(p_by, coalesce(p, '{}'::jsonb))
    else null end;
end $$;
create function public.server_partner_invite_peek(p_token text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.partner_invite_peek(p_token) $$;
create function public.server_partner_invite_claim(p_token text, p jsonb, p_ip text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.partner_invite_claim(p_token, p, p_ip) $$;
create function public.server_partner_invite_done(p_token text, p_user uuid) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.partner_invite_done(p_token, p_user) $$;
-- what a renter is told about a partner car: its rules (only on a partner car that has some) and whose car it is
create function public.server_car_partner_facts(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when v.supply_type = 'partner' then jsonb_build_object('rules', app.partner_requirements_for(v.id),
           'owner_name', coalesce(pr.legal_name, pr.business_name), 'contracting_party', app.doc_company() ->> 'legal_name',
           'insured_by_owner', coalesce((app.partner_policy_for(v.id) ->> 'covers_renters')::boolean, false) or v.insurance_included) end
    from vehicles v left join partners pr on pr.id = v.partner_id where v.id = p_vehicle
$$;
create function public.server_booking_parties(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not (coalesce(app.is_booking_renter(p_booking, p_by), false) or app.user_is_staff(p_by)) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  -- the renter sees the insurer and whose policy, never its number or limits
  return app.booking_parties_renter(p_booking);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname = any (array['partner_upcharge_cents', 'partner_of_user', 'partner_assert', 'partner_car_of', 'partner_requirements_for',
                    'partner_policy_for', 'booking_parties', 'booking_parties_renter', 'partner_invite_row', 'partner_invite_create', 'partner_invite_revoke', 'partner_invite_find', 'partner_invite_peek',
                    'partner_invite_claim', 'partner_invite_done', 'partner_notify_admins', 'partner_notify', 'partner_cents', 'partner_price_request_add', 'partner_portal_price',
                    'partner_portal_price_withdraw', 'partner_car_add_one', 'partner_portal_car_add', 'partner_portal_cars_import', 'partner_price_decide', 'partner_car_review',
                    'partner_requirements_apply', 'partner_requirements_save',
                    'partner_requirements_clear', 'partner_driver_age_check', 'partner_booking_confirmed', 'partner_portal_block', 'partner_portal_unblock', 'partner_policy_row',
                    'partner_policy_sync', 'partner_policy_save', 'partner_policy_verify', 'partner_policy_remove', 'partner_booking_agreement_rows',
                    'partner_portal_sign', 'partner_agreement_renter_signed', 'esign_start_documents_pre6433', 'owner_portal_documents_pre6433', 'partner_desk', 'partner_detail_pre6433', 'pdf_facts_pre6433',
                    'door_pre6433']))
               or (n.nspname = 'public' and p.proname = any (array['server_partner_desk', 'server_partner_portal', 'server_partner_invite_peek', 'server_partner_invite_claim',
                    'server_partner_invite_done', 'server_car_partner_facts', 'server_booking_parties', 'server_agreement_extra_pre6433']))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ 14. the emails
insert into notification_link_paths (key, path) values ('owner_partner', '/owner/partner')
on conflict (key) do update set path = excluded.path;

-- the portal alerts that have no email (Admins' bell and the partner's bell)
insert into notification_catalogue (code, audience, also_sent_to, category, subject, preheader, has_email, priority, emitted_by, link_path) values
  ('partner_price_request', 'staff_admin', '{}'::text[], 'transactional', '{{company_name}} asks a new price', 'Approve or deny it on the partner''s page.', false, 3,
   'app.partner_price_request_add (6433): a partner asks a price for a car in the partner portal', null),
  ('partner_car_added', 'staff_admin', '{}'::text[], 'transactional', '{{company_name}} added a car', 'It waits for your review on the partner''s page.', false, 3,
   'app.partner_portal_car_add, app.partner_portal_cars_import (6433): a partner adds cars in the partner portal', null),
  ('partner_policy_sent', 'staff_admin', '{}'::text[], 'transactional', '{{company_name}} sent insurance', 'Verify it on the partner''s page.', false, 3,
   'app.partner_policy_save (6433): a partner sends an insurance policy in the partner portal', null),
  ('partner_car_reviewed', 'owner', '{}'::text[], 'transactional', 'Your car was reviewed', 'Approved or not accepted, with the reason.', false, 3,
   'app.partner_car_review (6433): an Admin approves or declines a car the partner added', null)
on conflict (code) do update set audience = excluded.audience, subject = excluded.subject, preheader = excluded.preheader, has_email = excluded.has_email,
  emitted_by = excluded.emitted_by;

-- CATALOGUE 6433 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('partner_invite', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'Your CarmaCars partner portal invite', 'Register {{company_name}} in about a minute.', 'Immediate', 'REQ-989 (6433): an Admin makes a partner invite link in Admin > Partners and gives an email address. The link works once and expires. No staff email address or phone number is in it (REQ-613).', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"company_name","type":"string"},{"name":"contact_email","type":"string","global":true},{"name":"expires_on","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"invite_url","type":"url"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/partner_invite.html', 'templates/partner_invite.txt'),
  ('partner_price_decided', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'Your price for the {{vehicle_name}}', 'Your price request was decided.', 'Immediate', 'REQ-989 (6433): an Admin approves or denies a price a partner asked for one of its cars (Admin > Partners). The portal alert goes out at the same moment.', null, '/owner/partner', '[{"name":"approved","type":"string"},{"name":"base_rate","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"decision_note","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"long_term_rate","type":"string"},{"name":"multi_day_rate","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/partner_price_decided.html', 'templates/partner_price_decided.txt'),
  ('partner_insurance_expiring', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'Your insurance policy {{policy_number}} ends {{ends_on}}', 'Send the renewal in the partner portal.', 'Daily check', 'REQ-989 (6433): the daily check finds a verified partner insurance policy that ends within the warning days (Program settings) or has ended, with no renewal on file. Once per policy and end date; Admin gets a To do.', null, '/owner/partner', '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"ends_on","type":"string"},{"name":"expired","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"insurer","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"policy_number","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"scope","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/partner_insurance_expiring.html', 'templates/partner_insurance_expiring.txt'),
  ('partner_agreement_to_sign', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', '{{booking_number}}: sign your side of the agreement', 'The renter signed your rental agreement.', 'Immediate', 'REQ-989 (6433): a renter signs the partner''s own rental agreement on a booking of the partner''s car. The partner reads it and signs its side in the portal.', null, '/owner/partner', '[{"name":"agreement_title","type":"string"},{"name":"booking_number","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"pickup_on","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/partner_agreement_to_sign.html', 'templates/partner_agreement_to_sign.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6433 END
update notification_catalogue set emitted_by = 'app.partner_invite_create (6433): an Admin makes a partner invite link with an email address in Admin > Partners'
 where code = 'partner_invite';
update notification_catalogue set emitted_by = 'app.partner_price_decide (6433): an Admin approves or denies a partner''s price request in Admin > Partners'
 where code = 'partner_price_decided';
update notification_catalogue set emitted_by = 'app.partner_insurance_check (6433): the daily check, a verified partner policy ends within the warning days'
 where code = 'partner_insurance_expiring';
update notification_catalogue set emitted_by = 'app.partner_agreement_renter_signed (6433): the renter signs the partner''s rental agreement on a booking'
 where code = 'partner_agreement_to_sign';
update notification_catalogue set no_text = true, hold_to_merge = false, priority = 2
 where code in ('partner_invite', 'partner_price_decided', 'partner_insurance_expiring', 'partner_agreement_to_sign');
