-- 5644 (R50 hotfix 3). REQ-016, REQ-349 (Abbas, Dec 4 19:56 Toronto): "customer service, as well as all VA staff that are on
-- salary and not commission-based, should get alerted instantly. Sales get alerted after."
-- A new booking request now alerts at once every active customer service, fleet and finance staff member (the salaried
-- functions; before: customer service only). Sales are told after the wait in Program settings (request_sales_after_minutes,
-- 15 minutes, 5641) by the open-to-Sales notice, as before. New-lead alerts are the lead-routing thread's (5770 to 5774).
update notification_catalogue set
  also_sent_to = array['staff_va_fleet', 'staff_va_finance'],
  trigger_text = 'A booking row is created with status requested (booking event requested). Sent at once to every active customer service, fleet and finance staff member (salaried staff); Sales are told after the wait set in Program settings (15 minutes). Immediate, never batched.'
 where code = 'staff_booking_request_new';
