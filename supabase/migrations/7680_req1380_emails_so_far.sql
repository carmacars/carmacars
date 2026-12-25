-- 7680 (REQ-1380): the emails of the last 30 days are filed by the rules of 7678. SCHEMA_MARKER 7680.
update inbound_emails set automated = true
 where not automated and renter_id is null and owner_id is null and booking_id is null and received_at > now() - interval '30 days'
   and (app.email_sender_known(from_address)).kind = 'vendor' and app.email_is_bill(subject, body);
select app.job_comms_relink(now(), 30);
