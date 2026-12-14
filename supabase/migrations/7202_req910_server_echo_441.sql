-- 7202_req910_server_echo_441.sql
-- REQ-910 (Dec 8 2026, "Error log is showing increase in errors, wtf. Fix this shit permanently"): Dec 14 07:19 Toronto,
-- 44 "Minified React error #441" crashes on the /t/ pages. #441 is not a hydration mismatch: it is the browser's copy of a
-- server render that failed ("An error occurred in the Server Components render", react.dev/errors/441). Every one carried
-- the digest of a server error logged the same second (one visitor read about 300 /t/ year pages in 23 seconds, the public
-- lane answered "the database is busy", the error panel retried by itself). So one failure was counted twice, once as a
-- crash that opens an Admin To do. A #441 report whose digest matches a server error of the last 15 minutes is now
-- dropped (the server row keeps the real message); a #441 with no server row is still kept as a crash.
-- No applied migration is edited: the live function is patched in place.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7202: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_client_error(jsonb)'::regprocedure,
$o$  delete from client_errors where created_at < now() - interval '30 days';
$o$,
$n$  delete from client_errors where created_at < now() - interval '30 days';
  -- REQ-910 (7202): the browser's #441 of a server render the server already logged (same digest) is not a second error
  if v_msg ~* '(#441|omitted in production)' and nullif(p ->> 'digest', '') is not null
     and exists (select 1 from client_errors e where e.kind in ('server', 'network') and e.digest = left(p ->> 'digest', 100)
                   and e.created_at > now() - interval '15 minutes') then
    return 'server_echo';
  end if;
$n$);

-- once: the open crash To do of #441 (every report so far was a server render failure the server logged too)
update tasks t set status = 'done', completed_at = now(),
       completion_note = 'Closed by REQ-910 (7202): React #441 is a server render that failed (the database was busy), already logged as a server error with the same digest. Not a crash in the browser.'
  from crash_groups g
 where g.task_id = t.id and t.status in ('open', 'in_progress', 'waiting') and g.message ~* '#441';
