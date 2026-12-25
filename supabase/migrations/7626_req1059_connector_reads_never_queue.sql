-- 7626 (REQ-1059, Dec 24): two causes of the day's server errors.
-- 1. Every connector call wrote its key's "last used" time first and kept that row locked until the call ended, so all calls
--    of one key ran one at a time. Every Claude thread shares one key: at 20:18 UTC calls of 2 to 3 s queued up and 8 passed
--    the 8 s limit. A call that only reads now notes the time at most once a minute and never waits for it. A call that
--    changes something (or is a confirm) still waits for the other changing calls of its key, so one preview is never confirmed twice at once.
create function app.api_key_touch(p_id uuid, p_scope text, p_args jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not (p_scope = 'any' or p_scope like '%:read') or coalesce(p_args ->> 'confirm', 'false') <> 'false' then
    perform pg_advisory_xact_lock(hashtextextended('api_key_change:' || p_id, 0));
  end if;
  update api_keys set last_used_at = now()
   where id = (select k.id from api_keys k where k.id = p_id and (k.last_used_at is null or k.last_used_at < now() - interval '1 minute')
                  for no key update skip locked);
end $$;
revoke all on function app.api_key_touch(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.api_key_touch(uuid, text, jsonb) to service_role;

do $$
declare
  r record; d text;
  v_old constant text := 'update api_keys set last_used_at = now() where id = k.id;';
begin
  for r in select * from (values ('app.api_call_pre0732(text, text, jsonb, text)', 'v_scope'), ('app.api_call_pre1156(text, text, jsonb, text)', 'v_scope'),
                                 ('app.api_key_check(text, text, text, jsonb, text)', 'p_scope')) x(sig, scope) loop
    d := pg_get_functiondef(r.sig::regprocedure);
    if position(v_old in d) = 0 then raise exception '7626: the text to change was not found in %', r.sig; end if;
    execute replace(d, v_old, format('perform app.api_key_touch(k.id, %s, a);', r.scope));
  end loop;
end $$;

-- 2. Three heavy jobs (seo-snapshots 22 s, sitemap-rows 15 s, listing-cache 15 s) started in the same second every ten
--    minutes. At 22:33 UTC that met a website that had just been swapped and had to read everything again: 13 public pages
--    failed. Two of them get a minute of their own; listing-cache keeps minute 3, since it reads the clock.
create or replace function app.cron_spread(p_name text, p_schedule text) returns text
language sql immutable set search_path = app, pg_temp as $$
  select case when p_name = 'carmacars-seo-snapshots' then '5-59/10 * * * *'
              when p_name = 'carmacars-sitemap-rows' then '8-59/10 * * * *'
              when m is null or m[1]::int < 2 then p_schedule
              else (1 + abs(hashtext(p_name)::bigint) % (least(m[1]::int, 5) - 1))::text || '-59/' || m[1] || ' * * * *' end
    from (select regexp_match(p_schedule, '^\*/([0-9]+) \* \* \* \*$') as m) x
$$;
select app.spread_cron_schedules();
