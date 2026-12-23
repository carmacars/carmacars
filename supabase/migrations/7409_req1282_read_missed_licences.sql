-- 7409 (REQ-1282, REQ-931). A licence photo is read once, when it is sent. The image model answered no read from Dec 11 to
-- Dec 22, so 33 photos on open bookings were never read, and the ID check (7408) could only say so. Now the ID job reads a
-- waiting photo that has no read: 3 tries, 10 minutes apart, never once the car is handed over (a read may move the main
-- driver). The ID check waits for those tries, and a read that comes after its decision makes it look at the licence again.
-- SCHEMA_MARKER 7409.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7409: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table licence_read_tries (
  upload_id uuid primary key references verification_uploads (id) on delete cascade,
  tries     integer not null default 1,
  tried_at  timestamptz not null default now()
);
comment on table licence_read_tries is '7409 (REQ-1282): how often the server tried again to read a licence photo that has no read.';
alter table licence_read_tries enable row level security;
create policy admin_all on licence_read_tries for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on licence_read_tries from public, anon;
create trigger audit_licence_read_tries after insert or update or delete on licence_read_tries for each row execute function app.audit_row();

-- a photo that has no read and may still get one
create function app.licence_read_open(p_upload uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from verification_uploads u join bookings b on b.id = u.booking_id
                   join documents d on d.id = u.document_id and d.storage_path is not null and d.purged_at is null and d.removed_at is null
                  where u.id = p_upload and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back') and b.handed_over_at is null
                    and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed'))
     and not exists (select 1 from licence_reads r where r.upload_id = p_upload)
     and coalesce((select t.tries from licence_read_tries t where t.upload_id = p_upload), 0) < 3
$$;

-- the photos to read now, the nearest pickup first. The read at the upload has 5 minutes to finish first.
create function app.licence_read_due(p_limit integer default 4, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('upload', x.id, 'booking', x.booking_id, 'driver', x.driver_id, 'side', x.kind, 'path', x.storage_path) order by x.pickup_at, x.id), '[]'::jsonb)
    from (select u.id, u.booking_id, u.driver_id, u.kind, d.storage_path, b.pickup_at
            from verification_uploads u join bookings b on b.id = u.booking_id join documents d on d.id = u.document_id
           where u.status = 'submitted' and u.kind in ('licence_front', 'licence_back') and u.driver_id is not null and b.return_at > p_now
             and u.uploaded_at < p_now - interval '5 minutes' and app.licence_read_open(u.id)
             and not exists (select 1 from licence_read_tries t where t.upload_id = u.id and t.tried_at > p_now - interval '10 minutes')
           order by b.pickup_at, u.id limit greatest(1, least(coalesce(p_limit, 4), 10))) x
$$;

-- the try is written down before the photo is opened, so a run that dies counts as one
create function public.server_licence_read_due(p_limit integer) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('licence_read_due'));
  v := app.licence_read_due(p_limit);
  insert into licence_read_tries (upload_id) select (x ->> 'upload')::uuid from jsonb_array_elements(v) x
  on conflict (upload_id) do update set tries = licence_read_tries.tries + 1, tried_at = now();
  return v;
end $$;

-- the ID check waits for the tries, and looks again when a read came after a person was asked. A face that was called
-- different or unsure stays with the person.
select pg_temp.patch_fn('app.id_review_due(integer,timestamptz)'::regprocedure,
  $o$         and not exists (select 1 from id_reviews i where i.front_upload = s.front and i.back_upload = s.back and i.selfie_upload = s.selfie$o$,
  $n$         and not app.licence_read_open(s.front) and not app.licence_read_open(s.back)   -- 7409
         and not exists (select 1 from id_reviews i where i.front_upload = s.front and i.back_upload = s.back and i.selfie_upload = s.selfie
                           and not (i.decision = 'person' and i.face in ('same', 'no_answer') and exists (select 1 from licence_reads r where r.upload_id in (s.front, s.back) and r.created_at > i.created_at))$n$);
select pg_temp.patch_fn('app.id_review_record(jsonb)'::regprocedure,
  $o$i.selfie_upload = s.selfie and i.decision <> 'retry') then$o$,
  $n$i.selfie_upload = s.selfie and i.decision <> 'retry'
             and not (i.decision = 'person' and i.face in ('same', 'no_answer') and exists (select 1 from licence_reads r where r.upload_id in (s.front, s.back) and r.created_at > i.created_at))) then$n$);

-- true for a photo read later too: nobody was on the page to be asked
select pg_temp.patch_fn('app.licence_checks(uuid,uuid)'::regprocedure, $o$the renter was asked to take it again$o$, $n$ask the renter for a new photo$n$);

select pg_temp.patch_fn('app.server_jobs_due()'::regprocedure,
  $o$jsonb_array_length(app.id_face_trial_due(1)) > 0$o$,
  $n$jsonb_array_length(app.id_face_trial_due(1)) > 0 or jsonb_array_length(app.licence_read_due(1)) > 0$n$);

do $$
declare f text;
begin
  foreach f in array array['app.licence_read_open(uuid)', 'app.licence_read_due(integer,timestamptz)', 'public.server_licence_read_due(integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
