-- 6412 (REQ-985, Abbas Dec 11): "when people submit requests, they get notified that they can turn their request into a real offer by
-- completing their profile." The request received text and the push/preheader say it (the email and the sent page say it in their own files).
-- No email address or phone number in the words (REQ-613). SCHEMA_MARKER 6412.
update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking. Complete your profile and verify your ID to turn it into a real offer: {{link}}'
 where code = 'renter_request_received';
update notification_catalogue
   set preheader = 'This is a request, not a booking. Complete your profile to turn it into a real offer.'
 where code = 'renter_request_received';
