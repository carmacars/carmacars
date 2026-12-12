-- 6463 (REQ-977, Mahad doc 2 edit 20, Dec 11 2026). SCHEMA_MARKER 6463.
-- Receipts sent in: a staff member forwards a receipt photo by email (receipts@in.carmacars.ca, through the email forwarder
-- Worker and /api/inbound/email) or by text or WhatsApp (the secured intake of the check-out thread). The server stores each
-- photo under expenses/<year>/<the staff member>/ and lists it here. The sender (or Finance, an Admin) opens it from Expenses:
-- the photo goes through the same reader as a taken photo, they check the fields and save; the item is then logged. Only a
-- known active staff member's address or number is taken: anything else is refused and nothing is kept.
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

create table receipt_inbox (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id),
  source           text not null check (source in ('email', 'text', 'whatsapp')),
  message_ref      text check (char_length(message_ref) <= 300),
  subject          text check (char_length(subject) <= 300),
  photo_path       text not null unique check (photo_path ~ '^expenses/[0-9]{4}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|pdf)$'),
  mime             text not null check (mime in ('image/jpeg', 'image/png', 'application/pdf')),
  sha256           text check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at      timestamptz not null default now(),
  status           text not null default 'open' check (status in ('open', 'logged', 'discarded')),
  expense_entry_id uuid references expense_entries(id),
  done_by          uuid references users(id),
  done_at          timestamptz
);
comment on table receipt_inbox is 'REQ-977 (6463): receipt photos sent in by email, text or WhatsApp, waiting to be logged as expenses from Expenses.';
create index receipt_inbox_user_idx on receipt_inbox (user_id, received_at desc) where status = 'open';
create index receipt_inbox_expense_idx on receipt_inbox (expense_entry_id) where expense_entry_id is not null;
create index receipt_inbox_done_by_idx on receipt_inbox (done_by) where done_by is not null;
create unique index receipt_inbox_same_file on receipt_inbox (user_id, message_ref, sha256) where message_ref is not null and sha256 is not null;
alter table receipt_inbox enable row level security;
revoke all on receipt_inbox from public, anon, authenticated;
grant all on receipt_inbox to service_role;
create policy admin_all on receipt_inbox for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_receipt_inbox after insert or update or delete on receipt_inbox for each row execute function app.audit_row();

-- the active staff member behind an email address or a phone number (the last 10 digits), or null
create function app.receipt_sender(p_from text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select u.id from users u
   where u.status = 'active' and app.is_staff(u.id)
     and (case when p_from like '%@%' then lower(u.email) = lower(btrim(p_from))
               else length(regexp_replace(coalesce(p_from, ''), '\D', '', 'g')) >= 10
                    and right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(p_from, '\D', '', 'g'), 10) end)
   order by u.created_at limit 1
$$;
revoke all on function app.receipt_sender(text) from public, anon, authenticated;
grant execute on function app.receipt_sender(text) to service_role;

-- the server, after storing the photos: p {source, from, subject, message_ref, files [{path, mime, sha256}]}
create function public.server_receipt_inbox_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid := app.receipt_sender(p ->> 'from');
  v_src text := coalesce(nullif(p ->> 'source', ''), 'email');
  f jsonb;
  v_n integer := 0;
  v_paths jsonb := '[]'::jsonb;
begin
  if v_src not in ('email', 'text', 'whatsapp') then return jsonb_build_object('ok', false, 'reason', 'source'); end if;
  if v_user is null then return jsonb_build_object('ok', false, 'reason', 'unknown_sender'); end if;
  for f in select * from jsonb_array_elements(coalesce(p -> 'files', '[]'::jsonb)) limit 10 loop
    -- a photo must be stored under this person's own folder
    if coalesce(f ->> 'path', '') !~ ('^expenses/[0-9]{4}/' || v_user || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') then continue; end if;
    insert into receipt_inbox (user_id, source, message_ref, subject, photo_path, mime, sha256)
    values (v_user, v_src, nullif(left(p ->> 'message_ref', 300), ''), nullif(left(p ->> 'subject', 300), ''), f ->> 'path', f ->> 'mime', nullif(f ->> 'sha256', ''))
    on conflict do nothing;
    if found then v_n := v_n + 1; v_paths := v_paths || to_jsonb(f ->> 'path'); end if;
  end loop;
  if v_n > 0 then
    insert into audit_log (action, entity_table, entity_id, actor_user_id, after)
    values ('receipt_inbox_add', 'receipt_inbox', v_user::text, v_user, jsonb_build_object('source', v_src, 'count', v_n));
  end if;
  return jsonb_build_object('ok', true, 'user_id', v_user, 'added', v_n, 'paths', v_paths);
end $$;
revoke all on function public.server_receipt_inbox_add(jsonb) from public, anon, authenticated;
grant execute on function public.server_receipt_inbox_add(jsonb) to service_role;

-- open receipts sent in: one's own, or everyone's for Finance and Admins; p {id} for one
create function app.receipt_inbox_list(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'user_id', r.user_id, 'person', u.full_name, 'source', r.source, 'subject', r.subject,
           'photo_path', r.photo_path, 'mime', r.mime, 'received_at', r.received_at, 'mine', r.user_id = p_by) order by r.received_at desc), '[]'::jsonb)
    from receipt_inbox r join users u on u.id = r.user_id
   where r.status = 'open' and (r.user_id = p_by or app.user_runs_finance(p_by))
     and (nullif(p ->> 'id', '') is null or r.id::text = p ->> 'id')
$$;

-- logged (with the expense it became) or discarded, by its sender, Finance or an Admin
create function app.receipt_inbox_done(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r receipt_inbox;
begin
  select * into r from receipt_inbox where id::text = p ->> 'id' for update;
  if r.id is null then raise exception 'That receipt is not waiting any more' using errcode = 'P0002'; end if;
  if r.user_id <> p_by and not app.user_runs_finance(p_by) then raise exception 'Only the sender, Finance or an Admin handles this receipt' using errcode = '42501'; end if;
  if r.status <> 'open' then return jsonb_build_object('ok', true, 'already', r.status); end if;
  if coalesce((p ->> 'discard')::boolean, false) then
    update receipt_inbox set status = 'discarded', done_by = p_by, done_at = now() where id = r.id;
  else
    if not exists (select 1 from expense_entries e where e.id::text = p ->> 'expense_entry_id') then raise exception 'Log the expense first' using errcode = '22023'; end if;
    update receipt_inbox set status = 'logged', expense_entry_id = (p ->> 'expense_entry_id')::uuid, done_by = p_by, done_at = now() where id = r.id;
  end if;
  insert into audit_log (action, entity_table, entity_id, actor_user_id, after)
  values ('receipt_inbox_done', 'receipt_inbox', r.id::text, p_by, jsonb_build_object('discard', coalesce((p ->> 'discard')::boolean, false), 'expense_entry_id', p ->> 'expense_entry_id'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.receipt_inbox_list(uuid, jsonb), app.receipt_inbox_done(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.receipt_inbox_list(uuid, jsonb), app.receipt_inbox_done(uuid, jsonb) to service_role;

-- ================================================================ the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6463;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name = 'receipt_inbox_done' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.receipt_inbox_done(p_user, v);
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'receipt_inbox' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.receipt_inbox_list(p_user, v);
  end if;
  return app.door_pre6463(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6463(uuid, text, text, text, jsonb)'::regprocedure);
