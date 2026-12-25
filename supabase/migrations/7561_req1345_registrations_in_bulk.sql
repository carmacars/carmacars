-- 7561 (REQ-1345, Abbas Dec 18 2026: "No, don't block anything, but maybe just implement like a mass registration upload tool or
-- something."): the bulk upload (5144) says for each file what happened.
--   1. The same file sent again is not filed twice: its car already has it (on_file), or it already waits for a car (already).
--      Before, a second drop of a folder filed every permit again and told the owner and the insurer again.
--   2. The page is called Registrations: the To dos that open it say so.
-- Nothing here stops a car from being listed or rented. No applied migration is edited: the live functions are patched.
-- SCHEMA_MARKER 7561.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7561: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
do $$
begin
  perform pg_temp.patch_fn('app.permit_file(uuid, jsonb)'::regprocedure, $o$  insert into permit_uploads (storage_path,$o$, $n$  -- 7561: the same file again: one at a time, so two copies in one drop count too
  if nullif(p ->> 'sha256', '') is not null then
    perform pg_advisory_xact_lock(hashtext('permit_file:' || (p ->> 'sha256')));
    select d.vehicle_id, d.id into v_car, v_doc from documents d
     where d.sha256 = p ->> 'sha256' and d.kind::text in ('ownership_permit', 'new_registration') and d.vehicle_id is not null and d.removed_at is null and d.purged_at is null
     order by d.created_at desc limit 1;
    if v_car is not null then
      return jsonb_build_object('status', 'on_file', 'already', true, 'vehicle_id', v_car, 'vehicle_name', app.vehicle_name(v_car), 'document_id', v_doc);
    end if;
    select u.id, u.suggested_vehicle_id into v_id, v_sug from permit_uploads u where u.sha256 = p ->> 'sha256' and u.status = 'unmatched' order by u.created_at limit 1;
    if v_id is not null then
      return jsonb_build_object('upload', v_id, 'status', 'unmatched', 'already', true, 'suggested_vehicle_id', v_sug);
    end if;
  end if;
  insert into permit_uploads (storage_path,$n$);
  perform pg_temp.patch_fn('app.permit_waiting_task(uuid)'::regprocedure, '%s ownership document%s need%s a car', '%s registration%s need%s a car');
  perform pg_temp.patch_fn('app.permit_waiting_task(uuid)'::regprocedure, 'Open Ownership documents and pick', 'Open Registrations and pick');
  perform pg_temp.patch_fn('app.permit_waiting_task(uuid)'::regprocedure, 'Every ownership document is on its car', 'Every registration is on its car');
  perform pg_temp.patch_fn('app.registration_task_sync()'::regprocedure, 'Upload them all at once on Ownership documents: each permit', 'Drop them all at once on Registrations: each');
end $$;

create index if not exists permit_uploads_sha256_idx on permit_uploads (sha256) where status = 'unmatched';
create index if not exists documents_permit_sha256_idx on documents (sha256) where kind in ('ownership_permit', 'new_registration') and vehicle_id is not null;
