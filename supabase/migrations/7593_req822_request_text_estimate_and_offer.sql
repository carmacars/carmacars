-- 7593 (REQ-822, Abbas Dec 6): the text after a request says all three points, as the page and the email do: it is a request, the
-- price is an estimate, a salesperson sends the offer. 6412 (REQ-822's own 6144 before it) had kept only the first. SCHEMA_MARKER 7593.
update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking, and the price is an estimate that may change. A salesperson will send you an offer. Verify your ID to accept it faster: {{link}}'
 where code = 'renter_request_received';
