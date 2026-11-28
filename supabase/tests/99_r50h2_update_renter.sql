-- 99: update_renter (migration 5245, REQ-149): the connector sets or clears a renter's phone and changes the email, previewed
-- then confirmed, Admin only, logged before and after with the email and phone masked; a renter with no phone keeps the
-- bookings and gets no text. Fixtures start with "rc_".
select test.suite('99 r50h2 update renter');
create temp table rc_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;

select test.mk_user('rc_admin', 'admin');
select test.mk_user('rc_admin2', 'admin');
select test.mk_user('rc_cs', 'va', 'cs');
select test.mk_owner('rc_owner');
select test.mk_vehicle('rc_car', 'rc_owner');
select test.mk_renter('rc_ari');
select test.mk_renter('rc_nolog', false);
select test.mk_booking('CC-RC0001', 'rc_car', 'rc_ari', '2026-12-10 10:00', '2026-12-14 10:00', 'confirmed');
update renters set mobile = '+16475550188' where id = test.id('renter:rc_ari');
update drivers set mobile = '+16475550188' where renter_id = test.id('renter:rc_ari') and is_account_holder;
update users set phone = '+16475550188' where id = test.id('rc_ari');

create table test.rc (k text primary key, v jsonb);
create function test.rch(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
create function test.rcv(p text) returns jsonb language sql stable as $$ select v from test.rc where k = p $$;
select app.api_key_create(test.id('rc_admin'), test.id('rc_admin'), 'Laptop', array['admin:read', 'admin:write'], test.rch('cc_live_rc_full'), 'cc_live_rc');
select app.api_key_create(test.id('rc_admin'), test.id('rc_admin'), 'Read only', array['admin:read'], test.rch('cc_live_rc_read'), 'cc_live_rcr');
select app.api_key_create(test.id('rc_admin2'), test.id('rc_admin2'), 'Old admin', array['admin:read', 'admin:write'], test.rch('cc_live_rc_gone'), 'cc_live_rcg');
delete from user_roles where user_id = test.id('rc_admin2') and role = 'admin';

-- ================================================================ 1. who may
select test.eq('a key whose person is no longer an Admin is refused',
  (app.api_call(test.rch('cc_live_rc_gone'), 'update_renter', '{"booking": "CC-RC0001", "changes": {"phone": null}}', 'test') ->> 'status')::int, 403);
select test.eq('a key without the Act as the Admin scope is refused',
  (app.api_call(test.rch('cc_live_rc_read'), 'update_renter', '{"booking": "CC-RC0001", "changes": {"phone": null}}', 'test') ->> 'status')::int, 403);
select test.throws('customer service does not use it', $$select app.renter_contact_update(test.id('rc_cs'), '{"booking": "CC-RC0001", "changes": {"phone": null}}')$$, '%Only an Admin%');
select test.eq('the phone is still there after the refusals', (select mobile from renters where id = test.id('renter:rc_ari')), '+16475550188');

-- ================================================================ 2. preview changes nothing
insert into test.rc select 'pv', app.api_call(test.rch('cc_live_rc_full'), 'update_renter', '{"booking": "cc-rc0001", "changes": {"phone": null}}', 'test');
select test.eq('the preview: a preview_id, the phone before and after',
  ((test.rcv('pv') #>> '{result,preview}'), (test.rcv('pv') #>> '{result,before,phone}'), (test.rcv('pv') #>> '{result,after,phone}') is null)::text, '(true,+16475550188,t)');
select test.eq('the preview changed nothing (renter, driver, account, history)',
  (select (r.mobile, d.mobile, u.phone)::text from renters r join drivers d on d.renter_id = r.id and d.is_account_holder join users u on u.id = r.user_id where r.id = test.id('renter:rc_ari'))
  || '/' || (select count(*) from audit_log where entity_id = test.id('renter:rc_ari')::text and action in ('renter_edit', 'renter_contact_update')),
  '(+16475550188,+16475550188,+16475550188)/0');
select test.eq('the other arguments: refused with the reason',
  app.api_call(test.rch('cc_live_rc_full'), 'update_renter', jsonb_build_object('booking', 'cc-rc0001', 'changes', jsonb_build_object('phone', '416 555 0100'), 'confirm', true,
    'preview_id', test.rcv('pv') #>> '{result,preview_id}'), 'test') ->> 'error', 'The arguments differ from the preview: preview again with these');

-- ================================================================ 3. confirm clears the phone
insert into test.rc select 'cf', app.api_call(test.rch('cc_live_rc_full'), 'update_renter', jsonb_build_object('booking', 'cc-rc0001', 'changes', jsonb_build_object('phone', null),
  'confirm', true, 'preview_id', test.rcv('pv') #>> '{result,preview_id}'), 'test');
select test.eq('confirmed: done', test.rcv('cf') #>> '{result,done}', 'true');
select test.eq('the phone is cleared on the renter, the account holder driver and the unverified account phone',
  (select (r.mobile is null, d.mobile is null, u.phone is null)::text from renters r join drivers d on d.renter_id = r.id and d.is_account_holder join users u on u.id = r.user_id where r.id = test.id('renter:rc_ari')), '(t,t,t)');
select test.eq('the renter keeps the rest: name, email, licence, the booking', (select (r.legal_name, r.email, d.licence_class, b.status)::text from renters r
  join drivers d on d.renter_id = r.id and d.is_account_holder join bookings b on b.renter_id = r.id where r.id = test.id('renter:rc_ari')), '("Rc Ari",rc_ari@example.test,G,confirmed)');
select test.eq('the preview is used once', (app.api_call(test.rch('cc_live_rc_full'), 'update_renter', jsonb_build_object('booking', 'cc-rc0001', 'changes', jsonb_build_object('phone', null),
  'confirm', true, 'preview_id', test.rcv('pv') #>> '{result,preview_id}'), 'test') ->> 'error'), 'This preview was already used: preview again');
select test.eq('the audit row: before with the phone, after without',
  (select (a.actor_user_id = test.id('rc_admin'), a.before ->> 'phone', a.after ->> 'phone' is null)::text from audit_log a where a.action = 'renter_contact_update' and a.entity_id = test.id('renter:rc_ari')::text),
  '(t,+16475550188,t)');
select test.eq('the connector log: the preview and the confirm, before and after kept',
  (select string_agg(c.tool || ':' || (c.before is not null) || (c.after is not null), ',' order by c.created_at) from api_calls c where c.target = 'cc-rc0001' and c.ok), 'update_renter:preview:truetrue,update_renter:truetrue');
select test.eq('the connector''s logs and previews hold no full phone or email',
  (select count(*) from api_calls c where c.tool like 'update_renter%' and (c.args::text || coalesce(c.before::text, '') || coalesce(c.after::text, '')) ~ '6475550188|rc_ari@example')
  + (select count(*) from api_previews v where v.tool = 'update_renter' and (coalesce(v.before::text, '') || coalesce(v.after::text, '')) ~ '6475550188|rc_ari@example'), 0::bigint);
select test.eq('a text to a renter with no phone is simply not sent',
  (select app.phone_outbox_put(r.mobile, 'Test', 'booking', test.id('booking:CC-RC0001'), r.id) is null from renters r where r.id = test.id('renter:rc_ari')), true);

-- ================================================================ 4. set the phone and change the email
create function test.rc_do(p jsonb) returns jsonb language plpgsql as $$
declare v jsonb := app.api_call(test.rch('cc_live_rc_full'), 'update_renter', p, 'test');
begin
  if not coalesce((v ->> 'ok')::boolean, false) then return v; end if;
  return app.api_call(test.rch('cc_live_rc_full'), 'update_renter', p || jsonb_build_object('confirm', true, 'preview_id', v #>> '{result,preview_id}'), 'test');
end $$;
select test.rc_do(jsonb_build_object('renter_id', test.id('renter:rc_ari'), 'changes', jsonb_build_object('phone', '(416) 555-0123', 'email', 'Ari.New@Example.test')));
select test.eq('set: the phone stored as +1 and ten digits, the email lower case, on the account too',
  (select (r.mobile, d.mobile, r.email, u.email)::text from renters r join drivers d on d.renter_id = r.id and d.is_account_holder join users u on u.id = r.user_id where r.id = test.id('renter:rc_ari')),
  '(+14165550123,+14165550123,ari.new@example.test,ari.new@example.test)');
select test.eq('found by email too', test.rc_do('{"renter_email": "ARI.NEW@example.test", "changes": {"legal_name": "Ari Example"}}') #>> '{result,result,legal_name}', 'Ari Example');
select test.eq('a phone that is not a phone is refused', test.rc_do('{"booking": "CC-RC0001", "changes": {"phone": "12"}}') ->> 'error', 'The phone does not look right: give it with the area code, for example 416 555 0123');
select test.eq('an email on file with another renter is refused', test.rc_do('{"booking": "CC-RC0001", "changes": {"email": "rc_nolog@example.test"}}') ->> 'status', '400');
select test.eq('a renter who signs in keeps an email', test.rc_do('{"booking": "CC-RC0001", "changes": {"email": null}}') ->> 'error', 'This renter signs in with the email: give the new email instead of clearing it');
select test.eq('a renter with no sign-in: the email can be cleared',
  test.rc_do(jsonb_build_object('renter_id', test.id('renter:rc_nolog'), 'changes', jsonb_build_object('email', null))) #>> '{result,done}', 'true');
select test.eq('and it is cleared', (select email is null from renters where id = test.id('renter:rc_nolog')), true);
select test.eq('an unknown renter: 404', test.rc_do('{"booking": "CC-RC9999", "changes": {"phone": null}}') ->> 'status', '404');
select test.eq('other fields are refused', test.rc_do('{"booking": "CC-RC0001", "changes": {"date_of_birth": "1990-01-01"}}') ->> 'error', 'Give changes with phone, email or legal_name, and only those');

-- ================================================================ 5. review fixes (migration 5246)
select test.eq('previews keep a hash, not the arguments: no phone or email in api_previews',
  (select count(*) from api_previews v where v.tool = 'update_renter' and v.args::text ~ '416|555|@') || '/' || (select count(*) from api_previews v where v.tool = 'update_renter' and v.args ? 'sha256' and length(v.args ->> 'sha256') = 64), '0/' || (select count(*) from api_previews where tool = 'update_renter'));
select test.ok('the hash does not depend on the order of the keys', app.renter_contact_args_hash('{"a": 1, "b": 2}') = app.renter_contact_args_hash('{"b": 2, "a": 1}')
  and app.renter_contact_args_hash('{"a": 1}') <> app.renter_contact_args_hash('{"a": 2}'));
select test.eq('a changed phone still fails the confirm (the hash differs)',
  test.rc_do('{"booking": "CC-RC0001", "changes": {"phone": "416 555 0100"}}') #>> '{result,done}', 'true');
-- the email of a user (a staff account) with no renter: refused for a renter with no sign-in, masked in the error and the log
select test.mk_user('rc_staffmail', 'admin');
update users set email = 'rc.staff@example.test' where id = test.id('rc_staffmail');
select test.eq('a renter with no sign-in cannot take the email of a staff or user account',
  test.rc_do(jsonb_build_object('renter_id', test.id('renter:rc_nolog'), 'changes', jsonb_build_object('email', 'RC.Staff@example.test'))) ->> 'status', '400');
select test.eq('and its email stays empty', (select email is null from renters where id = test.id('renter:rc_nolog')), true);
select test.throws('app.renter_edit itself refuses it too', format($$select app.renter_edit(%L, %L)$$, test.id('rc_admin'),
  jsonb_build_object('renter', test.id('renter:rc_nolog'), 'email', 'rc.staff@example.test')::text), '%already on file%');
select test.eq('the error masks the email: first letter and domain',
  test.rc_do(jsonb_build_object('renter_id', test.id('renter:rc_nolog'), 'changes', jsonb_build_object('email', 'rc.staff@example.test'))) ->> 'error',
  (select format('%s is already on file with %s: open that renter instead (or ask an Admin to merge the two)', u.full_name, app.esign_mask_email('rc.staff@example.test')) from users u where u.id = test.id('rc_staffmail')));
select test.eq('no plain email in the log errors',
  (select count(*) from api_calls c where c.tool like 'update_renter%' and (coalesce(c.error, '') || c.args::text) ~ 'rc\.staff@|rc_ari@|nolog@'), 0::bigint);
create temp table rc_bad as select app.api_call(test.rch('cc_live_rc_full'), 'update_renter', '{"booking": "CC-RC0001", "changes": {"phone": null}, "confirm": "maybe"}', 'test') as r;
select test.eq('a malformed confirm is logged as an error, not raised',
  (select r ->> 'ok' from rc_bad) || '/' || (select count(*) from api_calls c where c.tool = 'update_renter' and not c.ok and c.error like '%boolean%'), 'false/1');
-- an empty-string mobile counts as no phone for the signing text
update renters set mobile = '' where id = test.id('renter:rc_ari');
update users set phone = null where id = test.id('rc_ari');
insert into documents (id, kind, title, storage_bucket, storage_path, booking_id) values (test.id('doc:rc-ra'), 'rental_agreement', 'Rental agreement RA-RC-1', 'documents', 'rc/ra.pdf', test.id('booking:CC-RC0001'));
insert into signature_requests (id, document_id, provider, provider_envelope, status, sent_at) values (test.id('sr:rc-ra'), test.id('doc:rc-ra'), 'builtin', 'rc-ra', 'sent', now());
insert into rental_agreements (booking_id, agreement_number, template_version, status, document_id, document_sha256, signature_request_id, countersigner_name)
values (test.id('booking:CC-RC0001'), 'RA-RC-1', 'test', 'open', test.id('doc:rc-ra'), repeat('a', 64), test.id('sr:rc-ra'), 'CarmaCars');
insert into rental_agreement_signers (agreement_id, signer_role, signer_name, signer_email) select a.id, 'renter', 'Rc Ari', 'x@example.test' from rental_agreements a where a.agreement_number = 'RA-RC-1';
select test.throws('an empty mobile and no account phone: the renter has no mobile number (not a null status)',
  format($$select app.signing_link_send(%L, jsonb_build_object('booking', %L::text, 'channel', 'text'))$$, test.id('rc_admin'), test.id('booking:CC-RC0001')), '%no mobile number%');

select test.ok('the functions are for the server only', not has_function_privilege('authenticated', 'app.renter_contact_update(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.api_call_pre5245(text, text, jsonb, text)', 'execute'));
update program_settings p set api_access_enabled = s.e, api_calls_per_minute = s.n from rc_ps s where p.id = s.id;
