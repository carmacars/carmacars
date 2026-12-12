-- 6604 (REQ-1024 follow-up; the owner team, Dec 12: one open request per booking and platform, further asks update the existing one).
-- A renter who asks for rideshare documents again while an earlier request still waits for staff no longer creates a second request and
-- To do: the new platforms join the open request (its To do text is updated, staff are not alerted twice). A request staff already marked
-- ready is not reopened: a new ask makes a new one. The repeats already made (booking CC-10867 had three) are merged into the oldest.
-- No applied migration is edited.
set local check_function_bodies = off;

create or replace function public.server_rideshare_docs_request(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_platforms text[];
  v_other text := nullif(btrim(coalesce(p ->> 'other', '')), '');
  q rideshare_doc_requests;
  v_labels text;
  v_all text[];
  v_all_other text;
begin
  if p_by is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null or not app.is_booking_renter(b.id, p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if not app.rideshare_docs_open(b) then raise exception 'Rideshare documents are made for a booked trip (from the offer you accepted until the return)' using errcode = '23514'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_platforms from jsonb_array_elements_text(coalesce(p -> 'platforms', '[]'::jsonb)) x;
  if cardinality(v_platforms) = 0 then raise exception 'Pick at least one platform' using errcode = '22023'; end if;
  if not v_platforms <@ array['uber', 'lyft', 'doordash', 'uber_eats', 'instacart', 'other'] then raise exception 'Pick the platforms from the list' using errcode = '22023'; end if;
  if 'other' = any (v_platforms) then
    if v_other is null or length(v_other) < 2 then raise exception 'Name the other platform' using errcode = '22023'; end if;
  else v_other := null; end if;
  -- an earlier request still waiting for staff: the new platforms join it
  select * into q from rideshare_doc_requests where booking_id = b.id and status = 'waiting' order by created_at limit 1 for update;
  if q.id is not null then
    select coalesce(array_agg(distinct x order by x), '{}') into v_all from unnest(q.platforms || v_platforms) x;
    v_all_other := case when 'other' = any (v_all) then left(coalesce(v_other, q.other_platform), 80) end;
    if v_all = q.platforms and v_all_other is not distinct from q.other_platform then return jsonb_build_object('id', q.id, 'again', true); end if;
    update rideshare_doc_requests set platforms = v_all, other_platform = v_all_other where id = q.id;
    select string_agg(case when x = 'other' then v_all_other else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(v_all) x;
    perform app.log_booking_event(b.id, 'rideshare_docs', b.status::text, b.status::text, null,
      format('The renter added platforms to the open rideshare documents request: now %s', v_labels), p_by, 'renter', jsonb_build_object('request_id', q.id, 'platforms', to_jsonb(v_all)));
    update tasks set detail = format('For %s. Make the insurance slip and the safety certificate, upload each on the booking''s Rideshare documents page, then press Mark ready. The renter was told 2 to 12 hours.', v_labels)
     where related_table = 'rideshare_doc_requests' and related_id = q.id and task_type = 'rideshare_docs' and status in ('open', 'in_progress', 'waiting');
    return jsonb_build_object('id', q.id, 'again', true);
  end if;
  insert into rideshare_doc_requests (booking_id, renter_id, platforms, other_platform, requested_by)
  values (b.id, b.renter_id, v_platforms, left(v_other, 80), p_by) returning * into q;
  select string_agg(case when x = 'other' then v_other else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(v_platforms) x;
  perform app.log_booking_event(b.id, 'rideshare_docs', b.status::text, b.status::text, null,
    format('The renter asked for rideshare documents for %s (insurance slip and safety certificate to make, 2 to 12 hours)', v_labels), p_by, 'renter', jsonb_build_object('request_id', q.id, 'platforms', to_jsonb(v_platforms)));
  perform app.raise_task(p_type => 'rideshare_docs', p_title => format('Rideshare documents for %s', b.booking_number),
    p_detail => format('For %s. Make the insurance slip and the safety certificate, upload each on the booking''s Rideshare documents page, then press Mark ready. The renter was told 2 to 12 hours.', v_labels),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'rideshare_doc_requests', p_related_id => q.id,
    p_due_at => now() + interval '12 hours', p_dedupe => 'rideshare_docs:' || q.id, p_created_by => p_by);
  perform app.staff_alert('rideshare_docs_requested', 'booking', b.id, q.id::text,
    left(format('Rideshare documents to make: %s', app.sa_booking_line(b)), 200),
    left(format('For %s. Make the insurance slip and the safety certificate within 12 hours, upload them on the booking, then mark the request ready.', v_labels), 240),
    app.sa_booking_paths(b));
  return jsonb_build_object('id', q.id, 'again', false);
end $$;

-- the repeats already made: every waiting request of a booking after the oldest joins the oldest (platforms, files), its To do is cancelled
do $$
declare r record; k rideshare_doc_requests; v_all text[]; v_other text; v_labels text;
begin
  for r in select booking_id from rideshare_doc_requests where status = 'waiting' group by booking_id having count(*) > 1 loop
    select * into k from rideshare_doc_requests where booking_id = r.booking_id and status = 'waiting' order by created_at limit 1;
    select coalesce(array_agg(distinct x order by x), '{}') into v_all from rideshare_doc_requests q, unnest(q.platforms) x where q.booking_id = r.booking_id and q.status = 'waiting';
    select (array_agg(q.other_platform order by q.created_at desc) filter (where q.other_platform is not null))[1] into v_other from rideshare_doc_requests q where q.booking_id = r.booking_id and q.status = 'waiting';
    update rideshare_doc_files set request_id = k.id where request_id in (select id from rideshare_doc_requests where booking_id = r.booking_id and status = 'waiting' and id <> k.id);
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Merged into the booking''s first open rideshare request'
     where related_table = 'rideshare_doc_requests' and task_type = 'rideshare_docs' and status in ('open', 'in_progress', 'waiting')
       and related_id in (select id from rideshare_doc_requests where booking_id = r.booking_id and status = 'waiting' and id <> k.id);
    delete from rideshare_doc_requests where booking_id = r.booking_id and status = 'waiting' and id <> k.id;
    update rideshare_doc_requests set platforms = v_all, other_platform = case when 'other' = any (v_all) then left(v_other, 80) end where id = k.id;
    select string_agg(case when x = 'other' then coalesce(v_other, 'Other') else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(v_all) x;
    update tasks set detail = format('For %s. Make the insurance slip and the safety certificate, upload each on the booking''s Rideshare documents page, then press Mark ready. The renter was told 2 to 12 hours.', v_labels)
     where related_table = 'rideshare_doc_requests' and related_id = k.id and task_type = 'rideshare_docs' and status in ('open', 'in_progress', 'waiting');
  end loop;
end $$;

revoke all on function public.server_rideshare_docs_request(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_rideshare_docs_request(uuid, jsonb) to service_role;
