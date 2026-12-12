-- 6642 (REQ-606; Dec 12 2026, live audit run 48960334086): every typed Blind Spot box has a log row.
-- 5561 added the edit log with a trigger; a box typed before it existed has no row. One row each (the box, its value, the original
-- the form printed, who set it, when), so the history is complete. Rows that already have a log row are left alone.
-- SCHEMA_MARKER 6642.
insert into blindspot_box_override_log (booking_id, box, old_value, new_value, original, by_user, at)
select o.booking_id, o.box, null, o.value, o.original, o.set_by, o.set_at
  from blindspot_box_overrides o
 where not exists (select 1 from blindspot_box_override_log l where l.booking_id = o.booking_id and l.box = o.box);
