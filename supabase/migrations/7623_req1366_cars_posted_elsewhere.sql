-- 7623 (REQ-1366): a car a person posts on a partner site arrives here as a prospective owner's car, waiting
-- for the normal steps: Sales talks to the owner, the owner signs, an Admin approves the car. Nothing is published by this call.
--   cars:post                  a new scope of the Channel API (2304): off unless an Admin ticks it for a key
--   channel_posted_cars        one row per car and sending site: their reference, the lead it became, the words the owner agreed to
--   app.channel_car_post       takes the car once per reference (a repeat answers the same car) and makes the owner lead (submit_lead, 0022)
--   app.channel_car_status     received, in_review, live or closed: all the sending site ever learns
-- The owner must have agreed, on the sending site, that the car and their contact details come to us: refused without the words and the time.
set local check_function_bodies = off;

do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'channel_keys'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%availability:read%';
  if c is not null then execute format('alter table channel_keys drop constraint %I', c); end if;
end $$;
alter table channel_keys add constraint channel_keys_scopes_check check (
  cardinality(scopes) >= 1
  and scopes <@ array['availability:read', 'rates:read', 'bookings:create', 'bookings:cancel', 'cars:post', 'partner:availability', 'partner:leads']
  and (not (scopes && array['partner:availability', 'partner:leads']) or scopes <@ array['partner:availability', 'partner:leads']));
comment on constraint channel_keys_scopes_check on channel_keys is '7394 (REQ-1278), 7623 (REQ-1366): a key with a partner scope carries partner scopes only: it can never read listing prices, send a booking or send a car.';

create table channel_posted_cars (
  id           uuid primary key default gen_random_uuid(),
  partner_id   uuid not null references channel_partners (id) on delete cascade,
  ref          text not null check (ref ~ '^[A-Za-z0-9_-]{3,80}$'),
  lead_id      uuid references leads (id) on delete set null,
  car          jsonb not null,
  agreed_text  text not null check (length(btrim(agreed_text)) between 20 and 1000),
  agreed_at    timestamptz not null,
  created_at   timestamptz not null default now(),
  unique (partner_id, ref)
);
create index channel_posted_cars_lead_idx on channel_posted_cars (lead_id);
comment on table channel_posted_cars is 'Cars posted on a sending site (7623, REQ-1366): their reference, the owner lead it became here and the words the owner agreed to there.';
alter table channel_posted_cars enable row level security;
create policy admin_all on channel_posted_cars for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_channel_posted_cars after insert or update or delete on channel_posted_cars for each row execute function app.audit_row();
revoke all on channel_posted_cars from anon, authenticated;
grant select on channel_posted_cars to authenticated;
grant all on channel_posted_cars to service_role;

create function app.channel_car_state(l leads) returns text language sql immutable set search_path = public, app, pg_temp as $$
  -- a lead joined to the owner's earlier one stays 'received': the site must not learn that the person already has an enquiry
  -- here, or where it stands. A lead that is gone is closed.
  select case when l.id is null then 'closed' when l.merged_into is not null then 'received' else case coalesce(l.pipeline_stage, 'new') when 'car_onboarded' then 'live' when 'lost' then 'closed' when 'new' then 'received' else 'in_review' end end $$;

create function app.channel_car_status(p_pt channel_partners, p_ref text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x channel_posted_cars; l leads;
begin
  select * into x from channel_posted_cars where partner_id = p_pt.id and ref = p_ref;
  if x.id is null then raise exception 'We have no car with this ref from you' using errcode = '22023'; end if;
  select * into l from leads where id = x.lead_id;
  return jsonb_build_object('ref', x.ref, 'status', app.channel_car_state(l), 'received_at', x.created_at);
end $$;

create function app.channel_car_post(p_pt channel_partners, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref text := btrim(coalesce(p ->> 'ref', ''));
  v_title text := left(btrim(regexp_replace(coalesce(p ->> 'title', ''), '\s+', ' ', 'g')), 160); v_name text := left(btrim(coalesce(p -> 'owner' ->> 'name', '')), 120);
  v_agreed text := btrim(coalesce(p ->> 'agreed_text', '')); v_agreed_at timestamptz;
  v_car jsonb; v_lead jsonb; v_id uuid;
begin
  if v_ref !~ '^[A-Za-z0-9_-]{3,80}$' then raise exception 'ref is needed: your own reference of the car, 3 to 80 letters, digits, - or _' using errcode = '22023'; end if;
  -- two sends of the same car at once: the second waits and then finds the first
  perform pg_advisory_xact_lock(hashtextextended('channel_car:' || p_pt.id || ':' || v_ref, 0));
  if exists (select 1 from channel_posted_cars where partner_id = p_pt.id and ref = v_ref) then return app.channel_car_status(p_pt, v_ref); end if;
  begin v_agreed_at := (p ->> 'agreed_at')::timestamptz;
  exception when others then raise exception 'agreed_at is a date and time' using errcode = '22023'; end;
  if length(v_title) < 5 then raise exception 'title is needed: the car in the owner''s words, best with its year, make and model' using errcode = '22023'; end if;
  if v_name = '' then raise exception 'owner.name is needed' using errcode = '22023'; end if;
  if length(p -> 'owner' ->> 'email') > 200 or length(p -> 'owner' ->> 'phone') > 30 then raise exception 'owner.email or owner.phone is too long' using errcode = '22023'; end if;
  if length(v_agreed) not between 20 and 1000 or v_agreed_at is null or v_agreed_at not between now() - interval '1 year' and now() + interval '5 minutes' then
    raise exception 'The owner must agree that the car and their contact details come to us: send agreed_text (the words shown, 20 to 1000 characters) and agreed_at (within the last year)' using errcode = '22023';
  end if;
  if not app.rate_limit('channel_cars:' || p_pt.id, 60, interval '1 hour') then
    raise exception 'Too many new cars in one hour: try again later' using errcode = '22023';
  end if;
  v_car := jsonb_strip_nulls(jsonb_build_object('title', v_title, 'town', nullif(left(btrim(p ->> 'town'), 80), ''), 'note', nullif(left(btrim(p ->> 'note'), 1000), ''),
    'url', case when length(p ->> 'url') <= 300 and p ->> 'url' ~ '^https://[^\s]+$' then p ->> 'url' end));
  v_lead := app.submit_lead(jsonb_build_object('kind', 'owner_program', 'name', v_name, 'email', p -> 'owner' ->> 'email', 'phone', p -> 'owner' ->> 'phone',
    'source', 'channel', 'source_url', v_car ->> 'url',
    'message', concat_ws(' ', 'Posted a car on', p_pt.name || ':', v_title || '.', 'Town: ' || (v_car ->> 'town') || '.', v_car ->> 'note'),
    'payload', jsonb_build_object('vehicle', v_title, 'channel', p_pt.name, 'channel_ref', v_ref)), null);
  -- they agreed to be contacted about this car, not to the owner program's emails (0217); an automated sender makes no lead (6140)
  update leads set followup_stopped_at = now(), followup_stop_reason = 'Posted on a partner site: contact them about this car'
   where id = (v_lead ->> 'lead_id')::uuid returning id into v_id;
  if v_id is null then raise exception 'We cannot take this car with these contact details' using errcode = '22023'; end if;
  insert into channel_posted_cars (partner_id, ref, lead_id, car, agreed_text, agreed_at) values (p_pt.id, v_ref, v_id, v_car, v_agreed, v_agreed_at);
  return app.channel_car_status(p_pt, v_ref);
end $$;

-- ================================================================ wire them into the Channel API entry point
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7623: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the sending site gives the address, so our owner program receipt does not go to it: only our staff are told
select pg_temp.patch_fn('app.submit_lead_pre0097(jsonb, text)'::regprocedure,
  $o$    perform app.emit_event('owner_application_received', 'lead', v_id,$o$,
  $n$    if p ->> 'source' is distinct from 'channel' then perform app.emit_event('owner_application_received', 'lead', v_id,$n$);
select pg_temp.patch_fn('app.submit_lead_pre0097(jsonb, text)'::regprocedure,
  $o$':lead');
    perform app.emit_event('staff_owner$o$,
  $n$':lead'); end if;
    perform app.emit_event('staff_owner$n$);
select pg_temp.patch_fn('public.channel_api(text, text, jsonb)'::regprocedure,
  $o$when 'partner_leads' then 'partner:leads' end;$o$,
  $n$when 'partner_leads' then 'partner:leads'
                             when 'car_post' then 'cars:post' when 'car_status' then 'cars:post' end;$n$);
select pg_temp.patch_fn('public.channel_api(text, text, jsonb)'::regprocedure,
  $o$      v_out := app.partner_api_call(pt, p_call, p);$o$,
  $n$      v_out := app.partner_api_call(pt, p_call, p);
    elsif p_call = 'car_post' then
      v_out := app.channel_car_post(pt, p);
    elsif p_call = 'car_status' then
      v_out := app.channel_car_status(pt, p ->> 'ref');$n$);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('channel_car_state', 'channel_car_status', 'channel_car_post')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
