-- REQ-1529: how often each staff alert may repeat about the same thing (7972 added the columns). A new rule sets repeats in its migration;
-- supabase/tests/99_r35w_booking_ops.sql fails when one does not.
update staff_alert_rules set repeats = 'hours:2', matter = 'waiting' where rule in ('staff_unanswered', 'lead_unanswered');
update staff_alert_rules set repeats = 'hours:12' where rule in ('field_job_not_covered', 'job_late');
update staff_alert_rules set repeats = 'hours:20' where rule in ('texts_not_sending', 'staff_hot_visitor', 'visitor_signal', 'fee_evidence_needed', 'partner_car_check');
update staff_alert_rules set repeats = 'each' where repeats is null;
alter table staff_alert_rules add constraint staff_alert_rules_repeats_check check (repeats ~ '^(each|hours:[0-9]+)$');
