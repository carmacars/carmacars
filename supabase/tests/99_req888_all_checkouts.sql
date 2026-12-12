-- 99: REQ-888 (6415): the staff check-ins and check-outs list shows EVERY car on rent, not only 4. Fixtures start with "ac".
select test.suite('99 req888 every check-out is listed');

select test.mk_user('ac_fleet', 'va', 'fleet');
select test.mk_owner('ac_o');
select test.mk_renter('ac_r');
select test.mk_vehicle('ACV1', 'ac_o');
select test.mk_vehicle('ACV2', 'ac_o');
select test.mk_vehicle('ACV3', 'ac_o');
select test.mk_vehicle('ACV4', 'ac_o');
select test.mk_vehicle('ACV5', 'ac_o');
select test.mk_vehicle('ACV6', 'ac_o');
select test.mk_booking('AC-1', 'ACV1', 'ac_r', '2031-05-01 10:00', '2031-06-01 10:00', 'on_rent');
select test.mk_booking('AC-2', 'ACV2', 'ac_r', '2031-05-01 10:00', '2031-06-02 10:00', 'on_rent');
select test.mk_booking('AC-3', 'ACV3', 'ac_r', '2031-05-01 10:00', '2031-06-03 10:00', 'on_rent');
select test.mk_booking('AC-4', 'ACV4', 'ac_r', '2031-05-01 10:00', '2031-06-04 10:00', 'on_rent');
select test.mk_booking('AC-5', 'ACV5', 'ac_r', '2031-05-01 10:00', '2031-06-05 10:00', 'on_rent');
select test.mk_booking('AC-6', 'ACV6', 'ac_r', '2031-05-01 10:00', '2031-06-06 10:00', 'on_rent');

select test.eq('all six cars on rent are listed as check-outs',
  (select count(*) from jsonb_array_elements(app.handovers_due(test.id('ac_fleet'), '{}'::jsonb)) x
    where x ->> 'kind' = 'return' and x ->> 'booking_number' like 'AC-%'), 6::bigint);
