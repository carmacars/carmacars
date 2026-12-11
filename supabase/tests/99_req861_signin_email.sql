-- 99: REQ-861 (migration 6372): an Admin moves an account's sign-in email to a new address (same user, same data).
-- Fixtures start with "r861". Fictional people only.
select test.suite('99 req861 signin email');
select test.mk_user('r861_admin', 'admin');
select test.mk_user('r861_cs', 'va', 'cs');
select test.mk_user('r861_u', 'renter');
select test.mk_user('r861_other', 'renter');
create function test.r861_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'account_email_change', p) $$;

select test.throws('customer service does not change a sign-in email',
  format($$select test.r861_do('r861_cs', jsonb_build_object('user', %L, 'email', 'new.r861@example.test', 'reason', 'owner asked'))$$, test.id('r861_u')), 'An Admin changes');
select test.throws('a reason is needed',
  format($$select test.r861_do('r861_admin', jsonb_build_object('user', %L, 'email', 'new.r861@example.test', 'reason', 'x'))$$, test.id('r861_u')), 'reason');
select test.throws('an address another account signs in with is refused',
  format($$select test.r861_do('r861_admin', jsonb_build_object('user', %L, 'email', (select email from users where id = test.id('r861_other')), 'reason', 'owner asked'))$$, test.id('r861_u')), 'another account');
select test.throws('a bad address is refused',
  format($$select test.r861_do('r861_admin', jsonb_build_object('user', %L, 'email', 'nope', 'reason', 'owner asked'))$$, test.id('r861_u')), 'email address');

create temp table r861 as select test.r861_do('r861_admin', jsonb_build_object('user', test.id('r861_u'), 'email', 'New.R861@Example.test', 'reason', 'owner asked for a new address')) r;
select test.eq('the same user takes the new address, in lower case', (select email from users where id = test.id('r861_u')) || '/' || (select r ->> 'user_id' from r861), 'new.r861@example.test/' || test.id('r861_u')::text);
select test.eq('run again: nothing changes, the user comes back for the sign-in',
  (test.r861_do('r861_admin', jsonb_build_object('user', test.id('r861_u'), 'email', 'new.r861@example.test', 'reason', 'owner asked for a new address')) ->> 'changed') || '/'
  || (select r ->> 'old_email' is not null from r861)::text, 'false/true');
