-- 8054 (REQ-1122): the privacy policy says what the app does with a phone's location. Google Play refuses an app that reads it with the app
-- closed (staff on shift) while its policy is silent. Same text as docs/source/website_terms_policies.md, section 2; a database without the
-- site's texts is left alone. Facts: app.location_state (who, when), the daily clean-up of person_locations and location_job_points (30 days).
-- Test: supabase/tests/62_contact_capture.sql
update site_content_blocks
   set body = replace(body, 'The Tracker records the vehicle''s location continuously for the whole rental', $t$**Location in our app.** If you are staff, accept our monitoring policy and allow it, the app collects your phone's location while you are on shift or on a job, also when the app is closed or not in use, to show you on our team's live map. If you are a renter or a car owner and allow it, the app or site shares your location with our team only while it is open, two hours either side of a pickup or return, so we can meet you. We keep only where you are now, and the points of each job, pickup or return for 30 days. You can turn it off at any time in your profile or in your phone's settings.

The Tracker records the vehicle's location continuously for the whole rental$t$), updated_at = now()
 where block_key = 'legal.privacy' and body like '%The Tracker records the vehicle''s location continuously for the whole rental%' and body not like '%**Location in our app.**%';
update site_content_blocks set data = data || jsonb_build_object('last_updated', to_char(app.today(), 'FMMonth FMDD, YYYY')), updated_at = now()
 where block_key = 'legal.meta' and exists (select 1 from site_content_blocks where block_key = 'legal.privacy' and body like '%**Location in our app.**%');
