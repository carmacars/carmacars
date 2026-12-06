-- 99: 5772 owner lead steps: meeting, car drop-off, transfer method (REQ-692). Fixtures start with "os7".
select test.suite('99 req692 owner lead steps');

update program_settings set phone_enabled = true;
-- other files set the lead cap to 1: this file claims two leads for one person
update sales_lead_settings set lead_cap_base = greatest(lead_cap_base, 5), lead_cap_max = greatest(lead_cap_max, 5) where id;
select test.mk_user('os7_admin', 'admin');
select test.mk_user('os7_s1', 'va', 'sales');
select test.mk_user('os7_s2', 'va', 'sales');
create function test.os7(p_user text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', 'va_do', 'lead_owner_step', p) $$;

insert into leads (id, kind, name, email, phone, source, message, status, created_at)
values (test.id('lead:os7o'), 'owner_program', 'Os Owner', 'os7.owner@example.test', '416-555-0881', 'web', 'I have a Civic', 'new', now() - interval '20 minutes'),
       (test.id('lead:os7r'), 'contact', 'Os Renter', 'os7.renter@example.test', '416-555-0882', 'web', 'A car please', 'new', now() - interval '20 minutes');
select app.door(test.id('os7_s1'), 'aal2', 'va_do', 'lead_claim', jsonb_build_object('lead', test.id('lead:os7o')));
select app.door(test.id('os7_s1'), 'aal2', 'va_do', 'lead_claim', jsonb_build_object('lead', test.id('lead:os7r')));

select test.throws('only owner leads', format($$select test.os7('os7_s1', jsonb_build_object('lead', %L, 'step', 'meeting', 'mode', 'ask'))$$, test.id('lead:os7r')), 'These steps are for owner leads');
select test.throws('claim first: another salesperson cannot use the steps (the lead is hidden)', format($$select test.os7('os7_s2', jsonb_build_object('lead', %L, 'step', 'meeting', 'mode', 'ask'))$$, test.id('lead:os7o')), 'Lead not found');

-- ask: a text is queued, naming no phone number or email address
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'meeting', 'mode', 'ask'));
select test.eq('ask: a text is queued to the owner', (select count(*) from phone_outbox where to_number = '+14165550881' and status = 'queued' and body like '%short meeting%')::int, 1);
select test.ok('ask: the text has no phone number or email address', not exists (select 1 from phone_outbox where to_number = '+14165550881' and (body ~ '\d{3}[- .]?\d{3}[- .]?\d{4}' or body ~ '@')));
select test.ok('ask: the lead page says it was asked', (app.door(test.id('os7_s1'), 'aal2', 'va_read', 'sales_lead', jsonb_build_object('id', test.id('lead:os7o'))) #> '{owner_steps,meeting,asked_at}') is not null);
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'dropoff', 'mode', 'ask'));
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'transfer', 'mode', 'ask'));
select test.eq('ask: a text per step', (select count(*) from phone_outbox where to_number = '+14165550881' and status = 'queued')::int, 3);

-- enter
select test.throws('enter: the meeting needs a time', format($$select test.os7('os7_s1', jsonb_build_object('lead', %L, 'step', 'meeting', 'mode', 'enter', 'at', 'soon'))$$, test.id('lead:os7o')), 'Enter the day and time');
select test.throws('enter: a time that passed is refused', format($$select test.os7('os7_s1', jsonb_build_object('lead', %L, 'step', 'meeting', 'mode', 'enter', 'at', (now() - interval '2 days')::text))$$, test.id('lead:os7o')), 'That time has passed');
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'meeting', 'mode', 'enter', 'at', (now() + interval '2 days')::text));
select test.eq('meeting: the lead is Call booked, with a To do due then',
  (select sales_outcome from leads where id = test.id('lead:os7o')) || '/' || (select count(*) from tasks where task_type = 'owner_lead_step' and related_id = test.id('lead:os7o') and queue = 'sales'), 'call_booked/1');
select test.throws('drop-off: the place is needed', format($$select test.os7('os7_s1', jsonb_build_object('lead', %L, 'step', 'dropoff', 'mode', 'enter', 'at', (now() + interval '3 days')::text))$$, test.id('lead:os7o')), 'Enter the place for the drop-off%');
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'dropoff', 'mode', 'enter', 'at', (now() + interval '3 days')::text, 'place', 'Parking lot, Example St'));
select test.eq('drop-off: a To do for Fleet', (select count(*) from tasks where task_type = 'owner_lead_step' and related_id = test.id('lead:os7o') and queue = 'fleet')::int, 1);
select test.throws('transfer: only a real method', format($$select test.os7('os7_s1', jsonb_build_object('lead', %L, 'step', 'transfer', 'mode', 'enter', 'method', 'none'))$$, test.id('lead:os7o')), 'Choose the transfer method');
select test.os7('os7_s1', jsonb_build_object('lead', test.id('lead:os7o'), 'step', 'transfer', 'mode', 'enter', 'method', 'co_registrant'));
select test.eq('the lead page carries all three steps',
  (select (j #>> '{owner_steps,meeting,at}') is not null and (j #>> '{owner_steps,dropoff,place}') = 'Parking lot, Example St' and (j #>> '{owner_steps,transfer,method}') = 'co_registrant'
     from (select app.door(test.id('os7_s1'), 'aal2', 'va_read', 'sales_lead', jsonb_build_object('id', test.id('lead:os7o'))) j) x), true);
select test.ok('each step is logged on the lead', (select count(*) from lead_contacts where lead_id = test.id('lead:os7o') and note like any (array['Meeting booked%', 'Car drop-off set%', 'Transfer method chosen%'])) = 3);
