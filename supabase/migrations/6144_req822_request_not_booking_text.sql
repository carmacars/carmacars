-- REQ-822: the request received text and email preheader say a request is not a booking and a salesperson sends an offer.
update sms_templates
   set body = 'CarmaCars: we have your request {{booking_number}} for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking, and the price is an estimate. A salesperson will send you an offer. Track it: {{link}}'
 where code = 'renter_request_received';
update notification_catalogue
   set preheader = 'This is a request, not a booking. A salesperson will send you an offer.'
 where code = 'renter_request_received';
