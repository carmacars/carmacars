-- 99: REQ-863 (migration 6372): an Admin moves an account's sign-in email to a new address (same user, same data).
-- Fixtures start with "r863". Fictional people only.
select test.suite('99 req863 signin email');
select test.mk_user('r863_admin', 'admin');
select test.mk_user('r863_cs', 'va', 'cs');
select test.mk_user('r863_u', 'renter');
select test.mk_user('r863_other', 'renter');
create function test.r863_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'account_email_change', p) $$;

select test.throws('customer service does not change a sign-in email',
  format($$select test.r863_do('r863_cs', jsonb_build_object('user', %L, 'email', 'new.r863@example.test', 'reason', 'owner asked'))$$, test.id('r863_u')), 'An Admin changes');
select test.throws('a reason is needed',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', 'new.r863@example.test', 'reason', 'x'))$$, test.id('r863_u')), 'reason');
select test.throws('an address another account signs in with is refused',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', (select email from users where id = test.id('r863_other')), 'reason', 'owner asked'))$$, test.id('r863_u')), 'another account');
select test.throws('a bad address is refused',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', 'nope', 'reason', 'owner asked'))$$, test.id('r863_u')), 'email address');

create temp table r863 as select test.r863_do('r863_admin', jsonb_build_object('user', test.id('r863_u'), 'email', 'New.R863@Example.test', 'reason', 'owner asked for a new address')) r;
select test.eq('the same user takes the new address, in lower case', (select email from users where id = test.id('r863_u')) || '/' || (select r ->> 'user_id' from r863), 'new.r863@example.test/' || test.id('r863_u')::text);
select test.eq('run again: nothing changes, the user comes back for the sign-in',
  (test.r863_do('r863_admin', jsonb_build_object('user', test.id('r863_u'), 'email', 'new.r863@example.test', 'reason', 'owner asked for a new address')) ->> 'changed') || '/'
  || (select r ->> 'old_email' is not null from r863)::text, 'false/true');
