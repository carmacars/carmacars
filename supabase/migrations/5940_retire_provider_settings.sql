-- 5940 (Dec 4 2026, owner: "most of the stuff in the settings usage area is now irrelevant"): Settings > Usage no longer
-- lists providers the site does not use. The site's AI runs only on the server's own model (REQ-732), so Workers AI and
-- the Claude assistant have no allowance; Supabase egress is not billed on our own server. Rows are turned off, not
-- deleted, so old readings, alerts and decisions stay readable. Open alerts for them are closed with the reason.
update usage_services set enabled = false
 where service in ('workers_ai', 'claude', 'supabase_egress', 'workers_cpu', 'cf_email');

update usage_alerts set dismissed_at = now(), emailed_at = coalesce(emailed_at, now()), texted_at = coalesce(texted_at, now()),
       dismissed_reason = 'Closed (5940): the site''s AI runs on the server''s own model, and egress is not billed on our own server.'
 where dismissed_at is null and service in ('workers_ai', 'claude', 'supabase_egress');
