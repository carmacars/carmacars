-- 6641 (REQ-075; Dec 12 2026, live audit run 48960334086): tracker events, renter notices and owner notices are on.
-- 3320 added events_on default false ("the trackers are not installed yet"). REQ-075 says alerts fire once trackers are installed,
-- and the live audit found the row still off. With no tracker sending data nothing happens; the first tracker that does gets its
-- alerts and notices without anyone having to find the switch. Admin can still turn any of the three off in Tracking settings.
-- SCHEMA_MARKER 6641.
update tracker_settings set events_on = true, renter_notices = true, owner_notices = true
 where not events_on or not renter_notices or not owner_notices;
