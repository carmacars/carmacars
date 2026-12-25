-- REQ-1392 (Dec 25): a phone keeps one row in push_subscriptions, and signing in as someone else moves that row to the new
-- person. Alerts still waiting for it (quiet hours, a retry) belonged to the person before, and went to the new one. They
-- are now deleted when the row moves, and none is ever claimed for a phone that is not its person's. An alert goes stale
-- three days after it was due, not after it was made: one held for later was dropped before its time.

create or replace function app.push_owner_changed() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  delete from push_outbox where subscription_id = new.id and user_id <> new.user_id and status in ('queued', 'sending');
  return null;
end $$;
revoke all on function app.push_owner_changed() from public, anon, authenticated;
drop trigger if exists push_subscriptions_owner_changed on push_subscriptions;
create trigger push_subscriptions_owner_changed after update of user_id on push_subscriptions
  for each row when (new.user_id is distinct from old.user_id) execute function app.push_owner_changed();

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7717: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.server_push_due_pre0970(integer,text[])'::regprocedure,
  'where status = ''queued'' and created_at < now() - interval ''3 days'';', 'where status = ''queued'' and greatest(send_after, created_at) < now() - interval ''3 days'';');
select pg_temp.patch_fn('app.server_push_due_pre0970(integer,text[])'::regprocedure,
  'join push_subscriptions ps on ps.id = o.subscription_id
     where (', 'join push_subscriptions ps on ps.id = o.subscription_id and ps.user_id = o.user_id
     where (');

-- what waits today for a phone that has moved on
delete from push_outbox o using push_subscriptions s where s.id = o.subscription_id and s.user_id <> o.user_id and o.status in ('queued', 'sending');
