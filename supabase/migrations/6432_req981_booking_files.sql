-- REQ-987 (Mahad edit 17): uploads on every booking page.
-- One table of files a renter or staff add to a booking (insurance slip and policy, receipts, tickets and tolls, damage photos, other)
-- and one log of every view. The emergency contact is the existing secondary contact (1302: on the booking and the renter's profile,
-- shown to staff), renamed on screen: built once.
-- The credit card photo upload is NOT built (card data: held for the privacy officer and a lawyer).
-- Who sees what is decided here (app.booking_file_actor): Admin and staff everything, field staff damage photos and the stage photos, owners receipts, tickets, tolls and damage of their own car, the renter what they added plus the stage photos.
create table booking_files (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings (id),
  kind text not null check (kind in ('insurance_slip', 'insurance_policy', 'receipt', 'ticket_fine', 'toll', 'damage', 'other')),
  storage_bucket text not null,
  storage_path text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
  sha256 text,
  amount_cents bigint check (amount_cents is null or amount_cents >= 0),
  note text check (note is null or length(note) <= 500),
  batch uuid,
  uploaded_by uuid references users (id),
  uploaded_role text not null check (uploaded_role in ('renter', 'staff', 'field', 'admin')),
  attached_table text check (attached_table is null or attached_table in ('expense_entries', 'toll_tickets', 'claims')),
  attached_id uuid,
  attached_by uuid references users (id),
  attached_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references users (id),
  created_at timestamptz not null default now(),
  check ((attached_table is null) = (attached_id is null))
);
create index booking_files_booking_idx on booking_files (booking_id, created_at) where deleted_at is null;
create index booking_files_uploaded_by_idx on booking_files (uploaded_by);
create index booking_files_attached_by_idx on booking_files (attached_by);
create index booking_files_deleted_by_idx on booking_files (deleted_by);

create table booking_file_views (
  id bigint generated always as identity primary key,
  booking_id uuid not null references bookings (id),
  source text not null check (source in ('upload', 'report')),
  ref_id uuid not null,
  viewer_id uuid references users (id),
  viewer_role text not null,
  created_at timestamptz not null default now()
);
create index booking_file_views_booking_idx on booking_file_views (booking_id, created_at);
create index booking_file_views_viewer_idx on booking_file_views (viewer_id);

alter table booking_files enable row level security;
alter table booking_file_views enable row level security;
create policy admin_all on booking_files for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on booking_file_views for all to authenticated using (app.is_admin()) with check (app.is_admin());
-- the files hold amounts (receipts, evidence), so every change is logged; the view log is itself the audit of who opened a file
create trigger audit_booking_files after insert or update or delete on booking_files for each row execute function app.audit_row();

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('renter_upload', 'cs', 'Look at what the renter uploaded', 'normal', 'business_days', 1,
   'A renter added a file to a booking (insurance slip or policy, damage photo or another file). Open the booking, check the file, attach it to the claim or cost line if it belongs there, then close this To do.'),
  ('renter_receipt', 'admin', 'A receipt with an amount was uploaded', 'normal', 'business_days', 2,
   'A receipt with an amount was added to a booking. Open the booking, check the amount, attach it to a cost line, then close this To do.'),
  ('renter_fine_upload', 'finance', 'A ticket or toll was uploaded', 'normal', 'business_days', 2,
   'A ticket, fine or toll was added to a booking. Match it to the toll or ticket record (Tolls), then close this To do.')
on conflict (task_type) do nothing;

-- who the person is on this booking: admin, staff, field, owner, renter or null (not allowed)
create function app.booking_file_actor(p_by uuid, p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when p_by is null then null
    when app.user_is_admin(p_by) then 'admin'
    when exists (select 1 from users u join user_roles r on r.user_id = u.id and r.role = 'va' join staff_profiles sp on sp.user_id = u.id and sp.staff_type = 'va' and sp.is_active
                  where u.id = p_by and u.status = 'active') and app.staff_gate_ok(p_by) then 'staff'
    when app.user_is_field(p_by) then 'field'
    when exists (select 1 from bookings b join vehicles v on v.id = b.vehicle_id where b.id = p_booking and app.user_is_owner_of(p_by, v.owner_id)) then 'owner'
    when exists (select 1 from bookings b join renters r on r.id = b.renter_id where b.id = p_booking and r.user_id = p_by) then 'renter'
  end
$$;

create function app.booking_file_may_see(p_role text, p_kind text, p_uploaded_role text) returns boolean
language sql immutable as $$
  select case p_role
    when 'admin' then true
    when 'staff' then true
    when 'field' then p_kind = 'damage'
    when 'owner' then p_kind in ('receipt', 'ticket_fine', 'toll', 'damage')
    when 'renter' then p_uploaded_role = 'renter'
    else false end
$$;

-- the booking's gallery: uploads and the check-in and check-out photos, labelled by stage
create function app.booking_files_list(p_by uuid, p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := app.booking_file_actor(p_by, p_booking);
  v_staff boolean;
begin
  if v_role is null then raise exception 'Not permitted' using errcode = '42501'; end if;
  v_staff := v_role in ('admin', 'staff');
  return coalesce((
    select jsonb_agg(x order by x ->> 'created_at') from (
      select jsonb_build_object('source', 'upload', 'id', f.id, 'kind', f.kind, 'stage', 'Added during the booking', 'label', initcap(replace(f.kind, '_', ' ')),
               'mime_type', f.mime_type, 'amount_cents', f.amount_cents, 'note', f.note,
               'uploaded_by_name', case when v_role = 'renter' then null else coalesce((select full_name from users where id = f.uploaded_by), f.uploaded_role) end,
               'uploaded_role', f.uploaded_role, 'created_at', f.created_at,
               'attached_table', case when v_staff then f.attached_table end, 'attached_id', case when v_staff then f.attached_id end,
               'can_delete', case when v_role in ('admin', 'staff') then true
                                  when v_role = 'renter' then f.uploaded_by = p_by and (select b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') from bookings b where b.id = p_booking)
                                  else false end) x
        from booking_files f
       where f.booking_id = p_booking and f.deleted_at is null and app.booking_file_may_see(v_role, f.kind, f.uploaded_role)
      union all
      select jsonb_build_object('source', 'report', 'id', p.id, 'kind', 'condition', 'stage', case r.kind when 'pickup' then 'Check-in' else 'Check-out' end,
               'label', initcap(replace(p.shot, '_', ' ')), 'mime_type', 'image/jpeg', 'created_at', p.taken_at,
               'uploaded_by_name', case when v_role = 'renter' then null else (select full_name from users where id = p.uploaded_by) end,
               'uploaded_role', 'field', 'can_delete', false)
        from condition_report_photos p join condition_reports r on r.id = p.condition_report_id
       where r.booking_id = p_booking and v_role <> 'x'
    ) q), '[]'::jsonb);
end $$;

-- a signed link is about to be made for a file: check the person, log the view, give the place in storage
create function app.booking_file_open(p_by uuid, p_booking uuid, p_source text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := app.booking_file_actor(p_by, p_booking);
  f booking_files;
  ph record;
begin
  if v_role is null then raise exception 'Not permitted' using errcode = '42501'; end if;
  if p_source = 'upload' then
    select * into f from booking_files where id = p_id and booking_id = p_booking and deleted_at is null;
    if f.id is null or not app.booking_file_may_see(v_role, f.kind, f.uploaded_role) then raise exception 'File not found' using errcode = 'P0002'; end if;
    insert into booking_file_views (booking_id, source, ref_id, viewer_id, viewer_role) values (p_booking, 'upload', f.id, p_by, v_role);
    return jsonb_build_object('bucket', f.storage_bucket, 'path', f.storage_path, 'mime_type', f.mime_type);
  elsif p_source = 'report' then
    select p.storage_bucket, p.storage_path, p.id into ph from condition_report_photos p join condition_reports r on r.id = p.condition_report_id
     where p.id = p_id and r.booking_id = p_booking;
    if ph.id is null then raise exception 'File not found' using errcode = 'P0002'; end if;
    insert into booking_file_views (booking_id, source, ref_id, viewer_id, viewer_role) values (p_booking, 'report', ph.id, p_by, v_role);
    return jsonb_build_object('bucket', ph.storage_bucket, 'path', ph.storage_path, 'mime_type', 'image/jpeg');
  end if;
  raise exception 'File not found' using errcode = 'P0002';
end $$;

create function app.booking_file_add(p_by uuid, p_booking uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := app.booking_file_actor(p_by, p_booking);
  b bookings;
  v_kind text := p ->> 'kind';
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_batch uuid := coalesce(nullif(p ->> 'batch', '')::uuid, gen_random_uuid());
  v_id uuid;
  v_type text;
begin
  if v_role is null or v_role = 'owner' then raise exception 'Not permitted' using errcode = '42501'; end if;
  select * into b from bookings where id = p_booking;
  if b.status in ('cancelled', 'declined', 'expired') and v_role = 'renter' then raise exception 'This booking is closed: nothing more can be added' using errcode = '23514'; end if;
  if v_kind is null or v_kind not in ('insurance_slip', 'insurance_policy', 'receipt', 'ticket_fine', 'toll', 'damage', 'other') then raise exception 'Pick what the file is' using errcode = '22023'; end if;
  if v_kind = 'other' and v_note is null then raise exception 'Say what this file is in a short note' using errcode = '22023'; end if;
  if v_amount is not null and v_amount > 100000000 then raise exception 'That amount is too large' using errcode = '22023'; end if;
  if (select count(*) from booking_files where booking_id = p_booking and uploaded_by = p_by and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many uploads in the last hour. Try again later.' using errcode = '53400';
  end if;
  insert into booking_files (booking_id, kind, storage_bucket, storage_path, mime_type, sha256, amount_cents, note, batch, uploaded_by, uploaded_role)
  values (p_booking, v_kind, p ->> 'storage_bucket', p ->> 'storage_path', p ->> 'mime_type', p ->> 'sha256', v_amount, v_note, v_batch, p_by,
          case v_role when 'renter' then 'renter' when 'field' then 'field' when 'admin' then 'admin' else 'staff' end)
  returning id into v_id;
  -- a renter's file needs a person: a To do, one for each kind in a batch
  if v_role = 'renter' then
    v_type := case when v_kind = 'receipt' and v_amount is not null then 'renter_receipt' when v_kind in ('ticket_fine', 'toll') then 'renter_fine_upload' else 'renter_upload' end;
    perform app.raise_task(p_type => v_type, p_title => format('%s uploaded on %s', initcap(replace(v_kind, '_', ' ')), b.booking_number),
      p_detail => format('The renter added %s%s.%s', replace(v_kind, '_', ' '), case when v_amount is not null then ' of ' || app.fmt_money(v_amount) else '' end, coalesce(' Note: ' || v_note, '')),
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'booking_files', p_related_id => v_id,
      p_dedupe => 'booking_file:' || v_batch || ':' || v_kind, p_created_by => p_by);
  end if;
  perform app.log_booking_event(p_booking, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('%s added a file: %s%s', case v_role when 'renter' then 'The renter' else 'Staff' end, replace(v_kind, '_', ' '), case when v_amount is not null then ' of ' || app.fmt_money(v_amount) else '' end),
    p_by, case when v_role = 'renter' then 'renter' else 'staff' end, jsonb_build_object('booking_file_id', v_id, 'kind', v_kind));
  return jsonb_build_object('id', v_id, 'batch', v_batch);
end $$;

create function app.booking_file_delete(p_by uuid, p_booking uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := app.booking_file_actor(p_by, p_booking);
  f booking_files;
begin
  select * into f from booking_files where id = p_id and booking_id = p_booking and deleted_at is null for update;
  if f.id is null then raise exception 'File not found' using errcode = 'P0002'; end if;
  if v_role in ('admin', 'staff') then null;
  elsif v_role = 'renter' and f.uploaded_by = p_by then
    if (select status from bookings where id = p_booking) not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') then
      raise exception 'Files cannot be removed once the trip has started: ask us' using errcode = '23514';
    end if;
  else raise exception 'Not permitted' using errcode = '42501'; end if;
  update booking_files set deleted_at = now(), deleted_by = p_by where id = f.id;
  return jsonb_build_object('bucket', f.storage_bucket, 'path', f.storage_path);
end $$;

-- staff tie a file to the cost line, toll or claim it belongs to
create function app.booking_file_attach(p_by uuid, p_booking uuid, p_id uuid, p_table text, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_found bigint;
begin
  if app.booking_file_actor(p_by, p_booking) not in ('admin', 'staff') then raise exception 'Not permitted' using errcode = '42501'; end if;
  if p_table not in ('expense_entries', 'toll_tickets', 'claims') then raise exception 'Attach it to a cost line, a toll or a claim' using errcode = '22023'; end if;
  v_found := case p_table when 'expense_entries' then (select count(*) from expense_entries where id = p_target)
                          when 'toll_tickets' then (select count(*) from toll_tickets where id = p_target)
                          else (select count(*) from claims where id = p_target) end;
  if v_found = 0 then raise exception 'That record was not found' using errcode = 'P0002'; end if;
  update booking_files set attached_table = p_table, attached_id = p_target, attached_by = p_by, attached_at = now()
   where id = p_id and booking_id = p_booking and deleted_at is null;
  if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
  -- the file's To do is done once someone has placed it
  update tasks set status = 'done', completed_at = now() where related_table = 'booking_files' and related_id = p_id and status = 'open';
  return jsonb_build_object('ok', true);
end $$;

-- what a file can be attached to: this booking's tolls and claims, and the cost lines of its car (staff only)
create function app.booking_file_targets(p_by uuid, p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_vehicle uuid;
begin
  if app.booking_file_actor(p_by, p_booking) not in ('admin', 'staff') then raise exception 'Not permitted' using errcode = '42501'; end if;
  select vehicle_id into v_vehicle from bookings where id = p_booking;
  return jsonb_build_object(
    'toll_tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', format('%s, %s', coalesce(t.notice_number, t.kind), app.fmt_money(t.amount_cents))) order by t.occurred_at desc)
                               from toll_tickets t where t.booking_id = p_booking), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.claim_number) order by c.created_at desc) from claims c where c.booking_id = p_booking), '[]'::jsonb),
    'expense_entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'label', format('%s, %s', e.description, app.fmt_money(e.amount_cents))) order by e.created_at desc)
                                  from (select * from expense_entries where vehicle_id = v_vehicle order by created_at desc limit 30) e), '[]'::jsonb));
end $$;

-- the server calls these with the service key after it knows who is signed in; the person's role is decided inside
create function public.booking_files_list(p_by uuid, p_booking uuid) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_files_list(p_by, p_booking) $$;
create function public.booking_file_open(p_by uuid, p_booking uuid, p_source text, p_id uuid) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_file_open(p_by, p_booking, p_source, p_id) $$;
create function public.booking_file_add(p_by uuid, p_booking uuid, p jsonb) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_file_add(p_by, p_booking, p) $$;
create function public.booking_file_delete(p_by uuid, p_booking uuid, p_id uuid) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_file_delete(p_by, p_booking, p_id) $$;
create function public.booking_file_targets(p_by uuid, p_booking uuid) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_file_targets(p_by, p_booking) $$;
create function public.booking_file_attach(p_by uuid, p_booking uuid, p_id uuid, p_table text, p_target uuid) returns jsonb language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_file_attach(p_by, p_booking, p_id, p_table, p_target) $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace)
            and p.proname in ('booking_file_actor', 'booking_file_may_see', 'booking_files_list', 'booking_file_open', 'booking_file_add', 'booking_file_delete', 'booking_file_attach', 'booking_file_targets')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;
