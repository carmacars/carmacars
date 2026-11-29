-- 5400 (REQ-144, REQ-005): the studio steps are claimed, and the sample stand-ins open on the side profile.
-- The owner (Nov 29 04:11): "the photos are still not set up properly, car is still facing the wrong way and the cars arent
-- generated in the correct angles and the cutouts arent in the home page, we've discussed this plenty of times."
-- Live (photo_standard render_queue, build a2ee8438, Nov 29 09:20 UTC): state not_claimed, 24 studio steps due (the oldest
-- since Nov 25 21:47), 21 views with no step, the photo budget unspent, Gemini 1924 calls left, last_claim_jobs 4 and
-- last_studio_claim_at null: every claim of the worker since 5370 was full and held no studio step.
--   1. The cause: the claim's ORDER BY (2530, now app.worker_claim_listing_jobs_pre5370) ranks by kind first (decode_vin 0,
--      draft_copy 1, process_photo 2, every other kind 3, plate_auto 4) and only then by next_attempt_at, and takes
--      p_limit rows (the worker asks for 4). Its WHERE admits the due studio steps (the budget is not spent), but any 4 due
--      steps of a kind ranked ahead, or of rank 3 and older, fill the claim, so a studio step is never reached. The batch of
--      the job (listing_photo_r45_batch 24) is then full of due steps that never run, so app.job_photo_r48 queues no other
--      view (the 21 views with no step). The 5370 test claimed 50 at a time and missed it.
--      Fix: half of every claim (p_limit / 2, so 2 of the worker's 4) goes to the oldest due studio steps first; the rest of
--      the claim keeps the old order. Other work still moves, and the studio steps can no longer be starved.
--   2. photo_render_queue_state names the due steps that rank ahead of the studio steps, by kind ('ahead'), and the
--      not_claimed reason gives them, so a full claim is never a mystery again.
--   3. The studio stand-ins of a car without its own photos (app.vehicle_studio_photos) still opened on the front
--      three-quarter ("lead"), and its card cover (app.vehicle_studio_cover) was the lead too: the sample order is the side
--      profile first (features/car/studio.ts SHOTS, app.photo_render_order, 5270). Now the side profile first and the cover.
-- Tests: supabase/tests/99_req144_studio_claim.sql. SCHEMA_MARKER 5400. Re-run safe.
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5400: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. half of every claim for the oldest due studio steps
select pg_temp.patch_fn('app.worker_claim_listing_jobs_pre5370(text, integer, timestamptz)'::regprocedure,
  $q$     order by case x.kind when 'decode_vin' then 0$q$,
  $q$     -- 5400 (REQ-144): the oldest due studio steps take half of the claim first, so other kinds never starve them
     order by (x.kind = 'photo_r45' and x.id in (
                select y.id from listing_jobs y
                 where y.kind = 'photo_r45' and y.status = 'queued' and y.next_attempt_at <= p_now and v_photo_ok
                 order by y.next_attempt_at, y.created_at
                 limit greatest(coalesce(p_limit, 1), 1) / 2)) desc,
              case x.kind when 'decode_vin' then 0$q$);

-- ================================================================ 2. the render queue names what fills the claim
create or replace function app.photo_claim_ahead(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- the due steps the claim's kind order puts before the oldest due studio step, by kind
  with o as (select min(j.next_attempt_at) t from listing_jobs j where j.kind = 'photo_r45' and j.status = 'queued' and j.next_attempt_at <= p_now),
       r as (select x.kind, case x.kind when 'decode_vin' then 0 when 'draft_copy' then 1 when 'process_photo' then 2 when 'plate_auto' then 4 else 3 end k,
                    x.next_attempt_at t
               from listing_jobs x
              where x.kind <> 'photo_r45'
                and ((x.status = 'queued' and x.next_attempt_at <= p_now)
                     or (x.status = 'running' and x.locked_at < p_now - make_interval(mins => (app.settings(app.local_date(p_now))).listing_job_lock_minutes)
                         and x.attempts < x.max_attempts)))
  select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb)
    from (select r.kind, count(*) n from r, o where o.t is not null and (r.k < 3 or (r.k = 3 and r.t <= o.t)) group by r.kind) a
$$;
revoke all on function app.photo_claim_ahead(timestamptz) from public, anon, authenticated;
grant execute on function app.photo_claim_ahead(timestamptz) to service_role;

select pg_temp.patch_fn('app.photo_render_queue_state(timestamptz)'::regprocedure,
  $q$v_why := format('The worker asks (last %s) but takes no studio step: the claim passes them over.',
                    to_char(w.claimed_at at time zone 'America/Toronto', 'Mon DD HH24:MI'));$q$,
  $q$v_why := format('The worker asks (last %s) but takes no studio step: other due steps fill every claim (%s).',
                    to_char(w.claimed_at at time zone 'America/Toronto', 'Mon DD HH24:MI'),
                    coalesce((select string_agg(e.key || ' ' || e.value, ', ' order by e.key) from jsonb_each_text(app.photo_claim_ahead(p_now)) e), 'none ahead'));$q$);
select pg_temp.patch_fn('app.photo_render_queue_state(timestamptz)'::regprocedure,
  $q$    'gemini_left', v_left);$q$,
  $q$    'gemini_left', v_left, 'ahead', app.photo_claim_ahead(p_now));$q$);

-- ================================================================ 3. the stand-ins in the sample order, the side profile the cover
create or replace function app.vehicle_studio_photos(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'path', '/sample-photos/studio/' || app.studio_shape(v.id) || '/' || app.studio_paint(v.colour) || '/' || s.k || '/'
                   || replace(left(btrim(regexp_replace(upper(coalesce(v.model, 'car')), '[^A-Z0-9 &.-]+', ' ', 'g')), 24), ' ', '%20') || '.svg',
           'alt', left(format('Representative studio image of a %s %s like the %s, %s', app.studio_paint(v.colour), app.sample_body_label(app.sample_body_key(v.id)),
                              concat_ws(' ', case when not v.year_approximate then v.year::text end, v.make, v.model), s.view), 200),
           'width', 1800, 'height', 1200, 'shot', s.shot, 'label', coalesce(st.label, s.view), 'is_cover', s.n = 1, 'sample', true, 'studio', true)
         order by s.n), '[]'::jsonb)
    from vehicles v
    -- REQ-144 (5400): the sample order, the side profile first (features/car/studio.ts SHOTS, app.photo_render_order)
    cross join (values (1, 'side', 'left', 'side profile'), (2, 'lead', 'front_left', 'front three-quarter view'), (3, 'rear34', 'rear_left', 'rear three-quarter view'),
                       (4, 'front', 'front', 'from the front'), (5, 'rear', 'rear', 'from the rear'), (6, 'dash', 'dashboard', 'dashboard and steering wheel'),
                       (7, 'seats', 'front_seats', 'seats'), (8, 'wheel', 'wheel', 'wheel')) s(n, k, shot, view)
    left join listing_shot_types st on st.code = s.shot
   where v.id = p_vehicle
$$;

create or replace function app.vehicle_studio_cover(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
           'path', '/sample-photos/studio/' || app.studio_shape(v.id) || '/' || app.studio_paint(v.colour) || '/' || s.k || '/'
                   || replace(left(btrim(regexp_replace(upper(coalesce(v.model, 'car')), '[^A-Z0-9 &.-]+', ' ', 'g')), 24), ' ', '%20') || '.svg',
           'alt', left(format('Representative studio image of a %s %s like the %s, %s', app.studio_paint(v.colour), app.sample_body_label(app.sample_body_key(v.id)),
                              concat_ws(' ', case when not v.year_approximate then v.year::text end, v.make, v.model), s.view), 200),
           'width', 1800, 'height', 1200, 'shot', s.shot, 'label', coalesce(st.label, s.view), 'is_cover', true, 'sample', true, 'studio', true)
    from vehicles v
    -- REQ-144 (5400): the cover is the side profile, as the sample cars' cover
    cross join (values ('side', 'left', 'side profile')) s(k, shot, view)
    left join listing_shot_types st on st.code = s.shot
   where v.id = p_vehicle
$$;

-- the landing pages' nearby and other links: pages with the same sort_order kept the table's physical order, so the
-- snapshot written below and a live read could list them differently (47_seo_speed); the slug breaks the tie
select pg_temp.patch_fn('app.public_seo_page(text)'::regprocedure,
  $q$order by n.sort_order), '[]'::jsonb)$q$,
  $q$order by n.sort_order, n.slug), '[]'::jsonb)$q$);

-- the listing rows and the landing pages' snapshots carry the new first photo and cover
do $$
begin
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
  perform app.seo_snapshot_refresh();
exception when undefined_function then null;
end $$;
