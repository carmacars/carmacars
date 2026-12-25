-- 7752 (REQ-1106, REQ-822): the text after a request says every point the owner asked for. 7593 (REQ-822: a request, an estimate, an
-- offer follows) replaced 7531's text and dropped its line about turning the request into an instant booking (REQ-1106).
-- SCHEMA_MARKER 7752.
update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking, and the price is an estimate that may change. A salesperson will send you an offer. To turn it into an instant booking, complete your profile and verify your ID: {{link}}'
 where code = 'renter_request_received';
