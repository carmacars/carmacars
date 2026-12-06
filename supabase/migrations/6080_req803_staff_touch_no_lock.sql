-- REQ-803 (Admin speed pass, Dec 6): every door call ran app.staff_touch, an INSERT ... ON CONFLICT DO UPDATE ... WHERE on
-- staff_seen. Postgres row-locks the conflicting row before it checks the WHERE, so even when nothing changed the call held the
-- person's row until its transaction ended, and every other door call of the same person (a page makes about 14) waited
-- behind it (measured locally: a second call waited 2.5 s for a first that did not update anything). Calls queued, kept their
-- connections, and the pool filled. Now the write is tried only when the row is missing or older than an hour; a fresh row is
-- never touched, so nothing locks. Same answers: last_seen_at moves at most once an hour, as before.
create or replace function app.staff_touch(p_user uuid) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  insert into staff_seen (user_id, last_seen_at) select p_user, now()
   where exists (select 1 from users u where u.id = p_user)
     and not exists (select 1 from staff_seen s where s.user_id = p_user and s.last_seen_at >= now() - interval '1 hour')
  on conflict (user_id) do update set last_seen_at = now() where staff_seen.last_seen_at < now() - interval '1 hour'
$$;
