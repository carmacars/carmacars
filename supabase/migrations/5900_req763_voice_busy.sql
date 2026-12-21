-- REQ-763 (Dec 4): 50 or more staff tabs open, and calls still ring and connect.
-- The browser keeps one ringing phone per browser now (web/src/lib/tabs/lead.ts, features/phone/voice.ts), and that tab
-- says in its presence beat whether the person is on a call in any tab of the browser (busy). A call to the business
-- number rings at most 10 browsers (Twilio's limit of nouns in one Dial); those 10 are now the people free first, then
-- the most recently seen, so on a busy day the 10 rung are never all people already on a call.
-- No applied migration is edited: server_voice_presence and server_voice_ring are patched in place.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5900: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table voice_presence add column if not exists busy boolean not null default false;
comment on column voice_presence.busy is 'REQ-763 (5900): the person is on a call in a tab of their browser (the ringing tab reports it). Busy people ring last.';

-- busy is kept as it was when the call does not say (the token request marks online only); a closed page is not busy
select pg_temp.patch_fn('app.server_voice_presence(uuid,jsonb)'::regprocedure,
  $o$    insert into voice_presence (user_id, online, seen_at) values (p_user, v_online, now())
    on conflict (user_id) do update set online = excluded.online, seen_at = excluded.seen_at;$o$,
  $n$    insert into voice_presence (user_id, online, seen_at, busy) values (p_user, v_online, now(), coalesce((p ->> 'busy')::boolean, false))
    on conflict (user_id) do update set online = excluded.online, seen_at = excluded.seen_at,
      busy = case when p ? 'busy' then excluded.busy when not excluded.online then false else voice_presence.busy end;$n$);

select pg_temp.patch_fn('app.server_voice_ring(jsonb)'::regprocedure,
  $o$           order by vp.seen_at desc limit 10) v;$o$,
  $n$           order by vp.busy, vp.seen_at desc limit 10) v;$n$);
