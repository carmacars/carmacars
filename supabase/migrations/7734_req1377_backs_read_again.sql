-- 7734 (REQ-1377, REQ-1282). The site approves an Ontario licence only when the back was read from its barcode, and the
-- barcode reader missed most phone photos: of the waiting backs 2 were read by it. The website that comes with this reads
-- them. So every waiting back without a barcode read is read once more, for its barcode only (no AI call). And a model that
-- is down or out of today's allowance no longer uses up a photo's three tries: on Dec 25 the photos of two pickups were given
-- up that way. They are tried again every hour until 6 hours before the pickup; then three tries, and a person looks.
-- SCHEMA_MARKER 7734.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7734: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table licence_read_tries add column again boolean not null default false;
comment on column licence_read_tries.again is '7734 (REQ-1377): this back was read without its barcode; the barcode is tried once more.';

-- "again" does not hold up the ID check (licence_read_open): the read there is still counts until a better one comes
select pg_temp.patch_fn('app.licence_read_due(integer,timestamptz)'::regprocedure,
  $o$d.storage_path, b.pickup_at
            from$o$,
  $n$d.storage_path, b.pickup_at, not app.licence_read_open(u.id) as again
            from$n$);
select pg_temp.patch_fn('app.licence_read_due(integer,timestamptz)'::regprocedure,
  $o$'path', x.storage_path)$o$, $n$'path', x.storage_path, 'again', x.again)$n$);
select pg_temp.patch_fn('app.licence_read_due(integer,timestamptz)'::regprocedure,
  $o$and app.licence_read_open(u.id)$o$,
  $n$and (app.licence_read_open(u.id)
               or (exists (select 1 from licence_read_tries t where t.upload_id = u.id and t.again) and b.handed_over_at is null
                   and d.storage_path is not null and d.purged_at is null and d.removed_at is null
                   and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')))$n$);

-- one try for "again", written down when it is handed out
select pg_temp.patch_fn('public.server_licence_read_due(integer)'::regprocedure,
  $o$do update set tries = licence_read_tries.tries + 1, tried_at = now();$o$,
  $n$do update set tries = licence_read_tries.tries + 1, tried_at = now(), again = false;$n$);

select pg_temp.patch_fn('app.licence_read_record(jsonb)'::regprocedure,
  $o$  if coalesce((p ->> 'call_only')::boolean, false) then
$o$,
  $n$  if coalesce((p ->> 'call_only')::boolean, false) then
    if p ->> 'error' in ('unavailable', 'quota', 'allowance') then   -- 7734: not the photo's fault, tried again in an hour
      update licence_read_tries t set tries = greatest(t.tries - 1, 0), tried_at = now() + interval '50 minutes'
        from verification_uploads x join documents d on d.id = x.document_id join bookings b on b.id = x.booking_id
       where b.pickup_at > now() + interval '6 hours' and t.upload_id = x.id and x.booking_id = v_b and x.driver_id = v_d and x.kind = p ->> 'side' and d.sha256 = p ->> 'sha256';
    end if;
    if p ->> 'error' in ('allowance', 'no_barcode') then return jsonb_build_object('call_only', true); end if;   -- nothing was called
$n$);

-- the waiting photos now: the first try two hours from here, when the website that reads them is live
insert into licence_read_tries (upload_id, tries, tried_at, again)
select u.id, 0, now() + interval '2 hours', exists (select 1 from licence_reads r where r.upload_id = u.id)
  from verification_uploads u join bookings b on b.id = u.booking_id
 where u.status = 'submitted' and u.kind in ('licence_front', 'licence_back') and b.handed_over_at is null and b.return_at > now()
   and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')
   and ((not exists (select 1 from licence_reads r where r.upload_id = u.id) and b.pickup_at > now() + interval '6 hours')
        or (u.kind = 'licence_back' and not exists (select 1 from licence_reads r where r.upload_id = u.id and r.source = 'barcode')
            and exists (select 1 from licence_reads r where r.upload_id = u.id)))
on conflict (upload_id) do update set tries = 0, tried_at = excluded.tried_at, again = excluded.again;
