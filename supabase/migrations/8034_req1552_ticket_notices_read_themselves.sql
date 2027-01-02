-- REQ-1552 (the owner, Jan 2 2027: "figure out a way to automate the payments for the city tickets and the checks for tickets"):
-- a ticket or camera notice sent to tickets@in.carmacars.ca, or photographed by the renter at the return, is kept, read by a
-- job and saved with app.toll_read_save. The automatic confirm (app.toll_reads_auto_confirm) then decides as for any other
-- read; what was not read well waits as the same To do for Finance. Ships OFF, with nobody on the senders list.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8034: % does not hold the text to patch once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.program_settings add column ticket_intake_enabled boolean not null default false;
-- addresses or whole domains (@service.example), separated by commas; never a public mailbox domain, which is anybody
alter table public.program_settings add column ticket_intake_senders text
  check (ticket_intake_senders is null or (ticket_intake_senders ~ '^\s*[^\s,@]*@[^\s,@]+\.[^\s,@]+(\s*,\s*[^\s,@]*@[^\s,@]+\.[^\s,@]+)*\s*$'
    and ticket_intake_senders !~* '(^|[\s,])@(gmail|googlemail|outlook|hotmail|live|msn|yahoo|icloud|me|aol|proton|protonmail)\.'));
comment on column public.program_settings.ticket_intake_enabled is 'REQ-1552: notices sent to tickets@in.carmacars.ca and ticket photos from the renter''s return are kept and read by themselves';
comment on column public.program_settings.ticket_intake_senders is 'REQ-1552: who else than active staff may send a notice to tickets@: addresses or @domains, separated by commas; empty: staff only';

-- one row per file ever taken: the unique file hash is what makes the same file twice count once
create table public.ticket_intake (
  id uuid primary key default gen_random_uuid(),
  -- in the name of each file: two To dos with one title are merged, and the second notice would be lost
  n integer generated always as identity,
  source text not null check (source in ('email', 'return')),
  sender_user_id uuid references public.users(id),
  booking_id uuid references public.bookings(id),
  document_id uuid unique references public.documents(id),
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now(),
  tries smallint not null default 0,
  next_at timestamptz not null default now(),
  read_id uuid references public.toll_notice_reads(id),
  result text check (result in ('read', 'duplicate')),
  done_at timestamptz,
  check (source <> 'return' or booking_id is not null),
  check ((done_at is null) = (result is null))
);
comment on table public.ticket_intake is 'REQ-1552 (8034): notices that reached us by email or from a renter''s return, each read once by the notices job.';
create index ticket_intake_open_idx on public.ticket_intake (next_at) where done_at is null;
create index ticket_intake_sender_user_id_idx on public.ticket_intake (sender_user_id);
create index ticket_intake_booking_id_idx on public.ticket_intake (booking_id);
create index ticket_intake_read_id_idx on public.ticket_intake (read_id);
alter table public.ticket_intake enable row level security;
revoke all on public.ticket_intake from public, anon, authenticated;
create policy admin_all on public.ticket_intake for select to authenticated using (app.is_admin());
grant all on public.ticket_intake to service_role;
create trigger audit_ticket_intake after insert or update or delete on public.ticket_intake for each row execute function app.audit_row('');

-- an address on the Admin's list: itself, or under a listed domain
create function app.ticket_sender_listed(p_from text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from unnest(string_to_array(coalesce((app.settings()).ticket_intake_senders, ''), ',')) x,
      lateral (select lower(btrim(x)) as want, lower(btrim(p_from)) as got) s
    where s.want <> '' and s.got ~ '^[^\s@]+@[^\s@]+$'
      and (s.got = s.want or (left(s.want, 1) = '@' and ('.' || split_part(s.got, '@', 2)) like '%.' || replace(replace(substr(s.want, 2), '\', ''), '_', '\_')))) $$;

-- whose permissions the reading runs with: the sender when that is Finance or an Admin, else the Admin the automatic work acts as
create function app.ticket_intake_actor(p_sender uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_sender is not null and app.user_runs_finance(p_sender) then p_sender else app.heal_reporter() end $$;

-- who may send (asked with no files first, so nothing of a stranger's is ever stored), then the files of that message
create function public.server_ticket_intake_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_src text := p ->> 'source';
  v_user uuid;
  b bookings;
  f jsonb;
  v_id uuid;
  v_n integer;
  v_doc uuid;
  v_paths jsonb := '[]'::jsonb;
begin
  if not (app.settings()).ticket_intake_enabled then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  if v_src = 'email' then
    if coalesce(p ->> 'from', '') like '%@%' then v_user := app.receipt_sender(p ->> 'from'); end if;
    if v_user is null and not app.ticket_sender_listed(p ->> 'from') then return jsonb_build_object('ok', false, 'reason', 'unknown_sender'); end if;
  elsif v_src = 'return' then
    select * into b from bookings where return_link_token = (p ->> 'token')::uuid and not coalesce(is_placeholder, false) for update;
    if b.id is null or not coalesce((public.server_return_claim_read((p ->> 'token')::uuid) ->> 'can_report')::boolean, false) then return jsonb_build_object('ok', false, 'reason', 'no_return'); end if;
    if (select count(*) from ticket_intake where booking_id = b.id) >= 5 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  else raise exception 'Unknown source' using errcode = '22023';
  end if;
  for f in select * from jsonb_array_elements(coalesce(p -> 'files', '[]'::jsonb)) limit 10 loop
    if coalesce(f ->> 'path', '') !~ '^tolls/[0-9]{4}/[0-9a-f-]{36}\.(jpg|png|pdf)$' then raise exception 'Unknown file' using errcode = '22023'; end if;
    -- the same file is on a notice already, or its read waits or was confirmed
    continue when exists (select 1 from documents d where d.sha256 = f ->> 'sha256' and d.kind = 'toll_ticket_notice'
      and (exists (select 1 from toll_notice_reads r where r.document_id = d.id and r.status <> 'discarded') or exists (select 1 from toll_tickets t where t.document_id = d.id)));
    insert into ticket_intake (source, sender_user_id, booking_id, sha256) values (v_src, v_user, b.id, f ->> 'sha256')
    on conflict (sha256) do nothing returning id, n into v_id, v_n;
    continue when v_id is null;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, uploaded_by)
    values ('toll_ticket_notice', case when b.id is null then 'emailed notice ' || v_n else 'ticket photo ' || v_n || ', return of ' || b.booking_number end,
            'documents', f ->> 'path', f ->> 'mime', f ->> 'sha256', v_user) returning id into v_doc;
    update ticket_intake set document_id = v_doc where id = v_id;
    v_paths := v_paths || to_jsonb(f ->> 'path');
  end loop;
  return jsonb_build_object('ok', true, 'added', jsonb_array_length(v_paths), 'paths', v_paths);
end $$;

-- the next file to read. Taking it moves it an hour on, so a run that died, or a model that was busy, is tried again;
-- "last" on the third time: then it is saved unread and a person reads it
create function public.server_ticket_intake_next() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i ticket_intake; v_by uuid;
begin
  select * into i from ticket_intake where done_at is null and next_at <= now() order by received_at limit 1 for update skip locked;
  if i.id is null then return null; end if;
  v_by := app.ticket_intake_actor(i.sender_user_id);
  if v_by is null then return null; end if;
  update ticket_intake set tries = tries + 1, next_at = now() + interval '1 hour' where id = i.id;
  return (select jsonb_build_object('id', i.id, 'path', d.storage_path, 'last', i.tries >= 2, 'context', app.toll_read_context(v_by)) from documents d where d.id = i.document_id);
end $$;

-- the same allowance and record of the vision model as the Read a notice screen: asked before a page, recorded after it
create function public.server_ticket_intake_vision(p_id uuid, p_call jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_by uuid;
begin
  select app.ticket_intake_actor(sender_user_id) into v_by from ticket_intake where id = p_id and done_at is null;
  if v_by is null then raise exception 'That file is not waiting' using errcode = 'P0002'; end if;
  if p_call is null then return app.ai_vision_gate(v_by, 'toll_read'); end if;
  return app.ai_call_record(v_by, p_call || '{"purpose": "toll_read"}'::jsonb);
end $$;

create function public.server_ticket_intake_save(p_id uuid, p_save jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i ticket_intake;
  d documents;
  v_by uuid;
  v_read uuid;
begin
  -- one at a time: two photos of one ticket are compared with each other
  perform pg_advisory_xact_lock(hashtext('ticket_intake_save'));
  select * into i from ticket_intake where id = p_id for update;
  if i.id is null then raise exception 'That file is not there' using errcode = 'P0002'; end if;
  if i.done_at is not null then return jsonb_build_object('result', i.result); end if;
  select * into d from documents where id = i.document_id;
  -- every notice on it (same number, plate and amount) already waits or was imported from another file: nothing to make
  if jsonb_array_length(p_save -> 'lines') > 0 and not exists (
    select 1 from jsonb_array_elements(p_save -> 'lines') x where not exists (
      select 1 from toll_notice_read_lines l join toll_notice_reads r on r.id = l.read_id
       where r.status <> 'discarded' and r.document_id is not null and l.status <> 'excluded' and coalesce(l.kind, r.kind) <> 'toll_invoice'
         and coalesce(nullif(x ->> 'kind', ''), p_save ->> 'kind') <> 'toll_invoice'
         and upper(regexp_replace(l.notice_number, '[^A-Za-z0-9]', '', 'g')) = nullif(upper(regexp_replace(x ->> 'notice_number', '[^A-Za-z0-9]', '', 'g')), '')
         and app.norm_plate(l.plate) = app.norm_plate(x ->> 'plate') and l.amount_cents::text = x ->> 'amount_cents')) then
    update ticket_intake set result = 'duplicate', done_at = now() where id = i.id;
    return jsonb_build_object('result', 'duplicate');
  end if;
  v_by := app.ticket_intake_actor(i.sender_user_id);
  v_read := (app.toll_read_save(v_by, p_save || jsonb_build_object('document_id', d.id, 'file_name', d.title, 'mime_type', d.mime_type)) ->> 'id')::uuid;
  -- a renter's photo confirms by itself only for the car they returned; any other plate is for a person
  if i.booking_id is not null and exists (select 1 from toll_notice_read_lines l, bookings b where l.read_id = v_read and b.id = i.booking_id and l.vehicle_id is distinct from b.vehicle_id) then
    update toll_notice_reads set problems = problems || 'The plate is not the car of this return'::text where id = v_read;
  end if;
  update ticket_intake set result = 'read', read_id = v_read, done_at = now() where id = i.id;
  return jsonb_build_object('result', 'read', 'read', v_read);
end $$;

-- the renter's return page shows the ticket line only while this is on
select pg_temp.patch_fn('public.server_return_claim_read(uuid)'::regprocedure, $o$'can_report', $o$, $n$'ticket_line', (app.settings()).ticket_intake_enabled, 'can_report', $n$);

alter function app.server_jobs_due() rename to server_jobs_due_pre8034;
create function app.server_jobs_due() returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select app.server_jobs_due_pre8034() || case when exists (select 1 from ticket_intake where done_at is null and next_at <= now()) then '{"notices": true}'::jsonb else '{}'::jsonb end $$;

revoke all on function app.ticket_sender_listed(text), app.ticket_intake_actor(uuid), app.server_jobs_due(), app.server_jobs_due_pre8034(), public.server_ticket_intake_add(jsonb), public.server_ticket_intake_next(),
  public.server_ticket_intake_vision(uuid, jsonb), public.server_ticket_intake_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.ticket_sender_listed(text), app.ticket_intake_actor(uuid), app.server_jobs_due(), app.server_jobs_due_pre8034(), public.server_ticket_intake_add(jsonb), public.server_ticket_intake_next(),
  public.server_ticket_intake_vision(uuid, jsonb), public.server_ticket_intake_save(uuid, jsonb) to service_role;
