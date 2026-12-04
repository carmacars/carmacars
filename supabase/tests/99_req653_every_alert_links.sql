-- 99_req653: the in-app alerts the whole suite raised each carry a link (REQ-653). No fixtures: it reads what the base files left.
-- A ratchet: the types below still raise alerts with no link (found Dec 4, REQ-653 stays open until each carries its record's
-- page, then it leaves this list). A NEW alert type with no link fails here.
select test.suite('99 req653 every alert links');

create temp table al653_gap(code text primary key);
insert into al653_gap values ('admin_call_invite'), ('investor_notice_received'), ('investor_return_paid'), ('investor_statement_ready'),
  ('owner_master_agreement_ready'), ('owner_plate_needed'), ('owner_toll_ticket'), ('renter_continue_request'), ('renter_named_to_authority'),
  ('renter_offer_ready'), ('renter_recovery_request'), ('staff_access_suspended'), ('staff_calendar_feed_failing'), ('staff_chat_waiting'),
  ('staff_commission_approved'), ('staff_commission_paid'), ('staff_pay_statement');

select test.ok('the base files raised in-app alerts to check', (select count(*) > 50 from notifications));
select test.eq('alert types raised with no link, beyond the known gaps: ' || coalesce((select string_agg(code, ', ' order by code)
    from (select distinct code from notifications where (url is null or btrim(url) = '') and code not in (select code from al653_gap)) x), 'none'),
  (select count(distinct code) from notifications where (url is null or btrim(url) = '') and code not in (select code from al653_gap)), 0::bigint);
select test.eq('every alert about a booking opens that booking (not a portal home): ' || coalesce((select string_agg(distinct n.code || ' ' || n.user_id::text, ', ') from notifications n where n.entity = 'booking' and n.entity_id is not null and n.code <> 'renter_google_review_request' and app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id) ~ '^/(admin|staff)?/?$'), ''),
  (select count(*) from notifications n where n.entity = 'booking' and n.entity_id is not null and n.code <> 'renter_google_review_request'  -- that one opens Google's review page
     and app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id) ~ '^/(admin|staff)?/?$'), 0::bigint);
