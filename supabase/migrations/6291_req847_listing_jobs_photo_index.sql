-- REQ-847 (Dec 11): Admin > Gemini studio answered "servers are busy" on every load for over 30 minutes.
-- Its list (app.studio_waiting_photos, 5740) and the render jobs (app.photo_r48_regate_queue and others) look up each photo's
-- render job by listing_jobs.vehicle_photo_id, and no index starts with that column (listing_jobs_one_open starts with
-- intake_id), so each waiting photo read the whole job table and the page ran past the API's 8 s limit. With the partner cars'
-- photos the table grew. One index on the photo, the kind and the newest job answers every one of those lookups.
create index if not exists listing_jobs_photo_kind_idx on listing_jobs (vehicle_photo_id, kind, created_at desc)
  where vehicle_photo_id is not null;
