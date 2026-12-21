-- REQ-1059 (Dec 21): the site check asks a page once more when the connection itself stalled.
-- From 20:23 UTC Dec 21 the home page check failed "No answer within 15 seconds" every round while the site answered in
-- under a second to visitors and crawlers. The probe (pg_net, from the server) timed out in the TCP/SSL handshake: from the
-- server's IPv4 address, a connect to the site's Cloudflare address took 7 to 20 s now and then (SYN retries), while other
-- hosts and the server's IPv6 path connected at once. That is the server's own path to Cloudflare, not the site.
-- A probe whose handshake took 5 s or more is now sent once more; only a second stalled connect, or any other failure,
-- counts as the page not answering.

alter table uptime_probes add column if not exists retried boolean not null default false;

create or replace function app.uptime_should_retry(p_timed_out boolean, p_error text, p_retried boolean) returns boolean
language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_timed_out, false) and not coalesce(p_retried, false)
     and coalesce(p_error, '') ~ 'handshake time: ([5-9][0-9]{3}|[0-9]{5,})\.'
$$;
revoke all on function app.uptime_should_retry(boolean, text, boolean) from public;
grant execute on function app.uptime_should_retry(boolean, text, boolean) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7346: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.job_uptime(timestamptz)'::regprocedure,
  $o$select p.request_id, p.check_key, p.sent_at, x.status_code$o$,
  $n$select p.request_id, p.check_key, p.sent_at, p.url, p.retried, x.status_code$n$);
select pg_temp.patch_fn('app.job_uptime(timestamptz)'::regprocedure,
  $o$if r.created is null and r.sent_at > p_now - interval '3 minutes' then continue; end if;$o$,
  $n$if r.created is null and r.sent_at > p_now - interval '3 minutes' then continue; end if;
      -- REQ-1059 (7346): a connect that stalled is asked once more before it counts (the server's IPv4 path to Cloudflare)
      if r.created is not null and app.uptime_should_retry(r.timed_out, r.error_msg, r.retried) then
        delete from uptime_probes where request_id = r.request_id;
        execute $r$select net.http_get(url := $1, headers := jsonb_build_object('User-Agent', 'CarmaCars site check', 'Cache-Control', 'no-cache'),
                                       timeout_milliseconds := 15000)$r$ into v_id using r.url;
        insert into uptime_probes (request_id, check_key, url, sent_at, retried) values (v_id, r.check_key, r.url, p_now, true) on conflict do nothing;
        continue;
      end if;$n$);
